-- Mentrily Gem: Staged Lesson Drafts, Server Quiz Grading, Atomic Reorder/Move/Delete & Dashboard Stats

-- 1. Schema additions
alter table public.courses
  add column if not exists thumbnail_path text;

alter table public.course_units
  add column if not exists status text not null default 'draft'
    check (status in ('draft', 'published'));

alter table public.course_units
  add column if not exists draft_content jsonb;

alter table public.course_units
  add column if not exists updated_at timestamptz not null default now();

alter table public.unit_completions
  add column if not exists responses jsonb not null default '{}'::jsonb;

-- Drop non-deferrable position >= 0 check constraints so atomic two-pass negative-position swaps
-- (-(ord) -> ord - 1) execute cleanly inside SECURITY DEFINER RPCs while unique (parent, position) holds.
do $$
declare
  v_con record;
begin
  for v_con in
    select conrelid::regclass as tbl, conname
    from pg_constraint
    where conrelid in ('public.course_modules'::regclass, 'public.course_units'::regclass)
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%position%'
  loop
    execute format('alter table %s drop constraint if exists %I', v_con.tbl, v_con.conname);
  end loop;
end $$;

-- 2. Backfill existing published courses & unit draft_content
update public.course_units u
set
  status = 'published',
  draft_content = coalesce(u.draft_content, u.content)
from public.courses c
where c.id = u.course_id
  and c.status = 'published';

update public.course_units u
set draft_content = u.content
where u.draft_content is null;

-- 3. Harden unit RLS & column privileges so learners cannot read draft_content or quiz answer keys directly
revoke select on public.course_units from public, anon, authenticated;
grant select (
  id,
  course_id,
  module_id,
  title,
  kind,
  execution_provider,
  status,
  estimated_minutes,
  position,
  created_at,
  updated_at
) on public.course_units to authenticated;

drop policy if exists units_read on public.course_units;
create policy units_read on public.course_units
  for select to authenticated
  using (
    private.can_access_course_content(course_id)
    and (
      status = 'published'
      or exists (
        select 1 from public.courses c
        where c.id = course_units.course_id
          and private.is_organization_author(c.organization_id)
      )
    )
  );

create or replace function public.get_course_units_for_viewer(p_course_id uuid)
returns table (
  id uuid,
  module_id uuid,
  title text,
  kind text,
  execution_provider text,
  status text,
  content jsonb,
  draft_content jsonb,
  estimated_minutes integer,
  "position" integer
)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_org_id uuid;
  v_is_author boolean := false;
begin
  if v_caller is null or not private.can_access_course_content(p_course_id) then
    return;
  end if;

  select c.organization_id into v_org_id
  from public.courses c
  where c.id = p_course_id;

  if v_org_id is null then
    return;
  end if;

  v_is_author := private.is_organization_author(v_org_id);

  return query
  select
    u.id,
    u.module_id,
    u.title,
    u.kind,
    u.execution_provider,
    u.status,
    case
      when v_is_author then u.content
      when jsonb_typeof(u.content) = 'object' and jsonb_typeof(u.content->'blocks') = 'array' then
        jsonb_set(
          u.content - 'correctChoiceIndex',
          '{blocks}',
          coalesce(
            (
              select jsonb_agg(
                case
                  when jsonb_typeof(elem) = 'object' and elem->>'type' = 'quiz'
                    then elem - 'correctIndex' - 'correctChoiceIndex' - 'correctIndexes'
                  else elem
                end
                order by ord
              )
              from jsonb_array_elements(u.content->'blocks') with ordinality as t(elem, ord)
            ),
            '[]'::jsonb
          ),
          true
        )
      when jsonb_typeof(u.content) = 'object' then
        u.content - 'correctChoiceIndex'
      else
        coalesce(u.content, '{}'::jsonb)
    end as content,
    case
      when v_is_author then u.draft_content
      else null::jsonb
    end as draft_content,
    u.estimated_minutes,
    u.position
  from public.course_units u
  join public.course_modules m on m.id = u.module_id
  where u.course_id = p_course_id
    and (v_is_author or u.status = 'published')
  order by m.position asc, u.position asc;
end;
$$;

-- 4. Update add_course_unit so new units start as staged drafts (status = 'draft', content = '{}')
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
  v_clean_title text := btrim(p_title);
  v_payload jsonb := coalesce(p_content, '{}'::jsonb);
  v_pos integer;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select m.course_id into v_course_id
  from public.course_modules m
  where m.id = p_module_id;

  if v_course_id is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select c.organization_id into v_org_id
  from public.courses c
  where c.id = v_course_id
  for update;

  if not found or not private.is_organization_author(v_org_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  perform 1 from public.course_modules where id = p_module_id for update;
  if not found then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if v_clean_title is null or char_length(v_clean_title) not between 1 and 160 then
    raise exception 'invalid unit title' using errcode = '22023';
  end if;
  if p_estimated_minutes is null or p_estimated_minutes not between 1 and 600 then
    raise exception 'estimated_minutes must be between 1 and 600' using errcode = '22023';
  end if;
  if pg_column_size(v_payload) > 262144 then
    raise exception 'unit draft payload exceeds 256 KB limit' using errcode = '22023';
  end if;

  perform 1 from public.course_units where module_id = p_module_id order by id for update;
  select coalesce(max(position), -1) + 1 into v_pos
  from public.course_units
  where module_id = p_module_id;

  insert into public.course_units (
    course_id,
    module_id,
    title,
    kind,
    execution_provider,
    status,
    content,
    draft_content,
    estimated_minutes,
    position
  )
  values (
    v_course_id,
    p_module_id,
    v_clean_title,
    p_kind,
    p_execution_provider,
    'draft',
    '{}'::jsonb,
    v_payload,
    p_estimated_minutes,
    v_pos
  )
  returning id into v_id;

  update public.courses set updated_at = now() where id = v_course_id;
  return v_id;
end;
$$;

-- 5. Update publish_course to promote all unit drafts to live published content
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

  perform 1 from public.course_units where course_id = p_course_id order by id for update;
  if not exists (select 1 from public.course_units where course_id = p_course_id) then
    raise exception 'add at least one unit before publishing' using errcode = '22023';
  end if;

  update public.course_units
  set
    content = coalesce(draft_content, content),
    draft_content = coalesce(draft_content, content),
    status = 'published',
    updated_at = now()
  where course_id = p_course_id;

  update public.courses
  set
    status = 'published',
    current_revision = current_revision + 1,
    updated_at = now()
  where id = p_course_id;
end;
$$;

-- 6. Update course overview & thumbnail path
create or replace function public.update_course_overview(
  p_course_id uuid,
  p_title text,
  p_description text default null,
  p_thumbnail_path text default null,
  p_clear_thumbnail boolean default false
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_course public.courses%rowtype;
  v_clean_title text := btrim(p_title);
  v_clean_thumb text := nullif(btrim(p_thumbnail_path), '');
  v_clear boolean := coalesce(p_clear_thumbnail, false);
begin
  select * into v_course from public.courses where id = p_course_id for update;
  if not found or auth.uid() is null or not private.is_organization_author(v_course.organization_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if v_clean_title is null or char_length(v_clean_title) not between 1 and 160 then
    raise exception 'invalid course title' using errcode = '22023';
  end if;

  if p_description is not null and char_length(p_description) > 4000 then
    raise exception 'invalid course description' using errcode = '22023';
  end if;

  if not v_clear and p_thumbnail_path is not null then
    if v_clean_thumb is null
       or char_length(v_clean_thumb) > 512
       or position('..' in v_clean_thumb) > 0
       or v_clean_thumb !~ ('^courses/' || v_course.organization_id::text || '/' || p_course_id::text || '/[A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)*$') then
      raise exception 'invalid thumbnail path' using errcode = '22023';
    end if;
  end if;

  update public.courses
  set
    title = v_clean_title,
    description = coalesce(p_description, description),
    thumbnail_path = case
      when v_clear then null
      when v_clean_thumb is not null then v_clean_thumb
      else thumbnail_path
    end,
    updated_at = now()
  where id = p_course_id;
end;
$$;

-- 7. Stage unit draft edits without touching live content or status
create or replace function public.update_course_unit_draft(
  p_unit_id uuid,
  p_title text default null,
  p_draft_content jsonb default null,
  p_estimated_minutes integer default null
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_course_id uuid;
  v_org_id uuid;
  v_unit_kind text;
  v_unit_provider text;
  v_unit_title text;
  v_unit_minutes integer;
  v_unit_draft jsonb;
  v_clean_title text;
  v_blocks jsonb;
  v_next_kind text;
  v_next_provider text;
begin
  if auth.uid() is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select u.course_id into v_course_id
  from public.course_units u
  where u.id = p_unit_id;

  if v_course_id is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select c.organization_id into v_org_id
  from public.courses c
  where c.id = v_course_id
  for update;

  if not found or not private.is_organization_author(v_org_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select u.kind, u.execution_provider, u.title, u.estimated_minutes, u.draft_content
  into v_unit_kind, v_unit_provider, v_unit_title, v_unit_minutes, v_unit_draft
  from public.course_units u
  where u.id = p_unit_id
  for update;

  if not found then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if p_title is not null then
    v_clean_title := btrim(p_title);
    if char_length(v_clean_title) not between 1 and 160 then
      raise exception 'invalid unit title' using errcode = '22023';
    end if;
  else
    v_clean_title := v_unit_title;
  end if;

  if p_estimated_minutes is not null then
    if p_estimated_minutes not between 1 and 600 then
      raise exception 'estimated_minutes must be between 1 and 600' using errcode = '22023';
    end if;
  end if;

  v_next_kind := v_unit_kind;
  v_next_provider := v_unit_provider;

  if p_draft_content is not null then
    if pg_column_size(p_draft_content) > 262144 then
      raise exception 'unit draft payload exceeds 256 KB limit' using errcode = '22023';
    end if;
    if coalesce(jsonb_typeof(p_draft_content), '') <> 'object'
       or coalesce(jsonb_typeof(p_draft_content->'blocks'), '') <> 'array' then
      raise exception 'draft_content must contain a blocks array' using errcode = '22023';
    end if;
    v_blocks := p_draft_content->'blocks';
    if jsonb_array_length(v_blocks) > 100 then
      raise exception 'draft_content blocks array exceeds 100 blocks' using errcode = '22023';
    end if;

    if exists (select 1 from jsonb_array_elements(v_blocks) b where b->>'type' = 'cyber_lab') then
      v_next_kind := 'CYBER_LAB'; v_next_provider := 'e2b';
    elsif exists (select 1 from jsonb_array_elements(v_blocks) b where b->>'type' = 'ai_lab') then
      v_next_kind := 'AI_LAB'; v_next_provider := 'modal';
    elsif exists (select 1 from jsonb_array_elements(v_blocks) b where b->>'type' = 'notebook') then
      v_next_kind := 'NOTEBOOK'; v_next_provider := 'jupyterlite';
    elsif exists (select 1 from jsonb_array_elements(v_blocks) b where b->>'type' = 'code') then
      v_next_kind := 'CODE'; v_next_provider := 'onlinecompiler';
    elsif exists (select 1 from jsonb_array_elements(v_blocks) b where b->>'type' = 'whiteboard') then
      v_next_kind := 'WHITEBOARD'; v_next_provider := 'none';
    elsif exists (select 1 from jsonb_array_elements(v_blocks) b where b->>'type' = 'quiz') then
      v_next_kind := 'QUIZ'; v_next_provider := 'none';
    elsif exists (select 1 from jsonb_array_elements(v_blocks) b where b->>'type' = 'video') then
      v_next_kind := 'VIDEO'; v_next_provider := 'none';
    elsif v_unit_kind = 'LIVE_SESSION' then
      v_next_kind := 'LIVE_SESSION'; v_next_provider := 'none';
    else
      v_next_kind := 'TEXT'; v_next_provider := 'none';
    end if;
  end if;

  update public.course_units
  set
    title = v_clean_title,
    draft_content = coalesce(p_draft_content, draft_content),
    kind = v_next_kind,
    execution_provider = v_next_provider,
    estimated_minutes = coalesce(p_estimated_minutes, estimated_minutes),
    updated_at = now()
  where id = p_unit_id;

  update public.courses set updated_at = now() where id = v_course_id;
end;
$$;

-- 8. Publish individual unit draft -> live content
create or replace function public.publish_course_unit(p_unit_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_course_id uuid;
  v_org_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select u.course_id into v_course_id
  from public.course_units u
  where u.id = p_unit_id;

  if v_course_id is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select c.organization_id into v_org_id
  from public.courses c
  where c.id = v_course_id
  for update;

  if not found or not private.is_organization_author(v_org_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  update public.course_units
  set
    content = coalesce(draft_content, content),
    draft_content = coalesce(draft_content, content),
    status = 'published',
    updated_at = now()
  where id = p_unit_id;

  if not found then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  update public.courses set updated_at = now() where id = v_course_id;
end;
$$;

-- 9. Server-graded unit submission + quiz gating on complete_course_unit
create or replace function public.submit_course_unit(
  p_unit_id uuid,
  p_quiz_answers jsonb default '{}'::jsonb,
  p_open_responses jsonb default '{}'::jsonb
)
returns table (passed boolean, score numeric, feedback jsonb)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_course_id uuid;
  v_status text;
  v_content jsonb;
  v_org_id uuid;
  v_quiz_answers jsonb := coalesce(p_quiz_answers, '{}'::jsonb);
  v_open_responses jsonb := coalesce(p_open_responses, '{}'::jsonb);
  v_block jsonb;
  v_block_id text;
  v_expected integer;
  v_raw_answer text;
  v_selected integer;
  v_is_correct boolean;
  v_quiz_count integer := 0;
  v_correct_count integer := 0;
  v_quizzes_feedback jsonb := '{}'::jsonb;
  v_score numeric(5,2);
  v_feedback jsonb;
begin
  select u.course_id, u.status, u.content, c.organization_id
  into v_course_id, v_status, v_content, v_org_id
  from public.course_units u
  join public.courses c on c.id = u.course_id
  where u.id = p_unit_id;

  if v_course_id is null
     or auth.uid() is null
     or not private.can_access_course_content(v_course_id)
     or (v_status <> 'published' and not private.is_organization_author(v_org_id)) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if jsonb_typeof(v_quiz_answers) <> 'object' or jsonb_typeof(v_open_responses) <> 'object' then
    raise exception 'quiz answers and open responses must be JSON objects' using errcode = '22023';
  end if;
  if pg_column_size(v_quiz_answers) + pg_column_size(v_open_responses) > 65536 then
    raise exception 'submission payload exceeds size limit' using errcode = '22023';
  end if;

  if jsonb_typeof(v_content->'blocks') = 'array' then
    for v_block in
      select value
      from jsonb_array_elements(v_content->'blocks')
      where value->>'type' = 'quiz'
    loop
      v_block_id := coalesce(v_block->>'id', '');
      v_expected := case
        when (v_block->>'correctIndex') ~ '^[0-9]{1,9}$' then (v_block->>'correctIndex')::integer
        else 0
      end;

      v_raw_answer := v_quiz_answers ->> v_block_id;
      if v_raw_answer is not null and v_raw_answer ~ '^[0-9]{1,9}$' then
        v_selected := v_raw_answer::integer;
      else
        v_selected := null;
      end if;

      v_is_correct := (v_selected is not null and v_selected = v_expected);
      v_quiz_count := v_quiz_count + 1;
      if v_is_correct then
        v_correct_count := v_correct_count + 1;
      end if;

      v_quizzes_feedback := v_quizzes_feedback || jsonb_build_object(
        v_block_id,
        jsonb_build_object('correct', v_is_correct)
      );
    end loop;
  end if;

  if v_quiz_count = 0 then
    v_score := 100.00;
  else
    v_score := round((v_correct_count::numeric / v_quiz_count::numeric) * 100, 2);
  end if;

  v_feedback := jsonb_build_object(
    'quizzes', v_quizzes_feedback,
    'correctCount', v_correct_count,
    'totalQuizzes', v_quiz_count,
    'score', v_score
  );

  if v_quiz_count > 0 and v_correct_count < v_quiz_count then
    raise exception 'quiz answers incorrect or incomplete'
      using errcode = '22023', detail = v_feedback::text;
  end if;

  insert into public.unit_completions (unit_id, user_id, score, responses, completed_at)
  values (
    p_unit_id,
    auth.uid(),
    v_score,
    jsonb_build_object('quiz', v_quiz_answers, 'openEnded', v_open_responses),
    now()
  )
  on conflict (unit_id, user_id) do update
  set
    score = excluded.score,
    responses = excluded.responses,
    completed_at = now();

  return query select true, v_score, v_feedback;
end;
$$;

create or replace function public.complete_course_unit(p_unit_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_course_id uuid;
  v_status text;
  v_content jsonb;
  v_org_id uuid;
begin
  select u.course_id, u.status, u.content, c.organization_id
  into v_course_id, v_status, v_content, v_org_id
  from public.course_units u
  join public.courses c on c.id = u.course_id
  where u.id = p_unit_id;

  if v_course_id is null
     or auth.uid() is null
     or not private.can_access_course_content(v_course_id)
     or (v_status <> 'published' and not private.is_organization_author(v_org_id)) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if jsonb_typeof(v_content->'blocks') = 'array'
     and exists (
       select 1 from jsonb_array_elements(v_content->'blocks') b
       where b->>'type' = 'quiz'
     ) then
    raise exception 'graded quiz blocks require submit_course_unit' using errcode = '22023';
  end if;

  insert into public.unit_completions (unit_id, user_id)
  values (p_unit_id, auth.uid())
  on conflict (unit_id, user_id) do nothing;
end;
$$;

-- 10. Atomic reorder, rename, move & delete RPCs (consistent lock hierarchy: courses -> course_modules -> course_units)
create or replace function public.reorder_course_modules(
  p_course_id uuid,
  p_module_ids uuid[]
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_org_id uuid;
  v_existing_ids uuid[];
  v_input_count integer;
  v_distinct_count integer;
begin
  select c.organization_id into v_org_id
  from public.courses c
  where c.id = p_course_id
  for update;

  if not found or auth.uid() is null or not private.is_organization_author(v_org_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if p_module_ids is null or cardinality(p_module_ids) = 0 then
    raise exception 'module list must not be empty' using errcode = '22023';
  end if;

  if exists (select 1 from unnest(p_module_ids) x where x is null) then
    raise exception 'module list must not contain null entries' using errcode = '22023';
  end if;

  select array_agg(s.id order by s.id) into v_existing_ids
  from (
    select id
    from public.course_modules
    where course_id = p_course_id
    order by id
    for update
  ) s;

  v_input_count := cardinality(p_module_ids);
  select count(distinct x) into v_distinct_count from unnest(p_module_ids) x;

  if v_distinct_count <> v_input_count
     or v_distinct_count <> coalesce(cardinality(v_existing_ids), 0)
     or exists (select 1 from unnest(p_module_ids) x where not (x = any(coalesce(v_existing_ids, '{}'::uuid[])))) then
    raise exception 'module list must match existing course modules exactly' using errcode = '22023';
  end if;

  update public.course_modules m
  set position = -(t.ord)::integer
  from unnest(p_module_ids) with ordinality as t(id, ord)
  where m.id = t.id
    and m.course_id = p_course_id;

  update public.course_modules m
  set position = (t.ord - 1)::integer
  from unnest(p_module_ids) with ordinality as t(id, ord)
  where m.id = t.id
    and m.course_id = p_course_id;

  update public.courses set updated_at = now() where id = p_course_id;
end;
$$;

create or replace function public.rename_course_module(
  p_module_id uuid,
  p_title text,
  p_summary text default null
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_course_id uuid;
  v_org_id uuid;
  v_clean_title text := btrim(p_title);
begin
  if auth.uid() is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select m.course_id into v_course_id
  from public.course_modules m
  where m.id = p_module_id;

  if v_course_id is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select c.organization_id into v_org_id
  from public.courses c
  where c.id = v_course_id
  for update;

  if not found or not private.is_organization_author(v_org_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  perform 1 from public.course_modules where id = p_module_id for update;
  if not found then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if v_clean_title is null or char_length(v_clean_title) not between 1 and 160 then
    raise exception 'invalid module title' using errcode = '22023';
  end if;
  if p_summary is not null and char_length(p_summary) > 2000 then
    raise exception 'invalid module summary' using errcode = '22023';
  end if;

  update public.course_modules
  set
    title = v_clean_title,
    summary = coalesce(p_summary, summary)
  where id = p_module_id;

  update public.courses set updated_at = now() where id = v_course_id;
end;
$$;

create or replace function public.delete_course_module(p_module_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_course_id uuid;
  v_org_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select m.course_id into v_course_id
  from public.course_modules m
  where m.id = p_module_id;

  if v_course_id is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select c.organization_id into v_org_id
  from public.courses c
  where c.id = v_course_id
  for update;

  if not found or not private.is_organization_author(v_org_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  perform 1 from public.course_modules where course_id = v_course_id order by id for update;

  delete from public.course_modules
  where id = p_module_id
    and course_id = v_course_id;

  if not found then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  with ordered as (
    select id, row_number() over (order by position asc, created_at asc, id asc) as ord
    from public.course_modules
    where course_id = v_course_id
  )
  update public.course_modules m
  set position = -(o.ord)::integer
  from ordered o
  where m.id = o.id;

  update public.course_modules
  set position = (-position) - 1
  where course_id = v_course_id
    and position < 0;

  update public.courses set updated_at = now() where id = v_course_id;
end;
$$;

create or replace function public.reorder_course_units(
  p_module_id uuid,
  p_unit_ids uuid[]
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_course_id uuid;
  v_org_id uuid;
  v_existing_ids uuid[];
  v_input_count integer;
  v_distinct_count integer;
begin
  if auth.uid() is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select m.course_id into v_course_id
  from public.course_modules m
  where m.id = p_module_id;

  if v_course_id is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select c.organization_id into v_org_id
  from public.courses c
  where c.id = v_course_id
  for update;

  if not found or not private.is_organization_author(v_org_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  perform 1 from public.course_modules where id = p_module_id for update;
  if not found then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if p_unit_ids is null or cardinality(p_unit_ids) = 0 then
    raise exception 'unit list must not be empty' using errcode = '22023';
  end if;

  if exists (select 1 from unnest(p_unit_ids) x where x is null) then
    raise exception 'unit list must not contain null entries' using errcode = '22023';
  end if;

  select array_agg(s.id order by s.id) into v_existing_ids
  from (
    select id
    from public.course_units
    where module_id = p_module_id
    order by id
    for update
  ) s;

  v_input_count := cardinality(p_unit_ids);
  select count(distinct x) into v_distinct_count from unnest(p_unit_ids) x;

  if v_distinct_count <> v_input_count
     or v_distinct_count <> coalesce(cardinality(v_existing_ids), 0)
     or exists (select 1 from unnest(p_unit_ids) x where not (x = any(coalesce(v_existing_ids, '{}'::uuid[])))) then
    raise exception 'unit list must match existing module units exactly' using errcode = '22023';
  end if;

  update public.course_units u
  set position = -(t.ord)::integer
  from unnest(p_unit_ids) with ordinality as t(id, ord)
  where u.id = t.id
    and u.module_id = p_module_id;

  update public.course_units u
  set position = (t.ord - 1)::integer
  from unnest(p_unit_ids) with ordinality as t(id, ord)
  where u.id = t.id
    and u.module_id = p_module_id;

  update public.courses set updated_at = now() where id = v_course_id;
end;
$$;

create or replace function public.move_course_unit(
  p_unit_id uuid,
  p_target_module_id uuid,
  p_target_position integer
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_source_course_id uuid;
  v_target_course_id uuid;
  v_org_id uuid;
  v_source_module_id uuid;
  v_source_remaining uuid[];
  v_target_existing uuid[];
  v_target_ordered uuid[];
  v_clamped_pos integer;
begin
  if auth.uid() is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select u.course_id into v_source_course_id
  from public.course_units u
  where u.id = p_unit_id;

  if v_source_course_id is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select c.organization_id into v_org_id
  from public.courses c
  where c.id = v_source_course_id
  for update;

  if not found or not private.is_organization_author(v_org_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if p_target_position is null then
    raise exception 'target position is required' using errcode = '22023';
  end if;

  select u.module_id into v_source_module_id
  from public.course_units u
  where u.id = p_unit_id;

  if v_source_module_id is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select m.course_id into v_target_course_id
  from public.course_modules m
  where m.id = p_target_module_id;

  if v_target_course_id is null or v_target_course_id <> v_source_course_id then
    raise exception 'target module must belong to the same course' using errcode = '22023';
  end if;

  perform 1
  from public.course_modules
  where id in (v_source_module_id, p_target_module_id)
  order by id
  for update;

  perform 1
  from public.course_units
  where module_id in (v_source_module_id, p_target_module_id)
  order by id
  for update;

  select coalesce(array_agg(u.id order by u.position asc, u.created_at asc, u.id asc), '{}'::uuid[])
  into v_source_remaining
  from public.course_units u
  where u.module_id = v_source_module_id
    and u.id <> p_unit_id;

  if v_source_module_id = p_target_module_id then
    v_target_existing := v_source_remaining;
  else
    select coalesce(array_agg(u.id order by u.position asc, u.created_at asc, u.id asc), '{}'::uuid[])
    into v_target_existing
    from public.course_units u
    where u.module_id = p_target_module_id;
  end if;

  v_clamped_pos := greatest(0, least(p_target_position, coalesce(cardinality(v_target_existing), 0)));

  if v_clamped_pos = 0 then
    v_target_ordered := array_prepend(p_unit_id, v_target_existing);
  elsif v_clamped_pos >= coalesce(cardinality(v_target_existing), 0) then
    v_target_ordered := array_append(v_target_existing, p_unit_id);
  else
    v_target_ordered :=
      v_target_existing[1:v_clamped_pos]
      || p_unit_id
      || v_target_existing[v_clamped_pos + 1:cardinality(v_target_existing)];
  end if;

  with affected as (
    select id, row_number() over (order by id) as rn
    from public.course_units
    where module_id in (v_source_module_id, p_target_module_id)
  )
  update public.course_units u
  set
    module_id = case when u.id = p_unit_id then p_target_module_id else u.module_id end,
    position = -(a.rn)::integer
  from affected a
  where u.id = a.id;

  if v_source_module_id <> p_target_module_id and cardinality(v_source_remaining) > 0 then
    update public.course_units u
    set position = (t.ord - 1)::integer
    from unnest(v_source_remaining) with ordinality as t(id, ord)
    where u.id = t.id
      and u.module_id = v_source_module_id;
  end if;

  update public.course_units u
  set position = (t.ord - 1)::integer
  from unnest(v_target_ordered) with ordinality as t(id, ord)
  where u.id = t.id
    and u.module_id = p_target_module_id;

  update public.courses set updated_at = now() where id = v_source_course_id;
end;
$$;

create or replace function public.delete_course_unit(p_unit_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_course_id uuid;
  v_module_id uuid;
  v_org_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select u.course_id into v_course_id
  from public.course_units u
  where u.id = p_unit_id;

  if v_course_id is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select c.organization_id into v_org_id
  from public.courses c
  where c.id = v_course_id
  for update;

  if not found or not private.is_organization_author(v_org_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select u.module_id into v_module_id
  from public.course_units u
  where u.id = p_unit_id;

  if v_module_id is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  perform 1 from public.course_modules where id = v_module_id for update;
  perform 1 from public.course_units where module_id = v_module_id order by id for update;

  delete from public.course_units
  where id = p_unit_id
    and module_id = v_module_id;

  if not found then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  with ordered as (
    select id, row_number() over (order by position asc, created_at asc, id asc) as ord
    from public.course_units
    where module_id = v_module_id
  )
  update public.course_units u
  set position = -(o.ord)::integer
  from ordered o
  where u.id = o.id;

  update public.course_units
  set position = (-position) - 1
  where module_id = v_module_id
    and position < 0;

  update public.courses set updated_at = now() where id = v_course_id;
end;
$$;

-- 11. Role-gated workspace dashboard metrics RPC
create or replace function public.get_workspace_dashboard_stats(p_organization_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_role text;
  v_is_staff boolean;
  v_max_seats integer;
  v_seats_used integer;
  v_total_courses integer;
  v_published_courses integer;
  v_total_enrollments integer;
  v_completed_units_count integer;
  v_avg_score numeric;
  v_weekly_series jsonb;
  v_monthly_series jsonb;
  v_top_learners jsonb;
  v_passed_count integer := 0;
  v_in_progress_count integer := 0;
  v_enrolled_count integer := 0;
  v_not_started_count integer := 0;
begin
  if v_caller is null or not private.is_organization_member(p_organization_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select m.role into v_role
  from public.organization_memberships m
  where m.organization_id = p_organization_id
    and m.user_id = v_caller;

  if v_role is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  v_is_staff := v_role in ('owner', 'partner_admin', 'admin', 'instructor', 'proctor', 'hr_interviewer');

  select o.max_seats into v_max_seats
  from public.organizations o
  where o.id = p_organization_id;

  if v_is_staff then
    select count(*)::integer into v_seats_used
    from public.organization_memberships m
    where m.organization_id = p_organization_id
      and m.seat_consumed = true;

    select count(*)::integer into v_total_courses
    from public.courses c
    where c.organization_id = p_organization_id;
  else
    select count(*)::integer into v_seats_used
    from public.organization_memberships m
    where m.organization_id = p_organization_id
      and m.user_id = v_caller
      and m.seat_consumed = true;

    select count(*)::integer into v_total_courses
    from public.courses c
    where c.organization_id = p_organization_id
      and c.status = 'published';
  end if;

  select count(*)::integer into v_published_courses
  from public.courses c
  where c.organization_id = p_organization_id
    and c.status = 'published';

  select count(*)::integer into v_total_enrollments
  from public.course_enrollments e
  join public.courses c on c.id = e.course_id
  where c.organization_id = p_organization_id
    and (v_is_staff or e.user_id = v_caller);

  select
    count(*)::integer,
    coalesce(round(avg(uc.score), 2), 0)
  into v_completed_units_count, v_avg_score
  from public.unit_completions uc
  join public.course_units u on u.id = uc.unit_id
  join public.courses c on c.id = u.course_id
  where c.organization_id = p_organization_id
    and (v_is_staff or uc.user_id = v_caller);

  with days as (
    select gs::date as day
    from generate_series(current_date - 6, current_date, interval '1 day') as gs
  ),
  comp as (
    select uc.completed_at::date as day, count(*)::integer as cnt
    from public.unit_completions uc
    join public.course_units u on u.id = uc.unit_id
    join public.courses c on c.id = u.course_id
    where c.organization_id = p_organization_id
      and (v_is_staff or uc.user_id = v_caller)
      and uc.completed_at::date >= current_date - 6
    group by 1
  ),
  enr as (
    select e.created_at::date as day, count(*)::integer as cnt
    from public.course_enrollments e
    join public.courses c on c.id = e.course_id
    where c.organization_id = p_organization_id
      and (v_is_staff or e.user_id = v_caller)
      and e.created_at::date >= current_date - 6
    group by 1
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'label', to_char(d.day, 'Dy'),
      'date', to_char(d.day, 'YYYY-MM-DD'),
      'completions', coalesce(comp.cnt, 0),
      'enrollments', coalesce(enr.cnt, 0)
    )
    order by d.day asc
  ), '[]'::jsonb)
  into v_weekly_series
  from days d
  left join comp on comp.day = d.day
  left join enr on enr.day = d.day;

  with months as (
    select date_trunc('month', gs)::date as month_start
    from generate_series(
      date_trunc('month', current_date) - interval '5 months',
      date_trunc('month', current_date),
      interval '1 month'
    ) as gs
  ),
  comp as (
    select date_trunc('month', uc.completed_at)::date as month_start, count(*)::integer as cnt
    from public.unit_completions uc
    join public.course_units u on u.id = uc.unit_id
    join public.courses c on c.id = u.course_id
    where c.organization_id = p_organization_id
      and (v_is_staff or uc.user_id = v_caller)
      and uc.completed_at >= date_trunc('month', current_date) - interval '5 months'
    group by 1
  ),
  enr as (
    select date_trunc('month', e.created_at)::date as month_start, count(*)::integer as cnt
    from public.course_enrollments e
    join public.courses c on c.id = e.course_id
    where c.organization_id = p_organization_id
      and (v_is_staff or e.user_id = v_caller)
      and e.created_at >= date_trunc('month', current_date) - interval '5 months'
    group by 1
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'label', to_char(m.month_start, 'Mon'),
      'month', to_char(m.month_start, 'YYYY-MM'),
      'completions', coalesce(comp.cnt, 0),
      'enrollments', coalesce(enr.cnt, 0)
    )
    order by m.month_start asc
  ), '[]'::jsonb)
  into v_monthly_series
  from months m
  left join comp on comp.month_start = m.month_start
  left join enr on enr.month_start = m.month_start;

  with learner_agg as (
    select
      uc.user_id,
      count(*)::integer as completed_units,
      coalesce(round(avg(uc.score), 1), 0) as avg_score,
      (count(*) * 100 + coalesce(round(avg(uc.score)), 0))::integer as xp
    from public.unit_completions uc
    join public.course_units u on u.id = uc.unit_id
    join public.courses c on c.id = u.course_id
    where c.organization_id = p_organization_id
      and (v_is_staff or uc.user_id = v_caller)
    group by uc.user_id
    order by xp desc, completed_units desc, uc.user_id asc
    limit 10
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'anonId', substr(replace(md5(l.user_id::text || ':' || p_organization_id::text), '-', ''), 1, 12),
      'label', 'Learner #' || upper(substr(md5(l.user_id::text || ':' || p_organization_id::text), 1, 6)),
      'xp', l.xp,
      'completedUnits', l.completed_units,
      'avgScore', l.avg_score
    )
    order by l.xp desc, l.completed_units desc, l.user_id asc
  ), '[]'::jsonb)
  into v_top_learners
  from learner_agg l;

  with course_unit_counts as (
    select u.course_id, count(*) filter (where u.status = 'published')::integer as published_units
    from public.course_units u
    join public.courses c on c.id = u.course_id
    where c.organization_id = p_organization_id
    group by u.course_id
  ),
  enrollment_progress as (
    select
      e.course_id,
      e.user_id,
      coalesce(cuc.published_units, 0) as total_units,
      count(uc.unit_id)::integer as done_units
    from public.course_enrollments e
    join public.courses c on c.id = e.course_id
    left join course_unit_counts cuc on cuc.course_id = e.course_id
    left join public.course_units u on u.course_id = e.course_id and u.status = 'published'
    left join public.unit_completions uc on uc.unit_id = u.id and uc.user_id = e.user_id
    where c.organization_id = p_organization_id
      and (v_is_staff or e.user_id = v_caller)
    group by e.course_id, e.user_id, cuc.published_units
  )
  select
    count(*) filter (where total_units > 0 and done_units >= total_units)::integer,
    count(*) filter (where done_units > 0 and (total_units = 0 or done_units < total_units))::integer,
    count(*) filter (where done_units = 0)::integer
  into v_passed_count, v_in_progress_count, v_enrolled_count
  from enrollment_progress;

  if v_is_staff then
    select count(*)::integer into v_not_started_count
    from public.organization_memberships m
    where m.organization_id = p_organization_id
      and m.seat_consumed = true
      and not exists (
        select 1
        from public.course_enrollments e
        join public.courses c on c.id = e.course_id
        where c.organization_id = p_organization_id
          and e.user_id = m.user_id
      );
  else
    select count(*)::integer into v_not_started_count
    from public.courses c
    where c.organization_id = p_organization_id
      and c.status = 'published'
      and not exists (
        select 1
        from public.course_enrollments e
        where e.course_id = c.id
          and e.user_id = v_caller
      );
  end if;

  return jsonb_build_object(
    'role', v_role,
    'is_staff', v_is_staff,
    'seats_used', coalesce(v_seats_used, 0),
    'max_seats', coalesce(v_max_seats, 0),
    'total_courses', coalesce(v_total_courses, 0),
    'published_courses', coalesce(v_published_courses, 0),
    'total_enrollments', coalesce(v_total_enrollments, 0),
    'completed_units_count', coalesce(v_completed_units_count, 0),
    'avg_score', coalesce(v_avg_score, 0),
    'activity_series', jsonb_build_object(
      'weekly', v_weekly_series,
      'monthly', v_monthly_series
    ),
    'top_learners', v_top_learners,
    'progress_breakdown', jsonb_build_object(
      'passed', coalesce(v_passed_count, 0),
      'inProgress', coalesce(v_in_progress_count, 0),
      'enrolled', coalesce(v_enrolled_count, 0),
      'notStarted', coalesce(v_not_started_count, 0)
    )
  );
end;
$$;

-- 12. Strict privilege grants on all new and updated RPCs
revoke all on function
  public.get_course_units_for_viewer(uuid),
  public.add_course_unit(uuid, text, text, text, jsonb, integer),
  public.publish_course(uuid),
  public.complete_course_unit(uuid),
  public.update_course_overview(uuid, text, text, text, boolean),
  public.update_course_unit_draft(uuid, text, jsonb, integer),
  public.publish_course_unit(uuid),
  public.submit_course_unit(uuid, jsonb, jsonb),
  public.reorder_course_modules(uuid, uuid[]),
  public.rename_course_module(uuid, text, text),
  public.delete_course_module(uuid),
  public.reorder_course_units(uuid, uuid[]),
  public.move_course_unit(uuid, uuid, integer),
  public.delete_course_unit(uuid),
  public.get_workspace_dashboard_stats(uuid)
from public, anon, authenticated;

grant execute on function
  public.get_course_units_for_viewer(uuid),
  public.add_course_unit(uuid, text, text, text, jsonb, integer),
  public.publish_course(uuid),
  public.complete_course_unit(uuid),
  public.update_course_overview(uuid, text, text, text, boolean),
  public.update_course_unit_draft(uuid, text, jsonb, integer),
  public.publish_course_unit(uuid),
  public.submit_course_unit(uuid, jsonb, jsonb),
  public.reorder_course_modules(uuid, uuid[]),
  public.rename_course_module(uuid, text, text),
  public.delete_course_module(uuid),
  public.reorder_course_units(uuid, uuid[]),
  public.move_course_unit(uuid, uuid, integer),
  public.delete_course_unit(uuid),
  public.get_workspace_dashboard_stats(uuid)
to authenticated;
