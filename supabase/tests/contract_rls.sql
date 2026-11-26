\set ON_ERROR_STOP on
begin;

insert into auth.users (id) values
  ('10000000-0000-4000-8000-000000000001'), -- org A owner
  ('10000000-0000-4000-8000-000000000002'), -- org A instructor
  ('10000000-0000-4000-8000-000000000003'), -- org A member
  ('10000000-0000-4000-8000-000000000004'), -- org B owner (other org)
  ('10000000-0000-4000-8000-000000000005'); -- third user for seat cap test

-- Create org A with max_seats = 2 via RPC as owner
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select set_config('test.org_a', public.create_organization('University Alpha', 'university-alpha', 'institution', 2)::text, true);

-- Verify atomic seat allocation succeeds for slot 2/2 and fails cleanly on slot 3/2
select public.allocate_organization_seat(current_setting('test.org_a')::uuid, '10000000-0000-4000-8000-000000000002', 'instructor');

-- Verify instructor cannot allocate seats or promote privileges
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
do $$ begin
  begin
    perform public.allocate_organization_seat(current_setting('test.org_a')::uuid, '10000000-0000-4000-8000-000000000003', 'admin');
    raise exception 'instructor unexpectedly allocated admin role';
  exception when sqlstate '42501' then null; end;
end $$;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);

do $$ begin
  begin
    perform public.allocate_organization_seat(current_setting('test.org_a')::uuid, '10000000-0000-4000-8000-000000000003', 'member');
    raise exception 'seat limit unexpectedly exceeded';
  exception when sqlstate 'P0001' then null; end;
end $$;

reset role;
-- Bump max_seats to 3 and add member
update public.organizations set max_seats = 3 where id = current_setting('test.org_a')::uuid;
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select public.allocate_organization_seat(current_setting('test.org_a')::uuid, '10000000-0000-4000-8000-000000000003', 'member');

-- Create modular Cyber course as instructor (role = instructor)
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select set_config('test.course_id', public.create_course(current_setting('test.org_a')::uuid, 'Applied Cyber Defense', 'Hands-on labs', 'cybersecurity', 'marketplace', 0)::text, true);
select set_config('test.mod_id', public.add_course_module(current_setting('test.course_id')::uuid, 'Module 1: Recon & Network Inspection', 'Firecracker packet capture lab')::text, true);
select set_config('test.unit_id', public.add_course_unit(current_setting('test.mod_id')::uuid, 'Lab 1.1: tcpdump Packet Triage', 'CYBER_LAB', 'e2b', '{"template":"cyber-kali-lite"}'::jsonb, 25)::text, true);
select public.publish_course(current_setting('test.course_id')::uuid);

-- Verify member (org A) sees course, must enroll before reading units, and completes unit
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
do $$ begin
  if (select count(*) from public.courses) <> 1 or exists (select 1 from public.course_units) then
    raise exception 'member should see published course catalog but not un-enrolled unit content';
  end if;
end $$;
select public.enroll_in_course(current_setting('test.course_id')::uuid);
select public.complete_course_unit(current_setting('test.unit_id')::uuid);
do $$ begin
  if (select count(*) from public.course_units) <> 1 or (select count(*) from public.unit_completions) <> 1 then
    raise exception 'enrolled member failed to access or complete unit';
  end if;
end $$;

-- Verify cross-tenant Marketplace discovery works for free marketplace course, while direct draft org isolation holds
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000004', true);
select set_config('test.org_b', public.create_organization('Beta Bootcamp', 'beta-bootcamp', 'partner', 10)::text, true);
select set_config('test.private_course', public.create_course(current_setting('test.org_b')::uuid, 'Private Bootcamp Cohort', 'Internal only', 'software', 'organization', 0)::text, true);

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
do $$ begin
  if exists (select 1 from public.courses where id = current_setting('test.private_course')::uuid) then
    raise exception 'org A member read org B private draft course';
  end if;
end $$;

-- Verify proctoring event logging & transactional outbox atomic insert
reset role;
insert into public.assessments (id, organization_id, course_id, title, proctoring_tier, code_execution_provider, created_by)
values ('aaaaaaaa-0000-4000-8000-000000000001', current_setting('test.org_a')::uuid, current_setting('test.course_id')::uuid, 'Cyber Midterm', 'AI_PROCTORED', 'onlinecompiler', '10000000-0000-4000-8000-000000000001');
insert into public.proctoring_sessions (id, assessment_id, organization_id, user_id)
values ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', current_setting('test.org_a')::uuid, '10000000-0000-4000-8000-000000000003');

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
do $$
declare v_warnings integer;
begin
  v_warnings := public.record_proctoring_event('bbbbbbbb-0000-4000-8000-000000000001', 'SKILIQ_SDK', 'TAB_SWITCH', 'warning', '{"count":1}'::jsonb);
  if v_warnings <> 1 then
    raise exception 'expected 1 warning, got %', v_warnings;
  end if;
end $$;

-- Org B owner cannot read Org A proctoring events
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000004', true);
do $$ begin
  if exists (select 1 from public.proctoring_events) then
    raise exception 'cross-tenant proctoring event leak';
  end if;
end $$;

-- Verify admin cannot demote owner, escalate another user to admin, or mutate custom_hostname directly
reset role;
update public.organizations set max_seats = 4 where id = current_setting('test.org_a')::uuid;
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select public.allocate_organization_seat(current_setting('test.org_a')::uuid, '10000000-0000-4000-8000-000000000005', 'admin');

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000005', true);
do $$ begin
  begin
    perform public.allocate_organization_seat(current_setting('test.org_a')::uuid, '10000000-0000-4000-8000-000000000001', 'member');
    raise exception 'admin unexpectedly demoted owner';
  exception when sqlstate '42501' then null; end;

  begin
    perform public.allocate_organization_seat(current_setting('test.org_a')::uuid, '10000000-0000-4000-8000-000000000003', 'admin');
    raise exception 'admin unexpectedly promoted member to admin';
  exception when sqlstate '42501' then null; end;

  begin
    update public.organizations set custom_hostname = 'spoof.example.com' where id = current_setting('test.org_a')::uuid;
    raise exception 'authenticated user unexpectedly mutated custom_hostname';
  exception when sqlstate '42501' then null; end;
end $$;

-- Verify workspace_api_keys (manager-only) and live_video_sessions (staff write, member read)
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
insert into public.workspace_api_keys (organization_id, name, key_prefix, key_hash, scopes, created_by)
values (
  current_setting('test.org_a')::uuid,
  'Zapier Integration Key',
  'mnt_live_ab12cd34',
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  array['courses:read'],
  '10000000-0000-4000-8000-000000000001'
);

insert into public.live_video_sessions (organization_id, room_id, title, mode, stage_engine, broadcast_engine, created_by)
values (
  current_setting('test.org_a')::uuid,
  'hr-panel-systems-1',
  'Principal Systems Interview',
  'hr_interview',
  'livekit_webrtc',
  'none',
  '10000000-0000-4000-8000-000000000001'
);

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
do $$ begin
  if exists (select 1 from public.workspace_api_keys) then
    raise exception 'ordinary member unexpectedly read workspace API keys';
  end if;
  if (select count(*) from public.live_video_sessions) <> 1 then
    raise exception 'org member failed to read live_video_sessions';
  end if;
end $$;

-- Verify update_course_distribution and start_proctoring_session RBAC + tenant bounds
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select public.update_course_distribution(current_setting('test.course_id')::uuid, 'marketplace', 4900);

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
do $$ begin
  begin
    perform public.update_course_distribution(current_setting('test.course_id')::uuid, 'organization', 0);
    raise exception 'member unexpectedly changed course distribution';
  exception when sqlstate '42501' then null; end;

  if not exists (
    select 1 from public.start_proctoring_session(current_setting('test.org_a')::uuid, 'Live Hybrid Exam', 'AI_PROCTORED', 'onlinecompiler')
  ) then
    raise exception 'org member failed to start proctoring session';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000004', true);
do $$ begin
  begin
    perform public.start_proctoring_session(current_setting('test.org_a')::uuid, 'Unauthorized Exam', 'AI_PROCTORED', 'onlinecompiler');
    raise exception 'outsider unexpectedly started proctoring session';
  exception when sqlstate '42501' then null; end;
end $$;

rollback;
