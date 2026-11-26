-- Mentrily Gem: Modular Courses, 9 Pedagogical Unit Kinds, Marketplace Visibility & Enrollments

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{1,80}[a-z0-9]$'),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text not null default '' check (char_length(description) <= 4000),
  category text not null default 'general'
    check (category in ('general', 'software', 'cybersecurity', 'ai_ml', 'data_science', 'cloud_devops')),
  status text not null default 'draft' check (status in ('draft', 'in_review', 'published', 'archived')),
  visibility text not null default 'organization' check (visibility in ('organization', 'marketplace', 'unlisted')),
  price_cents integer not null default 0 check (price_cents >= 0),
  currency text not null default 'usd' check (char_length(currency) = 3),
  current_revision integer not null default 1 check (current_revision >= 1),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, slug)
);

create index courses_org_status_idx on public.courses (organization_id, status, created_at desc);
create index courses_marketplace_idx on public.courses (visibility, status, category)
  where visibility = 'marketplace' and status = 'published';

create table public.course_modules (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  summary text not null default '' check (char_length(summary) <= 2000),
  position integer not null check (position >= 0),
  created_at timestamptz not null default now(),
  unique (course_id, position)
);

create table public.course_units (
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

create index course_units_course_idx on public.course_units (course_id, module_id, position);

create table public.course_enrollments (
  course_id uuid not null references public.courses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  source text not null default 'org_seat' check (source in ('org_seat', 'marketplace_purchase', 'partner_cohort', 'free')),
  created_at timestamptz not null default now(),
  primary key (course_id, user_id)
);

create index course_enrollments_user_idx on public.course_enrollments (user_id, course_id);

create table public.unit_completions (
  unit_id uuid not null references public.course_units(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  score numeric(5,2) check (score is null or (score >= 0 and score <= 100)),
  completed_at timestamptz not null default now(),
  primary key (unit_id, user_id)
);

create index unit_completions_user_idx on public.unit_completions (user_id, unit_id);

alter table public.courses enable row level security;
alter table public.course_modules enable row level security;
alter table public.course_units enable row level security;
alter table public.course_enrollments enable row level security;
alter table public.unit_completions enable row level security;

revoke all on public.courses, public.course_modules, public.course_units,
  public.course_enrollments, public.unit_completions from public, anon, authenticated;
grant select on public.courses, public.course_modules, public.course_units,
  public.course_enrollments, public.unit_completions to authenticated;

create function private.can_access_course_content(p_course_id uuid)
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

create policy units_read on public.course_units
  for select to authenticated
  using (private.can_access_course_content(course_id));

create policy enrollments_read on public.course_enrollments
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.courses c
      where c.id = course_enrollments.course_id
        and private.is_organization_manager(c.organization_id)
    )
  );

create policy completions_read on public.unit_completions
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.course_units u
      where u.id = unit_completions.unit_id
        and private.can_access_course_content(u.course_id)
    )
  );

create function public.create_course(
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

create function public.add_course_module(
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

create function public.add_course_unit(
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

create function public.publish_course(p_course_id uuid)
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

create function public.enroll_in_course(p_course_id uuid)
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

-- Learners mark completion only; scores are populated exclusively by trusted backend graders.
create function public.complete_course_unit(p_unit_id uuid)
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
