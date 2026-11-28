-- Modular Exam & HR Interview configuration, timer/answers persistence, and Custom Hostname metadata.

alter table public.assessments
  add column if not exists duration_minutes integer not null default 45 check (duration_minutes between 5 and 360),
  add column if not exists exam_mode text not null default 'ai_proctored' check (exam_mode in ('ai_proctored', 'hr_live_interview')),
  add column if not exists require_camera boolean not null default true,
  add column if not exists require_screen_share boolean not null default false,
  add column if not exists livekit_room_id text,
  add column if not exists candidate_email text,
  add column if not exists questions jsonb not null default '[]'::jsonb;

alter table public.proctoring_sessions
  add column if not exists deadline_at timestamptz,
  add column if not exists answers jsonb not null default '{}'::jsonb,
  add column if not exists review_flags jsonb not null default '[]'::jsonb;

alter table public.organizations
  add column if not exists custom_hostname_status text not null default 'unverified'
    check (custom_hostname_status in ('unverified', 'pending_dns', 'verified', 'error')),
  add column if not exists custom_hostname_meta jsonb not null default '{}'::jsonb;

create or replace function public.create_assessment_exam(
  p_organization_id uuid,
  p_title text,
  p_duration_minutes integer default 45,
  p_exam_mode text default 'ai_proctored',
  p_proctoring_tier text default 'AI_PROCTORED',
  p_require_camera boolean default true,
  p_require_screen_share boolean default false,
  p_livekit_room_id text default null,
  p_candidate_email text default null,
  p_questions jsonb default '[]'::jsonb
)
returns table (
  id uuid,
  organization_id uuid,
  title text,
  duration_minutes integer,
  exam_mode text,
  proctoring_tier text,
  require_camera boolean,
  require_screen_share boolean,
  livekit_room_id text
)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_clean_title text := btrim(p_title);
  v_row public.assessments%rowtype;
begin
  if v_caller is null or not (
    private.is_organization_author(p_organization_id)
    or private.is_organization_manager(p_organization_id)
    or exists (
      select 1 from public.organization_memberships m
      where m.organization_id = p_organization_id
        and m.user_id = v_caller
        and m.role in ('hr_interviewer', 'proctor')
    )
  ) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if v_clean_title is null or char_length(v_clean_title) not between 2 and 160 then
    raise exception 'invalid assessment title' using errcode = '22023';
  end if;
  if p_duration_minutes not between 5 and 360 then
    raise exception 'invalid duration_minutes' using errcode = '22023';
  end if;
  if p_exam_mode not in ('ai_proctored', 'hr_live_interview') then
    raise exception 'invalid exam_mode' using errcode = '22023';
  end if;
  if p_proctoring_tier not in ('BASIC_EVENT_MONITORING', 'AI_PROCTORED', 'RESERVED_LIVE_MONITORING') then
    raise exception 'invalid proctoring_tier' using errcode = '22023';
  end if;

  insert into public.assessments (
    organization_id,
    title,
    proctoring_tier,
    duration_minutes,
    exam_mode,
    require_camera,
    require_screen_share,
    livekit_room_id,
    candidate_email,
    questions,
    created_by
  )
  values (
    p_organization_id,
    v_clean_title,
    p_proctoring_tier,
    p_duration_minutes,
    p_exam_mode,
    coalesce(p_require_camera, true),
    coalesce(p_require_screen_share, false),
    nullif(btrim(coalesce(p_livekit_room_id, '')), ''),
    nullif(btrim(coalesce(p_candidate_email, '')), ''),
    coalesce(p_questions, '[]'::jsonb),
    v_caller
  )
  returning * into v_row;

  return query select
    v_row.id,
    v_row.organization_id,
    v_row.title,
    v_row.duration_minutes,
    v_row.exam_mode,
    v_row.proctoring_tier,
    v_row.require_camera,
    v_row.require_screen_share,
    v_row.livekit_room_id;
end;
$$;

create or replace function public.start_exam_session(
  p_assessment_id uuid
)
returns table (
  session_id uuid,
  assessment_id uuid,
  max_warnings integer,
  warning_count integer,
  deadline_at timestamptz,
  answers jsonb,
  review_flags jsonb
)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_assessment public.assessments%rowtype;
  v_session public.proctoring_sessions%rowtype;
begin
  select * into v_assessment from public.assessments where id = p_assessment_id;
  if not found or v_caller is null or not private.is_organization_member(v_assessment.organization_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select * into v_session
  from public.proctoring_sessions ps
  where ps.assessment_id = p_assessment_id
    and ps.user_id = v_caller
    and ps.status = 'active'
  order by ps.started_at desc
  limit 1;

  if not found then
    insert into public.proctoring_sessions (
      assessment_id,
      organization_id,
      user_id,
      status,
      deadline_at
    )
    values (
      p_assessment_id,
      v_assessment.organization_id,
      v_caller,
      'active',
      now() + make_interval(mins => v_assessment.duration_minutes)
    )
    returning * into v_session;
  elsif v_session.deadline_at is null then
    update public.proctoring_sessions
    set deadline_at = now() + make_interval(mins => v_assessment.duration_minutes)
    where id = v_session.id
    returning * into v_session;
  end if;

  return query select
    v_session.id,
    v_assessment.id,
    v_assessment.max_warnings,
    v_session.warning_count,
    v_session.deadline_at,
    v_session.answers,
    v_session.review_flags;
end;
$$;

create or replace function public.save_exam_answers(
  p_session_id uuid,
  p_answers jsonb,
  p_review_flags jsonb default '[]'::jsonb
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_session public.proctoring_sessions%rowtype;
begin
  select * into v_session from public.proctoring_sessions where id = p_session_id for update;
  if not found or v_caller is null or v_session.user_id <> v_caller then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if v_session.status <> 'active' then
    raise exception 'session is not active' using errcode = '22023';
  end if;

  update public.proctoring_sessions
  set
    answers = coalesce(p_answers, '{}'::jsonb),
    review_flags = coalesce(p_review_flags, '[]'::jsonb)
  where id = p_session_id;
end;
$$;

revoke all on function public.create_assessment_exam(uuid, text, integer, text, text, boolean, boolean, text, text, jsonb),
  public.start_exam_session(uuid),
  public.save_exam_answers(uuid, jsonb, jsonb) from public, anon, authenticated;

grant execute on function public.create_assessment_exam(uuid, text, integer, text, text, boolean, boolean, text, text, jsonb),
  public.start_exam_session(uuid),
  public.save_exam_answers(uuid, jsonb, jsonb) to authenticated;
