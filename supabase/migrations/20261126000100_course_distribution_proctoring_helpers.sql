-- Course distribution metadata updates, proctoring session starter, and manager audit log reads.

create or replace function public.update_course_distribution(
  p_course_id uuid,
  p_visibility text,
  p_price_cents integer default 0
)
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
  if p_visibility not in ('organization', 'marketplace', 'unlisted') then
    raise exception 'invalid course visibility' using errcode = '22023';
  end if;
  if p_price_cents is null or p_price_cents < 0 or p_price_cents > 10000000 then
    raise exception 'invalid course price_cents' using errcode = '22023';
  end if;

  update public.courses
  set
    visibility = p_visibility,
    price_cents = p_price_cents,
    updated_at = now()
  where id = p_course_id;
end;
$$;

create or replace function public.start_proctoring_session(
  p_organization_id uuid,
  p_title text,
  p_proctoring_tier text default 'AI_PROCTORED',
  p_code_provider text default 'onlinecompiler'
)
returns table (session_id uuid, assessment_id uuid, max_warnings integer)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_clean_title text := btrim(p_title);
  v_assessment_id uuid;
  v_max_warnings integer := 5;
  v_session_id uuid;
begin
  if v_caller is null or not private.is_organization_member(p_organization_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if v_clean_title is null or char_length(v_clean_title) not between 1 and 160 then
    raise exception 'invalid assessment title' using errcode = '22023';
  end if;
  if p_proctoring_tier not in ('BASIC_EVENT_MONITORING', 'AI_PROCTORED', 'RESERVED_LIVE_MONITORING') then
    raise exception 'invalid proctoring tier' using errcode = '22023';
  end if;
  if p_code_provider not in ('onlinecompiler', 'judge0', 'piston', 'fixture') then
    raise exception 'invalid code_execution_provider' using errcode = '22023';
  end if;

  select a.id, a.max_warnings into v_assessment_id, v_max_warnings
  from public.assessments a
  where a.organization_id = p_organization_id
    and a.title = v_clean_title
    and a.proctoring_tier = p_proctoring_tier
  order by a.created_at desc
  limit 1;

  if v_assessment_id is null then
    insert into public.assessments (organization_id, title, proctoring_tier, code_execution_provider, created_by)
    values (p_organization_id, v_clean_title, p_proctoring_tier, p_code_provider, v_caller)
    returning id, assessments.max_warnings into v_assessment_id, v_max_warnings;
  end if;

  select ps.id into v_session_id
  from public.proctoring_sessions ps
  where ps.assessment_id = v_assessment_id
    and ps.user_id = v_caller
    and ps.status = 'active'
  order by ps.started_at desc
  limit 1;

  if v_session_id is null then
    insert into public.proctoring_sessions (assessment_id, organization_id, user_id, status)
    values (v_assessment_id, p_organization_id, v_caller, 'active')
    returning id into v_session_id;
  end if;

  return query select v_session_id, v_assessment_id, v_max_warnings;
end;
$$;

revoke all on function public.update_course_distribution(uuid, text, integer),
  public.start_proctoring_session(uuid, text, text, text) from public, anon, authenticated;

grant execute on function public.update_course_distribution(uuid, text, integer),
  public.start_proctoring_session(uuid, text, text, text) to authenticated;

drop policy if exists outbox_read_manager on public.outbox_events;
create policy outbox_read_manager on public.outbox_events
  for select to authenticated
  using (private.is_organization_manager(organization_id));

grant select on public.outbox_events to authenticated;
grant select on public.course_enrollments to authenticated;

drop policy if exists enrollments_read_own on public.course_enrollments;
create policy enrollments_read_own on public.course_enrollments
  for select to authenticated
  using (user_id = (select auth.uid()));
