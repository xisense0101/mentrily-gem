-- Mentrily Gem: Multi-tenant workspaces, 7-role RBAC, custom SaaS hostnames & atomic seat allocation

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  workspace_type text not null default 'institution'
    check (workspace_type in ('personal', 'creator', 'institution', 'partner', 'enterprise')),
  custom_hostname text unique,
  max_seats integer not null default 25 check (max_seats between 1 and 100000),
  created_at timestamptz not null default now()
);

create table public.organization_memberships (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (
    role in ('owner', 'partner_admin', 'admin', 'instructor', 'proctor', 'hr_interviewer', 'member')
  ),
  seat_consumed boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create index organization_memberships_user_idx
  on public.organization_memberships (user_id, organization_id, role);

alter table public.organizations enable row level security;
alter table public.organization_memberships enable row level security;

revoke all on public.organizations, public.organization_memberships from public, anon, authenticated;
grant select on public.organizations, public.organization_memberships to authenticated;
grant update (name) on public.organizations to authenticated;

create function private.is_organization_manager(target_organization uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_memberships m
    where m.organization_id = target_organization
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'partner_admin', 'admin')
  );
$$;

create function private.is_organization_author(target_organization uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_memberships m
    where m.organization_id = target_organization
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'partner_admin', 'admin', 'instructor')
  );
$$;

create function private.is_organization_member(target_organization uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_memberships m
    where m.organization_id = target_organization
      and m.user_id = (select auth.uid())
  );
$$;

revoke all on function private.is_organization_manager(uuid), private.is_organization_author(uuid), private.is_organization_member(uuid)
  from public, anon, authenticated;
grant execute on function private.is_organization_manager(uuid), private.is_organization_author(uuid), private.is_organization_member(uuid)
  to authenticated;

create policy organizations_read_member on public.organizations
  for select to authenticated
  using (private.is_organization_member(id));

create policy organizations_update_manager on public.organizations
  for update to authenticated
  using (private.is_organization_manager(id))
  with check (private.is_organization_manager(id));

create policy memberships_read_own_or_manager on public.organization_memberships
  for select to authenticated
  using (user_id = (select auth.uid()) or private.is_organization_manager(organization_id));

create function public.create_organization(
  p_name text,
  p_slug text default null,
  p_workspace_type text default 'institution',
  p_max_seats integer default 25
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  clean_name text := btrim(p_name);
  clean_slug text;
  created_id uuid;
begin
  if caller_id is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if clean_name is null or char_length(clean_name) not between 1 and 120 then
    raise exception 'organization name must contain 1 to 120 characters' using errcode = '22023';
  end if;
  if p_max_seats is null or p_max_seats not between 1 and 100000 then
    raise exception 'max_seats must be between 1 and 100000' using errcode = '22023';
  end if;
  clean_slug := coalesce(
    nullif(lower(btrim(p_slug)), ''),
    regexp_replace(lower(clean_name), '[^a-z0-9]+', '-', 'g') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)
  );
  clean_slug := trim(both '-' from regexp_replace(clean_slug, '-+', '-', 'g'));
  if clean_slug !~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$' then
    clean_slug := 'ws-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  end if;

  insert into public.organizations (slug, name, workspace_type, max_seats)
  values (clean_slug, clean_name, p_workspace_type, p_max_seats)
  returning id into created_id;

  insert into public.organization_memberships (organization_id, user_id, role, seat_consumed)
  values (created_id, caller_id, 'owner', true);

  return created_id;
end;
$$;

-- Atomic FOR UPDATE seat-cap enforcement to avoid concurrent invitation oversubscription
create function public.allocate_organization_seat(
  p_organization_id uuid,
  p_target_user_id uuid,
  p_role text default 'member'
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_caller_role text;
  v_target_role text;
  v_max_seats integer;
  v_used_seats integer;
begin
  if auth.uid() is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select role into v_caller_role
  from public.organization_memberships
  where organization_id = p_organization_id and user_id = auth.uid();

  if v_caller_role not in ('owner', 'partner_admin', 'admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if p_role not in ('partner_admin', 'admin', 'instructor', 'proctor', 'hr_interviewer', 'member') then
    raise exception 'invalid assignable role' using errcode = '22023';
  end if;

  -- Only an owner can assign admin/partner_admin roles.
  if p_role in ('partner_admin', 'admin') and v_caller_role <> 'owner' then
    raise exception 'owner role required to grant administrative privileges' using errcode = '42501';
  end if;

  select max_seats into v_max_seats
  from public.organizations
  where id = p_organization_id
  for update;

  if not found then
    raise exception 'organization not found' using errcode = '22023';
  end if;

  select role into v_target_role
  from public.organization_memberships
  where organization_id = p_organization_id and user_id = p_target_user_id
  for update;

  if found then
    if v_target_role = 'owner' then
      raise exception 'cannot reassign or demote organization owner' using errcode = '42501';
    end if;
    update public.organization_memberships
    set role = p_role
    where organization_id = p_organization_id and user_id = p_target_user_id;
    return;
  end if;

  select count(*) into v_used_seats
  from public.organization_memberships
  where organization_id = p_organization_id and seat_consumed = true;

  if v_used_seats >= v_max_seats then
    raise exception 'organization seat limit reached' using errcode = 'P0001';
  end if;

  insert into public.organization_memberships (organization_id, user_id, role, seat_consumed)
  values (p_organization_id, p_target_user_id, p_role, true);
end;
$$;

-- Supabase Auth Custom Access Token Hook helper (returns enriched JWT claims)
create function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_claims jsonb := coalesce(event->'claims', '{}'::jsonb);
  v_user_id uuid;
  v_orgs jsonb;
begin
  v_user_id := nullif(event->>'user_id', '')::uuid;
  if v_user_id is null then
    return event;
  end if;

  select coalesce(
    jsonb_agg(jsonb_build_object('org_id', m.organization_id, 'role', m.role)),
    '[]'::jsonb
  ) into v_orgs
  from public.organization_memberships m
  where m.user_id = v_user_id;

  v_claims := jsonb_set(v_claims, '{mentrily_orgs}', v_orgs, true);
  return jsonb_set(event, '{claims}', v_claims, true);
end;
$$;

revoke all on function public.create_organization(text, text, text, integer),
  public.allocate_organization_seat(uuid, uuid, text),
  public.custom_access_token_hook(jsonb) from public, anon, authenticated;

grant execute on function public.create_organization(text, text, text, integer),
  public.allocate_organization_seat(uuid, uuid, text) to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    execute 'grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin';
  end if;
end $$;
