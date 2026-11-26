-- Multi-select quiz safety: never hydrate answer arrays to learners and grade
-- both single- and multiple-answer blocks inside the security-definer RPC.

create or replace function public.get_course_units_for_viewer(p_course_id uuid)
returns table (
  id uuid, module_id uuid, title text, kind text, execution_provider text,
  status text, content jsonb, draft_content jsonb,
  estimated_minutes integer, "position" integer
)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_org_id uuid;
  v_is_author boolean := false;
begin
  if v_caller is null or not private.can_access_course_content(p_course_id) then return; end if;

  select c.organization_id into v_org_id from public.courses c where c.id = p_course_id;
  if v_org_id is null then return; end if;
  v_is_author := private.is_organization_author(v_org_id);

  return query
  select
    u.id, u.module_id, u.title, u.kind, u.execution_provider, u.status,
    case
      when v_is_author then u.content
      when jsonb_typeof(u.content) = 'object' and jsonb_typeof(u.content->'blocks') = 'array' then
        jsonb_set(
          u.content - 'correctChoiceIndex' - 'correctIndexes',
          '{blocks}',
          coalesce((
            select jsonb_agg(
              case when jsonb_typeof(elem) = 'object' and elem->>'type' = 'quiz'
                then elem - 'correctIndex' - 'correctChoiceIndex' - 'correctIndexes'
                else elem end
              order by ord
            )
            from jsonb_array_elements(u.content->'blocks') with ordinality as t(elem, ord)
          ), '[]'::jsonb),
          true
        )
      when jsonb_typeof(u.content) = 'object' then u.content - 'correctChoiceIndex' - 'correctIndexes'
      else coalesce(u.content, '{}'::jsonb)
    end as content,
    case when v_is_author then u.draft_content else null::jsonb end as draft_content,
    u.estimated_minutes, u.position
  from public.course_units u
  join public.course_modules m on m.id = u.module_id
  where u.course_id = p_course_id and (v_is_author or u.status = 'published')
  order by m.position asc, u.position asc;
end;
$$;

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
  v_expected_many jsonb;
  v_selected_many jsonb;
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

  if v_course_id is null or auth.uid() is null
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
    for v_block in select value from jsonb_array_elements(v_content->'blocks') where value->>'type' = 'quiz'
    loop
      v_block_id := coalesce(v_block->>'id', '');
      if v_block->>'selectionMode' = 'multiple' then
        v_expected_many := coalesce(v_block->'correctIndexes', '[]'::jsonb);
        v_selected_many := v_quiz_answers->v_block_id;
        v_is_correct := jsonb_typeof(v_expected_many) = 'array'
          and jsonb_array_length(v_expected_many) > 0
          and jsonb_typeof(v_selected_many) = 'array'
          and jsonb_array_length(v_selected_many) = jsonb_array_length(v_expected_many)
          and v_selected_many @> v_expected_many
          and v_expected_many @> v_selected_many
          and not exists (
            select 1 from jsonb_array_elements_text(v_selected_many) value
            where value !~ '^[0-9]{1,9}$'
          );
      else
        v_expected := case when (v_block->>'correctIndex') ~ '^[0-9]{1,9}$' then (v_block->>'correctIndex')::integer else 0 end;
        v_raw_answer := v_quiz_answers->>v_block_id;
        v_selected := case when v_raw_answer ~ '^[0-9]{1,9}$' then v_raw_answer::integer else null end;
        v_is_correct := v_selected is not null and v_selected = v_expected;
      end if;

      v_quiz_count := v_quiz_count + 1;
      if v_is_correct then v_correct_count := v_correct_count + 1; end if;
      v_quizzes_feedback := v_quizzes_feedback || jsonb_build_object(v_block_id, jsonb_build_object('correct', v_is_correct));
    end loop;
  end if;

  v_score := case when v_quiz_count = 0 then 100.00 else round((v_correct_count::numeric / v_quiz_count::numeric) * 100, 2) end;
  v_feedback := jsonb_build_object('quizzes', v_quizzes_feedback, 'correctCount', v_correct_count, 'totalQuizzes', v_quiz_count, 'score', v_score);
  if v_quiz_count > 0 and v_correct_count < v_quiz_count then
    raise exception 'quiz answers incorrect or incomplete' using errcode = '22023', detail = v_feedback::text;
  end if;

  insert into public.unit_completions (unit_id, user_id, score, responses, completed_at)
  values (p_unit_id, auth.uid(), v_score, jsonb_build_object('quiz', v_quiz_answers, 'openEnded', v_open_responses), now())
  on conflict (unit_id, user_id) do update
  set score = excluded.score, responses = excluded.responses, completed_at = now();

  return query select true, v_score, v_feedback;
end;
$$;

revoke all on function public.get_course_units_for_viewer(uuid) from public, anon;
grant execute on function public.get_course_units_for_viewer(uuid) to authenticated;
revoke all on function public.submit_course_unit(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.submit_course_unit(uuid, jsonb, jsonb) to authenticated;

-- Align thumbnail_path check with mentrily-assets Storage RLS (<org_id>/<course_id>/... or legacy courses/<org_id>/<course_id>/...)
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
  v_org_prefix text;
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

  v_org_prefix := v_course.organization_id::text || '/' || p_course_id::text;
  if not v_clear and p_thumbnail_path is not null then
    if v_clean_thumb is null
       or char_length(v_clean_thumb) > 512
       or position('..' in v_clean_thumb) > 0
       or (
         v_clean_thumb !~ ('^' || v_org_prefix || '/[A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)*$')
         and v_clean_thumb !~ ('^courses/' || v_org_prefix || '/[A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)*$')
       ) then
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

-- Recognize 'web' block -> ('CODE', 'webcontainer') in update_course_unit_draft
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
  select u.course_id into v_course_id
  from public.course_units u
  where u.id = p_unit_id;

  if v_course_id is null or auth.uid() is null then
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

  if p_estimated_minutes is not null and p_estimated_minutes not between 1 and 600 then
    raise exception 'estimated_minutes must be between 1 and 600' using errcode = '22023';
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
    elsif exists (select 1 from jsonb_array_elements(v_blocks) b where b->>'type' = 'web') then
      v_next_kind := 'CODE'; v_next_provider := 'webcontainer';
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

revoke all on function public.update_course_overview(uuid, text, text, text, boolean),
  public.update_course_unit_draft(uuid, text, jsonb, integer) from public, anon;
grant execute on function public.update_course_overview(uuid, text, text, text, boolean),
  public.update_course_unit_draft(uuid, text, jsonb, integer) to authenticated;
