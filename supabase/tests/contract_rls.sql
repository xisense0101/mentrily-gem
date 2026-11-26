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

-- ============================================================================
-- Task 2 Contract Tests: Reorder, Move, Delete, Staged Drafts, Quiz Grading & Dashboard Stats
-- ============================================================================

-- 1. Module reorder, rename & delete compaction
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select set_config('test.mod_2', public.add_course_module(current_setting('test.course_id')::uuid, 'Module 2: Memory Forensics', 'Volatility workflows')::text, true);
select set_config('test.mod_3', public.add_course_module(current_setting('test.course_id')::uuid, 'Module 3: Incident Triage', 'Timeline analysis')::text, true);

select public.reorder_course_modules(
  current_setting('test.course_id')::uuid,
  array[
    current_setting('test.mod_3')::uuid,
    current_setting('test.mod_id')::uuid,
    current_setting('test.mod_2')::uuid
  ]
);

do $$ begin
  if (select position from public.course_modules where id = current_setting('test.mod_3')::uuid) <> 0
     or (select position from public.course_modules where id = current_setting('test.mod_id')::uuid) <> 1
     or (select position from public.course_modules where id = current_setting('test.mod_2')::uuid) <> 2 then
    raise exception 'reorder_course_modules did not apply expected positions';
  end if;

  -- Reject duplicate or mismatched module IDs
  begin
    perform public.reorder_course_modules(
      current_setting('test.course_id')::uuid,
      array[current_setting('test.mod_id')::uuid, current_setting('test.mod_id')::uuid, current_setting('test.mod_2')::uuid]
    );
    raise exception 'reorder_course_modules accepted duplicate module ids';
  exception when sqlstate '22023' then null; end;

  begin
    perform public.reorder_course_modules(
      current_setting('test.course_id')::uuid,
      array[current_setting('test.mod_id')::uuid]
    );
    raise exception 'reorder_course_modules accepted incomplete module list';
  exception when sqlstate '22023' then null; end;
end $$;

-- Rename & delete module with gap compaction
select public.rename_course_module(current_setting('test.mod_2')::uuid, 'Module 2: Live Memory Forensics', 'Updated summary');
do $$ begin
  if (select title from public.course_modules where id = current_setting('test.mod_2')::uuid) <> 'Module 2: Live Memory Forensics' then
    raise exception 'rename_course_module did not update title';
  end if;
end $$;

select public.delete_course_module(current_setting('test.mod_2')::uuid);
do $$ begin
  if (select count(*) from public.course_modules where course_id = current_setting('test.course_id')::uuid) <> 2
     or (select position from public.course_modules where id = current_setting('test.mod_3')::uuid) <> 0
     or (select position from public.course_modules where id = current_setting('test.mod_id')::uuid) <> 1 then
    raise exception 'delete_course_module did not compact module positions to 0..N-1';
  end if;
end $$;

-- 2. Unit reorder, cross-module move, cross-course rejection & delete compaction
select set_config('test.unit_2', public.add_course_unit(current_setting('test.mod_id')::uuid, 'Lab 1.2: Wireshark Filters', 'TEXT', 'none', '{"blocks":[{"id":"b-w1","type":"text","html":"<p>Filters</p>"}]}'::jsonb, 15)::text, true);
select set_config('test.unit_3', public.add_course_unit(current_setting('test.mod_id')::uuid, 'Lab 1.3: PCAP Carving', 'TEXT', 'none', '{"blocks":[{"id":"b-p1","type":"text","html":"<p>Carving</p>"}]}'::jsonb, 20)::text, true);

select public.reorder_course_units(
  current_setting('test.mod_id')::uuid,
  array[
    current_setting('test.unit_3')::uuid,
    current_setting('test.unit_id')::uuid,
    current_setting('test.unit_2')::uuid
  ]
);

do $$ begin
  if (select position from public.course_units where id = current_setting('test.unit_3')::uuid) <> 0
     or (select position from public.course_units where id = current_setting('test.unit_id')::uuid) <> 1
     or (select position from public.course_units where id = current_setting('test.unit_2')::uuid) <> 2 then
    raise exception 'reorder_course_units did not permute unit positions cleanly';
  end if;
end $$;

-- Move unit_2 into mod_3 at index 0 and compact source mod_id
select public.move_course_unit(current_setting('test.unit_2')::uuid, current_setting('test.mod_3')::uuid, 0);
do $$ begin
  if (select module_id from public.course_units where id = current_setting('test.unit_2')::uuid) <> current_setting('test.mod_3')::uuid
     or (select position from public.course_units where id = current_setting('test.unit_2')::uuid) <> 0
     or (select position from public.course_units where id = current_setting('test.unit_3')::uuid) <> 0
     or (select position from public.course_units where id = current_setting('test.unit_id')::uuid) <> 1 then
    raise exception 'move_course_unit did not update target module or compact source module positions';
  end if;
end $$;

-- Same-module move within mod_id (move unit_id from 1 -> 0) and back
select public.move_course_unit(current_setting('test.unit_id')::uuid, current_setting('test.mod_id')::uuid, 0);
do $$ begin
  if (select position from public.course_units where id = current_setting('test.unit_id')::uuid) <> 0
     or (select position from public.course_units where id = current_setting('test.unit_3')::uuid) <> 1 then
    raise exception 'same-module move_course_unit failed';
  end if;
end $$;
select public.move_course_unit(current_setting('test.unit_3')::uuid, current_setting('test.mod_id')::uuid, 0);

-- Create a second course in org A and verify cross-course move fails with 22023
select set_config('test.course_2', public.create_course(current_setting('test.org_a')::uuid, 'Second Course', 'Separate', 'software', 'organization', 0)::text, true);
select set_config('test.course_2_mod', public.add_course_module(current_setting('test.course_2')::uuid, 'C2 Mod 1', '')::text, true);
do $$ begin
  begin
    perform public.move_course_unit(current_setting('test.unit_2')::uuid, current_setting('test.course_2_mod')::uuid, 0);
    raise exception 'move_course_unit unexpectedly moved unit across courses';
  exception when sqlstate '22023' then null; end;
end $$;

-- Delete unit_3 and verify remaining unit in mod_id compacts to position 0
select public.delete_course_unit(current_setting('test.unit_3')::uuid);
do $$ begin
  if (select count(*) from public.course_units where module_id = current_setting('test.mod_id')::uuid) <> 1
     or (select position from public.course_units where id = current_setting('test.unit_id')::uuid) <> 0 then
    raise exception 'delete_course_unit did not compact remaining unit positions';
  end if;
end $$;

-- Non-author cannot reorder/rename/delete
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
do $$ begin
  begin
    perform public.delete_course_unit(current_setting('test.unit_2')::uuid);
    raise exception 'non-author unexpectedly deleted unit';
  exception when sqlstate '42501' then null; end;

  begin
    perform public.rename_course_module(current_setting('test.mod_id')::uuid, 'Hacked', null);
    raise exception 'non-author unexpectedly renamed module';
  exception when sqlstate '42501' then null; end;

  begin
    perform public.reorder_course_modules(current_setting('test.course_id')::uuid, array[current_setting('test.mod_3')::uuid, current_setting('test.mod_id')::uuid]);
    raise exception 'non-author unexpectedly reordered modules';
  exception when sqlstate '42501' then null; end;
end $$;

-- 3. Staged draft isolation, 256 KB cap, kind auto-derivation & publish promotion
-- unit_2 is currently status = 'draft' inside published test.course_id -> enrolled member MUST NOT see it!
do $$ begin
  if exists (select 1 from public.course_units where id = current_setting('test.unit_2')::uuid) then
    raise exception 'enrolled member unexpectedly saw unpublished draft unit';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
-- Reject > 256 KB draft payload
do $$ begin
  begin
    perform public.update_course_unit_draft(
      current_setting('test.unit_2')::uuid,
      'Too Big',
      jsonb_build_object('blocks', jsonb_build_array(jsonb_build_object('id', 'huge', 'type', 'text', 'html', repeat('a', 270000)))),
      15
    );
    raise exception 'update_course_unit_draft accepted >256KB payload';
  exception when sqlstate '22023' then null; end;

  begin
    perform public.update_course_unit_draft(current_setting('test.unit_2')::uuid, 'No Blocks', '{}'::jsonb, 15);
    raise exception 'update_course_unit_draft accepted payload without blocks array';
  exception when sqlstate '22023' then null; end;
end $$;

-- Update draft with a quiz block -> auto-derives kind = 'QUIZ', keeps status = 'draft' & content = '{}'
select public.update_course_unit_draft(
  current_setting('test.unit_2')::uuid,
  'Checkpoint Quiz 1.2',
  '{"blocks":[{"id":"t1","type":"text","html":"<p>Check your understanding</p>"},{"id":"q1","type":"quiz","question":"Default HTTPS port?","choices":["80","443"],"correctIndex":1}]}'::jsonb,
  12
);

do $$ begin
  if (select kind from public.course_units where id = current_setting('test.unit_2')::uuid) <> 'QUIZ'
     or (select execution_provider from public.course_units where id = current_setting('test.unit_2')::uuid) <> 'none'
     or (select status from public.course_units where id = current_setting('test.unit_2')::uuid) <> 'draft'
     or (select content from public.get_course_units_for_viewer(current_setting('test.course_id')::uuid) where id = current_setting('test.unit_2')::uuid) <> '{}'::jsonb
     or (select draft_content->'blocks'->1->>'correctIndex' from public.get_course_units_for_viewer(current_setting('test.course_id')::uuid) where id = current_setting('test.unit_2')::uuid) <> '1' then
    raise exception 'update_course_unit_draft did not stage draft cleanly or derive kind=QUIZ';
  end if;
end $$;

-- Enrolled member still cannot see unit_2 before publish_course_unit (both direct table & viewer RPC)
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
do $$ begin
  if exists (select 1 from public.course_units where id = current_setting('test.unit_2')::uuid)
     or exists (select 1 from public.get_course_units_for_viewer(current_setting('test.course_id')::uuid) where id = current_setting('test.unit_2')::uuid) then
    raise exception 'enrolled member saw staged draft before publish_course_unit';
  end if;
end $$;

-- Author publishes unit_2
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select public.publish_course_unit(current_setting('test.unit_2')::uuid);

-- Author stages a newer draft edit on published unit_2; member must still read previous live content sanitized!
select public.update_course_unit_draft(
  current_setting('test.unit_2')::uuid,
  'Checkpoint Quiz 1.2 (v2 draft)',
  '{"blocks":[{"id":"t1","type":"text","html":"<p>V2 unpublished text</p>"},{"id":"q1","type":"quiz","question":"Default HTTPS port?","choices":["80","443"],"correctIndex":1}]}'::jsonb,
  12
);

-- 4. Column-level isolation, sanitized learner viewer RPC, quiz grading & complete_course_unit gating
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
do $$
declare
  v_viewer_unit record;
  v_detail text;
begin
  -- Direct select on restricted columns content / draft_content must fail with 42501
  begin
    execute 'select content from public.course_units limit 1';
    raise exception 'learner unexpectedly selected restricted column content directly';
  exception when sqlstate '42501' then null; end;

  begin
    execute 'select draft_content from public.course_units limit 1';
    raise exception 'learner unexpectedly selected restricted column draft_content directly';
  exception when sqlstate '42501' then null; end;

  select * into v_viewer_unit
  from public.get_course_units_for_viewer(current_setting('test.course_id')::uuid)
  where id = current_setting('test.unit_2')::uuid;

  if v_viewer_unit.content->'blocks'->0->>'html' <> '<p>Check your understanding</p>' then
    raise exception 'enrolled member saw uncommitted draft_content instead of published content';
  end if;

  if v_viewer_unit.draft_content is not null then
    raise exception 'learner viewer RPC leaked draft_content';
  end if;

  if (v_viewer_unit.content->'blocks'->1) ? 'correctIndex'
     or (v_viewer_unit.content->'blocks'->1) ? 'correctChoiceIndex'
     or v_viewer_unit.content ? 'correctChoiceIndex' then
    raise exception 'learner viewer RPC leaked quiz answer key: %', v_viewer_unit.content;
  end if;

  begin
    perform public.complete_course_unit(current_setting('test.unit_2')::uuid);
    raise exception 'complete_course_unit bypassed quiz grading';
  exception when sqlstate '22023' then null; end;

  begin
    perform * from public.submit_course_unit(current_setting('test.unit_2')::uuid, '{"q1": 0}'::jsonb, '{"oe1":"test"}'::jsonb);
    raise exception 'submit_course_unit accepted wrong quiz answer';
  exception when sqlstate '22023' then null; end;

  begin
    perform * from public.submit_course_unit(current_setting('test.unit_2')::uuid, '{"q1": "not-an-int"}'::jsonb, '{}'::jsonb);
    raise exception 'submit_course_unit accepted non-numeric quiz answer';
  exception when sqlstate '22023' then null; end;

  -- Oversized integer answer must fail cleanly with 22023 feedback JSON instead of 22003 overflow
  begin
    perform * from public.submit_course_unit(current_setting('test.unit_2')::uuid, '{"q1": 9999999999}'::jsonb, '{}'::jsonb);
    raise exception 'submit_course_unit accepted oversized integer quiz answer';
  exception when sqlstate '22023' then
    get stacked diagnostics v_detail = pg_exception_detail;
    if position('correctIndex' in coalesce(v_detail, '')) > 0
       or coalesce(v_detail, '')::jsonb->'quizzes'->'q1'->>'correct' <> 'false' then
      raise exception 'oversized quiz error detail unexpected: %', v_detail;
    end if;
  end;

  if exists (select 1 from public.unit_completions where unit_id = current_setting('test.unit_2')::uuid and user_id = '10000000-0000-4000-8000-000000000003') then
    raise exception 'failed quiz attempt unexpectedly recorded unit_completion';
  end if;
end $$;

-- Un-enrolled viewer gets 0 rows from get_course_units_for_viewer without error
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000004', true);
do $$ begin
  if exists (select 1 from public.get_course_units_for_viewer(current_setting('test.course_id')::uuid)) then
    raise exception 'un-enrolled user unexpectedly read units via get_course_units_for_viewer';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);

do $$
declare
  v_res record;
begin
  select * into v_res from public.submit_course_unit(current_setting('test.unit_2')::uuid, '{"q1": 1}'::jsonb, '{"oe1":"Port 443 uses TLS"}'::jsonb);
  if v_res.passed is not true or v_res.score <> 100 then
    raise exception 'submit_course_unit did not pass with score 100';
  end if;
  if not exists (
    select 1 from public.unit_completions
    where unit_id = current_setting('test.unit_2')::uuid
      and user_id = '10000000-0000-4000-8000-000000000003'
      and score = 100
      and responses->'quiz'->>'q1' = '1'
      and responses->'openEnded'->>'oe1' = 'Port 443 uses TLS'
  ) then
    raise exception 'unit_completions did not store score and responses';
  end if;
end $$;

-- Multi-select answers stay server-side and are graded as an order-independent set.
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select public.update_course_unit_draft(
  current_setting('test.unit_2')::uuid,
  'Multi-select checkpoint',
  '{"blocks":[{"id":"q-many","type":"quiz","question":"Choose two","choices":["A","B","C"],"selectionMode":"multiple","correctIndexes":[0,2]}]}'::jsonb,
  5
);
select public.publish_course_unit(current_setting('test.unit_2')::uuid);

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
do $$
declare
  v_content jsonb;
  v_res record;
begin
  select content into v_content
  from public.get_course_units_for_viewer(current_setting('test.course_id')::uuid)
  where id = current_setting('test.unit_2')::uuid;

  if (v_content->'blocks'->0) ? 'correctIndexes' then
    raise exception 'learner viewer RPC leaked multi-select answer keys';
  end if;

  begin
    perform * from public.submit_course_unit(current_setting('test.unit_2')::uuid, '{"q-many":[0,1]}'::jsonb, '{}'::jsonb);
    raise exception 'submit_course_unit accepted an incorrect multi-select set';
  exception when sqlstate '22023' then null; end;

  select * into v_res from public.submit_course_unit(current_setting('test.unit_2')::uuid, '{"q-many":[2,0]}'::jsonb, '{}'::jsonb);
  if v_res.passed is not true or v_res.score <> 100 then
    raise exception 'submit_course_unit rejected a correct order-independent multi-select set';
  end if;
end $$;

-- 5. Course overview & thumbnail path validation
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select public.update_course_overview(
  current_setting('test.course_id')::uuid,
  'Applied Cyber Defense v2',
  'Updated hands-on course',
  'courses/' || current_setting('test.org_a') || '/' || current_setting('test.course_id') || '/cover.png',
  false
);
do $$ begin
  if (select title from public.courses where id = current_setting('test.course_id')::uuid) <> 'Applied Cyber Defense v2'
     or (select thumbnail_path from public.courses where id = current_setting('test.course_id')::uuid) not like 'courses/%/cover.png' then
    raise exception 'update_course_overview failed to update title or thumbnail_path';
  end if;

  begin
    perform public.update_course_overview(current_setting('test.course_id')::uuid, 'Bad Thumb', null, 'courses/../etc/passwd', false);
    raise exception 'update_course_overview accepted path traversal';
  exception when sqlstate '22023' then null; end;

  begin
    perform public.update_course_overview(
      current_setting('test.course_id')::uuid,
      'Cross Tenant Thumb',
      null,
      'courses/' || current_setting('test.org_b') || '/' || current_setting('test.course_id') || '/cover.png',
      false
    );
    raise exception 'update_course_overview accepted cross-tenant thumbnail path';
  exception when sqlstate '22023' then null; end;

  begin
    perform public.update_course_overview(
      current_setting('test.course_id')::uuid,
      'Wrong Course Thumb',
      null,
      'courses/' || current_setting('test.org_a') || '/' || current_setting('test.course_2') || '/cover.png',
      false
    );
    raise exception 'update_course_overview accepted other course thumbnail path';
  exception when sqlstate '22023' then null; end;

  begin
    perform public.update_course_overview(current_setting('test.course_id')::uuid, 'Whitespace Thumb', null, '   ', false);
    raise exception 'update_course_overview accepted whitespace thumbnail path';
  exception when sqlstate '22023' then null; end;
end $$;

select public.update_course_overview(current_setting('test.course_id')::uuid, 'Applied Cyber Defense v2', null, null, true);
do $$ begin
  if (select thumbnail_path from public.courses where id = current_setting('test.course_id')::uuid) is not null then
    raise exception 'update_course_overview did not clear thumbnail_path';
  end if;
end $$;

-- 6. Role-gated get_workspace_dashboard_stats (staff org-wide vs member self-only)
-- Have admin (0005) enroll and complete unit_id so org A has 2 distinct active learners
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000005', true);
select public.enroll_in_course(current_setting('test.course_id')::uuid);
select public.complete_course_unit(current_setting('test.unit_id')::uuid);

-- Instructor sees org-wide stats (3 completions, 2 enrollments, 2 anonymized learners)
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
do $$
declare
  v_stats jsonb;
begin
  v_stats := public.get_workspace_dashboard_stats(current_setting('test.org_a')::uuid);
  if (v_stats->>'completed_units_count')::int <> 3
     or (v_stats->>'total_enrollments')::int <> 2
     or jsonb_array_length(v_stats->'activity_series'->'weekly') <> 7
     or jsonb_array_length(v_stats->'activity_series'->'monthly') <> 6
     or jsonb_array_length(v_stats->'top_learners') <> 2
     or (v_stats->'top_learners'->0->>'label') not like 'Learner #%'
     or (v_stats->'top_learners'->0->>'label') = 'Learner #100000'
     or (v_stats->'top_learners'->1->>'label') = 'Learner #100000'
     or (v_stats->'top_learners'->0->>'label') = (v_stats->'top_learners'->1->>'label') then
    raise exception 'staff dashboard stats did not match org-wide expectations: %', v_stats;
  end if;
end $$;

-- Member sees strictly self-only stats (2 completions, 1 enrollment, <= 1 learner, <= 1 seat)
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
do $$
declare
  v_stats jsonb;
begin
  v_stats := public.get_workspace_dashboard_stats(current_setting('test.org_a')::uuid);
  if (v_stats->>'completed_units_count')::int <> 2
     or (v_stats->>'total_enrollments')::int <> 1
     or (v_stats->>'seats_used')::int > 1
     or (v_stats->'activity_series'->'weekly'->6->>'completions')::int <> 2
     or (v_stats->'activity_series'->'weekly'->6->>'enrollments')::int <> 1
     or jsonb_array_length(v_stats->'top_learners') <> 1 then
    raise exception 'member dashboard stats leaked another users data: %', v_stats;
  end if;
end $$;

-- Empty org B dashboard stats return zeroed defaults cleanly
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000004', true);
do $$
declare
  v_b_stats jsonb;
begin
  v_b_stats := public.get_workspace_dashboard_stats(current_setting('test.org_b')::uuid);
  if (v_b_stats->>'total_courses')::int <> 1
     or (v_b_stats->>'published_courses')::int <> 0
     or (v_b_stats->>'completed_units_count')::int <> 0
     or jsonb_array_length(v_b_stats->'top_learners') <> 0 then
    raise exception 'empty org dashboard stats mismatch: %', v_b_stats;
  end if;
end $$;

-- Outsider org B cannot read org A stats
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000004', true);
do $$ begin
  begin
    perform public.get_workspace_dashboard_stats(current_setting('test.org_a')::uuid);
    raise exception 'outsider unexpectedly read org A dashboard stats';
  exception when sqlstate '42501' then null; end;
end $$;

rollback;
