-- Idempotent upgrade of starter Supabase project schema to full Mentrily Gem v2 enterprise schema.
-- Safe for empty starter DBs and preserves existing data cleanly inside one transaction.

begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

-- 1. Upgrade organizations & organization_memberships (0001)
alter table public.organizations
  add column if not exists slug text,
  add column if not exists workspace_type text not null default 'institution',
  add column if not exists custom_hostname text,
  add column if not exists max_seats integer not null default 25;

update public.organizations
set slug = trim(both '-' from regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g')) || '-' || substr(replace(id::text, '-', ''), 1, 6)
where slug is null;

alter table public.organizations alter column slug set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'organizations_slug_key') then
    alter table public.organizations add constraint organizations_slug_key unique (slug);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'organizations_slug_check') then
    alter table public.organizations add constraint organizations_slug_check check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'organizations_workspace_type_check') then
    alter table public.organizations add constraint organizations_workspace_type_check
      check (workspace_type in ('personal', 'creator', 'institution', 'partner', 'enterprise'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'organizations_custom_hostname_key') then
    alter table public.organizations add constraint organizations_custom_hostname_key unique (custom_hostname);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'organizations_max_seats_check') then
    alter table public.organizations add constraint organizations_max_seats_check check (max_seats between 1 and 100000);
  end if;
end $$;

alter table public.organization_memberships
  add column if not exists seat_consumed boolean not null default true;

alter table public.organization_memberships drop constraint if exists organization_memberships_role_check;
alter table public.organization_memberships add constraint organization_memberships_role_check
  check (role in ('owner', 'partner_admin', 'admin', 'instructor', 'proctor', 'hr_interviewer', 'member'));

drop index if exists public.organization_memberships_user_idx;
create index organization_memberships_user_idx
  on public.organization_memberships (user_id, organization_id, role);

create or replace function private.is_organization_manager(target_organization uuid)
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

create or replace function private.is_organization_author(target_organization uuid)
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

create or replace function private.is_organization_member(p_organization_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_memberships m
    where m.organization_id = p_organization_id
      and m.user_id = (select auth.uid())
  );
$$;

revoke all on function private.is_organization_manager(uuid), private.is_organization_author(uuid), private.is_organization_member(uuid)
  from public, anon, authenticated;
grant execute on function private.is_organization_manager(uuid), private.is_organization_author(uuid), private.is_organization_member(uuid)
  to authenticated;

drop function if exists public.create_organization(text);

create or replace function public.create_organization(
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

create or replace function public.allocate_organization_seat(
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

create or replace function public.custom_access_token_hook(event jsonb)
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

-- 2. Upgrade courses & modular units (0002)
alter table public.courses
  add column if not exists slug text,
  add column if not exists category text not null default 'general',
  add column if not exists visibility text not null default 'organization',
  add column if not exists price_cents integer not null default 0,
  add column if not exists currency text not null default 'usd',
  add column if not exists current_revision integer not null default 1,
  add column if not exists updated_at timestamptz not null default now();

update public.courses
set slug = trim(both '-' from regexp_replace(lower(title), '[^a-z0-9]+', '-', 'g')) || '-' || substr(replace(id::text, '-', ''), 1, 6)
where slug is null;

alter table public.courses alter column slug set not null;
alter table public.courses drop constraint if exists courses_status_check;
alter table public.courses add constraint courses_status_check
  check (status in ('draft', 'in_review', 'published', 'archived'));

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'courses_organization_id_slug_key') then
    alter table public.courses add constraint courses_organization_id_slug_key unique (organization_id, slug);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'courses_category_check') then
    alter table public.courses add constraint courses_category_check
      check (category in ('general', 'software', 'cybersecurity', 'ai_ml', 'data_science', 'cloud_devops'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'courses_visibility_check') then
    alter table public.courses add constraint courses_visibility_check
      check (visibility in ('organization', 'marketplace', 'unlisted'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'courses_price_cents_check') then
    alter table public.courses add constraint courses_price_cents_check check (price_cents >= 0);
  end if;
end $$;

create index if not exists courses_org_status_idx on public.courses (organization_id, status, created_at desc);
create index if not exists courses_marketplace_idx on public.courses (visibility, status, category)
  where visibility = 'marketplace' and status = 'published';

alter table public.course_enrollments
  add column if not exists source text not null default 'org_seat';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'course_enrollments_source_check') then
    alter table public.course_enrollments add constraint course_enrollments_source_check
      check (source in ('org_seat', 'marketplace_purchase', 'partner_cohort', 'free'));
  end if;
end $$;

create table if not exists public.course_modules (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  summary text not null default '' check (char_length(summary) <= 2000),
  position integer not null check (position >= 0),
  created_at timestamptz not null default now(),
  unique (course_id, position)
);

create table if not exists public.course_units (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  module_id uuid not null references public.course_modules(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  kind text not null check (
    kind in ('TEXT', 'VIDEO', 'CODE', 'NOTEBOOK', 'CYBER_LAB', 'AI_LAB', 'WHITEBOARD', 'LIVE_SESSION', 'QUIZ')
  ),
  execution_provider text not null default 'none' check (
    execution_provider in ('none', 'onlinecompiler', 'judge0', 'piston', 'jupyterlite', 'webcontainer', 'e2b', 'modal', 'kata')
  ),
  content jsonb not null default '{}'::jsonb,
  estimated_minutes integer not null default 10 check (estimated_minutes between 1 and 600),
  position integer not null check (position >= 0),
  created_at timestamptz not null default now(),
  unique (module_id, position)
);

create index if not exists course_units_course_idx on public.course_units (course_id, module_id, position);

create table if not exists public.unit_completions (
  unit_id uuid not null references public.course_units(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  score numeric(5,2) check (score is null or (score >= 0 and score <= 100)),
  completed_at timestamptz not null default now(),
  primary key (unit_id, user_id)
);

create index if not exists unit_completions_user_idx on public.unit_completions (user_id, unit_id);

alter table public.course_modules enable row level security;
alter table public.course_units enable row level security;
alter table public.unit_completions enable row level security;

revoke all on public.course_modules, public.course_units, public.unit_completions from public, anon, authenticated;
grant select on public.course_modules, public.course_units, public.unit_completions to authenticated;

create or replace function private.can_access_course_content(p_course_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.courses c
    where c.id = p_course_id
      and (
        private.is_organization_author(c.organization_id)
        or (
          c.status = 'published'
          and exists (
            select 1 from public.course_enrollments e
            where e.course_id = c.id and e.user_id = (select auth.uid())
          )
          and (
            c.visibility = 'marketplace'
            or private.is_organization_member(c.organization_id)
          )
        )
      )
  );
$$;

revoke all on function private.can_access_course_content(uuid) from public, anon, authenticated;
grant execute on function private.can_access_course_content(uuid) to authenticated;

drop policy if exists courses_read on public.courses;
create policy courses_read on public.courses
  for select to authenticated
  using (
    private.is_organization_author(organization_id)
    or (
      status = 'published'
      and (
        visibility = 'marketplace'
        or private.is_organization_member(organization_id)
      )
    )
  );

drop policy if exists modules_read on public.course_modules;
create policy modules_read on public.course_modules
  for select to authenticated
  using (
    exists (
      select 1 from public.courses c
      where c.id = course_modules.course_id
        and (
          private.is_organization_author(c.organization_id)
          or (c.status = 'published' and (c.visibility = 'marketplace' or private.is_organization_member(c.organization_id)))
        )
    )
  );

drop policy if exists units_read on public.course_units;
create policy units_read on public.course_units
  for select to authenticated
  using (private.can_access_course_content(course_id));

drop policy if exists completions_read on public.unit_completions;
create policy unit_completions_read on public.unit_completions
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.course_units u
      where u.id = unit_completions.unit_id
        and private.can_access_course_content(u.course_id)
    )
  );

drop function if exists public.create_course(uuid, text, text);

create or replace function public.create_course(
  p_organization_id uuid,
  p_title text,
  p_description text default '',
  p_category text default 'general',
  p_visibility text default 'organization',
  p_price_cents integer default 0
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_slug text;
  v_clean_title text := btrim(p_title);
begin
  if auth.uid() is null or not private.is_organization_author(p_organization_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if v_clean_title is null or char_length(v_clean_title) not between 1 and 160 then
    raise exception 'invalid course title' using errcode = '22023';
  end if;
  v_slug := trim(both '-' from regexp_replace(lower(v_clean_title), '[^a-z0-9]+', '-', 'g'));
  v_slug := left(v_slug, 60) || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
  if v_slug !~ '^[a-z0-9][a-z0-9-]{1,80}[a-z0-9]$' then
    v_slug := 'course-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  end if;

  insert into public.courses (organization_id, slug, title, description, category, visibility, price_cents, created_by)
  values (p_organization_id, v_slug, v_clean_title, coalesce(p_description, ''), p_category, p_visibility, p_price_cents, auth.uid())
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.add_course_module(
  p_course_id uuid,
  p_title text,
  p_summary text default ''
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_course public.courses%rowtype;
  v_pos integer;
  v_id uuid;
begin
  select * into v_course from public.courses where id = p_course_id for update;
  if not found or auth.uid() is null or not private.is_organization_author(v_course.organization_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select coalesce(max(position), -1) + 1 into v_pos from public.course_modules where course_id = p_course_id;
  insert into public.course_modules (course_id, title, summary, position)
  values (p_course_id, btrim(p_title), coalesce(p_summary, ''), v_pos)
  returning id into v_id;
  update public.courses set updated_at = now() where id = p_course_id;
  return v_id;
end;
$$;

create or replace function public.add_course_unit(
  p_module_id uuid,
  p_title text,
  p_kind text,
  p_execution_provider text default 'none',
  p_content jsonb default '{}'::jsonb,
  p_estimated_minutes integer default 10
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_course_id uuid;
  v_org_id uuid;
  v_pos integer;
  v_id uuid;
begin
  select m.course_id, c.organization_id into v_course_id, v_org_id
  from public.course_modules m
  join public.courses c on c.id = m.course_id
  where m.id = p_module_id
  for update;

  if not found or auth.uid() is null or not private.is_organization_author(v_org_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select coalesce(max(position), -1) + 1 into v_pos from public.course_units where module_id = p_module_id;

  insert into public.course_units (course_id, module_id, title, kind, execution_provider, content, estimated_minutes, position)
  values (v_course_id, p_module_id, btrim(p_title), p_kind, p_execution_provider, coalesce(p_content, '{}'::jsonb), p_estimated_minutes, v_pos)
  returning id into v_id;

  update public.courses set updated_at = now() where id = v_course_id;
  return v_id;
end;
$$;

create or replace function public.publish_course(p_course_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_course public.courses%rowtype;
begin
  select * into v_course from public.courses where id = p_course_id for update;
  if not found or auth.uid() is null or not private.is_organization_author(v_course.organization_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (select 1 from public.course_units where course_id = p_course_id) then
    raise exception 'add at least one unit before publishing' using errcode = '22023';
  end if;
  update public.courses set status = 'published', current_revision = current_revision + 1, updated_at = now() where id = p_course_id;
end;
$$;

create or replace function public.enroll_in_course(p_course_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_course public.courses%rowtype;
  v_source text;
begin
  select * into v_course from public.courses where id = p_course_id;
  if not found or auth.uid() is null or v_course.status <> 'published' then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if private.is_organization_member(v_course.organization_id) then
    v_source := 'org_seat';
  elsif v_course.visibility = 'marketplace' and v_course.price_cents = 0 then
    v_source := 'free';
  else
    raise exception 'not authorized' using errcode = '42501';
  end if;

  insert into public.course_enrollments (course_id, user_id, source)
  values (p_course_id, auth.uid(), v_source)
  on conflict do nothing;
end;
$$;

create or replace function public.complete_course_unit(p_unit_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_course_id uuid;
begin
  select u.course_id into v_course_id from public.course_units u where u.id = p_unit_id;
  if v_course_id is null or auth.uid() is null or not private.can_access_course_content(v_course_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  insert into public.unit_completions (unit_id, user_id)
  values (p_unit_id, auth.uid())
  on conflict (unit_id, user_id) do nothing;
end;
$$;

revoke all on function public.create_course(uuid, text, text, text, text, integer),
  public.add_course_module(uuid, text, text),
  public.add_course_unit(uuid, text, text, text, jsonb, integer),
  public.publish_course(uuid),
  public.enroll_in_course(uuid),
  public.complete_course_unit(uuid) from public, anon, authenticated;

grant execute on function public.create_course(uuid, text, text, text, text, integer),
  public.add_course_module(uuid, text, text),
  public.add_course_unit(uuid, text, text, text, jsonb, integer),
  public.publish_course(uuid),
  public.enroll_in_course(uuid),
  public.complete_course_unit(uuid) to authenticated;

-- 3. Assessments, Proctoring, Plugins, Connectors & Outbox (0003)
create table if not exists public.assessments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  course_id uuid references public.courses(id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  proctoring_tier text not null default 'BASIC_EVENT_MONITORING'
    check (proctoring_tier in ('BASIC_EVENT_MONITORING', 'AI_PROCTORED', 'RESERVED_LIVE_MONITORING')),
  code_execution_provider text not null default 'onlinecompiler'
    check (code_execution_provider in ('onlinecompiler', 'judge0', 'piston', 'fixture')),
  require_seb boolean not null default false,
  max_warnings integer not null default 5 check (max_warnings between 1 and 50),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.proctoring_sessions (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'submitted', 'terminated')),
  warning_count integer not null default 0 check (warning_count >= 0),
  seb_verified boolean not null default false,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);

create table if not exists public.proctoring_events (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.proctoring_sessions(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  signal_source text not null check (
    signal_source in ('SKILIQ_SDK', 'MEDIAPIPE_VISION', 'SILERO_VAD', 'SEB_JS_API', 'ELECTRON_IPC', 'CLIPBOARD_GUARD')
  ),
  event_type text not null check (
    event_type in (
      'EXIT_FULLSCREEN', 'TAB_SWITCH', 'MOUSE_LEAVE', 'EXTERNAL_DEVICE',
      'NETWORK_TIMEOUT', 'DURATION_TIMEOUT', 'NO_FACE', 'MULTIPLE_FACES',
      'HEAD_TURN', 'PHONE_DETECTED', 'SPEECH_DETECTED', 'VM_DETECTED',
      'COPY_ATTEMPTED', 'PASTE_ATTEMPTED'
    )
  ),
  severity text not null default 'warning' check (severity in ('info', 'warning', 'critical')),
  artifact_r2_key text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists proctoring_events_session_idx on public.proctoring_events (session_id, created_at desc);

create table if not exists public.workspace_plugins (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  plugin_id text not null check (plugin_id ~ '^[a-z0-9][a-z0-9._-]{1,80}$'),
  manifest jsonb not null,
  enabled boolean not null default true,
  installed_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (organization_id, plugin_id)
);

create table if not exists public.external_integrations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null check (provider in ('svix', 'linear', 'notion', 'discord', 'kombo_ats', 'lti_1_3', 'xapi_lrs', 'stripe_connect')),
  external_ref text,
  config jsonb not null default '{}'::jsonb,
  status text not null default 'connected' check (status in ('connected', 'paused', 'error')),
  created_at timestamptz not null default now(),
  unique (organization_id, provider)
);

create table if not exists public.outbox_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  event_type text not null,
  payload jsonb not null,
  processed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.assessments enable row level security;
alter table public.proctoring_sessions enable row level security;
alter table public.proctoring_events enable row level security;
alter table public.workspace_plugins enable row level security;
alter table public.external_integrations enable row level security;
alter table public.outbox_events enable row level security;

revoke all on public.assessments, public.proctoring_sessions, public.proctoring_events,
  public.workspace_plugins, public.external_integrations, public.outbox_events from public, anon, authenticated;

grant select on public.assessments, public.proctoring_sessions, public.proctoring_events,
  public.workspace_plugins, public.external_integrations to authenticated;

drop policy if exists assessments_read on public.assessments;
create policy assessments_read on public.assessments
  for select to authenticated
  using (private.is_organization_member(organization_id));

drop policy if exists proctoring_sessions_read on public.proctoring_sessions;
create policy proctoring_sessions_read on public.proctoring_sessions
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.organization_memberships m
      where m.organization_id = proctoring_sessions.organization_id
        and m.user_id = (select auth.uid())
        and m.role in ('owner', 'partner_admin', 'admin', 'proctor', 'hr_interviewer')
    )
  );

drop policy if exists proctoring_events_read on public.proctoring_events;
create policy proctoring_events_read on public.proctoring_events
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.organization_memberships m
      where m.organization_id = proctoring_events.organization_id
        and m.user_id = (select auth.uid())
        and m.role in ('owner', 'partner_admin', 'admin', 'proctor', 'hr_interviewer')
    )
  );

drop policy if exists plugins_manager_read on public.workspace_plugins;
create policy plugins_manager_read on public.workspace_plugins
  for select to authenticated
  using (private.is_organization_manager(organization_id) or private.is_organization_author(organization_id));

drop policy if exists integrations_manager_read on public.external_integrations;
create policy integrations_manager_read on public.external_integrations
  for select to authenticated
  using (private.is_organization_manager(organization_id));

create or replace function public.record_proctoring_event(
  p_session_id uuid,
  p_signal_source text,
  p_event_type text,
  p_severity text default 'warning',
  p_metadata jsonb default '{}'::jsonb
)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_session public.proctoring_sessions%rowtype;
  v_assessment public.assessments%rowtype;
  v_next_warnings integer;
begin
  select * into v_session from public.proctoring_sessions where id = p_session_id for update;
  if not found or auth.uid() is null or v_session.user_id <> auth.uid() or v_session.status <> 'active' then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select * into v_assessment from public.assessments where id = v_session.assessment_id;
  if not found then
    raise exception 'assessment not found' using errcode = '22023';
  end if;

  if v_assessment.proctoring_tier = 'BASIC_EVENT_MONITORING' and p_signal_source not in ('SKILIQ_SDK', 'CLIPBOARD_GUARD') then
    raise exception 'signal source disabled for basic tier' using errcode = '22023';
  end if;
  if v_assessment.proctoring_tier = 'AI_PROCTORED' and p_signal_source not in ('SKILIQ_SDK', 'CLIPBOARD_GUARD', 'MEDIAPIPE_VISION', 'SILERO_VAD') then
    raise exception 'signal source disabled for ai_proctored tier' using errcode = '22023';
  end if;
  if pg_column_size(coalesce(p_metadata, '{}'::jsonb)) > 8192 then
    raise exception 'metadata exceeds 8KB cap' using errcode = '22023';
  end if;

  insert into public.proctoring_events (session_id, organization_id, user_id, signal_source, event_type, severity, metadata)
  values (p_session_id, v_session.organization_id, auth.uid(), p_signal_source, p_event_type, p_severity, coalesce(p_metadata, '{}'::jsonb));

  if p_severity in ('warning', 'critical') then
    update public.proctoring_sessions
    set
      warning_count = warning_count + 1,
      status = case when warning_count + 1 >= v_assessment.max_warnings then 'terminated' else status end,
      ended_at = case when warning_count + 1 >= v_assessment.max_warnings then now() else ended_at end
    where id = p_session_id
    returning warning_count into v_next_warnings;
  else
    v_next_warnings := v_session.warning_count;
  end if;

  insert into public.outbox_events (organization_id, event_type, payload)
  values (
    v_session.organization_id,
    'proctoring.event.recorded',
    jsonb_build_object('session_id', p_session_id, 'signal_source', p_signal_source, 'event_type', p_event_type, 'severity', p_severity)
  );

  return v_next_warnings;
end;
$$;

revoke all on function public.record_proctoring_event(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_proctoring_event(uuid, text, text, text, jsonb) to authenticated;

-- 4. API Keys & Live Video Sessions (0004)
create table if not exists public.workspace_api_keys (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  key_prefix text not null check (key_prefix ~ '^mnt_live_[a-z0-9]{8}$'),
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  scopes text[] not null check (cardinality(scopes) between 1 and 10),
  created_by uuid not null references auth.users(id),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists workspace_api_keys_org_idx
  on public.workspace_api_keys (organization_id, revoked_at, created_at desc);

create table if not exists public.live_video_sessions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  room_id text not null check (room_id ~ '^[a-z0-9][a-z0-9-]{2,64}$'),
  title text not null check (char_length(btrim(title)) between 2 and 160),
  mode text not null check (mode in ('hr_interview', 'cohort_breakout', 'webinar_10k')),
  stage_engine text not null check (stage_engine in ('livekit_webrtc', 'cloudflare_realtimekit')),
  broadcast_engine text check (broadcast_engine in ('mux_ll_hls_dvr', 'none')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (organization_id, room_id)
);

create index if not exists live_video_sessions_org_idx
  on public.live_video_sessions (organization_id, mode, created_at desc);

alter table public.workspace_api_keys enable row level security;
alter table public.live_video_sessions enable row level security;

revoke all on public.workspace_api_keys, public.live_video_sessions from public, anon, authenticated;
grant select, insert, update (revoked_at) on public.workspace_api_keys to authenticated;
grant select, insert on public.live_video_sessions to authenticated;

drop policy if exists api_keys_read_manager on public.workspace_api_keys;
create policy api_keys_read_manager on public.workspace_api_keys
  for select to authenticated
  using (private.is_organization_manager(organization_id));

drop policy if exists api_keys_insert_manager on public.workspace_api_keys;
create policy api_keys_insert_manager on public.workspace_api_keys
  for insert to authenticated
  with check (private.is_organization_manager(organization_id) and created_by = (select auth.uid()));

drop policy if exists api_keys_revoke_manager on public.workspace_api_keys;
create policy api_keys_revoke_manager on public.workspace_api_keys
  for update to authenticated
  using (private.is_organization_manager(organization_id))
  with check (private.is_organization_manager(organization_id));

drop policy if exists live_video_read_member on public.live_video_sessions;
create policy live_video_read_member on public.live_video_sessions
  for select to authenticated
  using (private.is_organization_member(organization_id));

drop policy if exists live_video_insert_staff on public.live_video_sessions;
create policy live_video_insert_staff on public.live_video_sessions
  for insert to authenticated
  with check (
    (private.is_organization_author(organization_id) or exists (
      select 1 from public.organization_memberships m
      where m.organization_id = live_video_sessions.organization_id
        and m.user_id = (select auth.uid())
        and m.role = 'hr_interviewer'
    ))
    and created_by = (select auth.uid())
  );

insert into supabase_migrations.schema_migrations (version, name)
values
  ('20261125000100', 'workspaces_rbac_seats'),
  ('20261125000200', 'modular_courses_and_units'),
  ('20261125000300', 'assessments_proctoring_plugins'),
  ('20261125000400', 'api_keys_video_sessions')
on conflict (version) do nothing;

commit;

notify pgrst, 'reload schema';
