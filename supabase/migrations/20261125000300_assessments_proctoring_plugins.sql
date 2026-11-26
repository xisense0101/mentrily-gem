-- Mentrily Gem: Tiered Proctoring, Plugins, External Connectors & Outbox

create table public.assessments (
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

create table public.proctoring_sessions (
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

create table public.proctoring_events (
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

create index proctoring_events_session_idx on public.proctoring_events (session_id, created_at desc);

create table public.workspace_plugins (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  plugin_id text not null check (plugin_id ~ '^[a-z0-9][a-z0-9._-]{1,80}$'),
  manifest jsonb not null,
  enabled boolean not null default true,
  installed_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (organization_id, plugin_id)
);

create table public.external_integrations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null check (provider in ('svix', 'linear', 'notion', 'discord', 'kombo_ats', 'lti_1_3', 'xapi_lrs', 'stripe_connect')),
  external_ref text,
  config jsonb not null default '{}'::jsonb,
  status text not null default 'connected' check (status in ('connected', 'paused', 'error')),
  created_at timestamptz not null default now(),
  unique (organization_id, provider)
);

create table public.outbox_events (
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

create policy assessments_read on public.assessments
  for select to authenticated
  using (private.is_organization_member(organization_id));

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

create policy plugins_manager_read on public.workspace_plugins
  for select to authenticated
  using (private.is_organization_manager(organization_id) or private.is_organization_author(organization_id));

create policy integrations_manager_read on public.external_integrations
  for select to authenticated
  using (private.is_organization_manager(organization_id));

create function public.record_proctoring_event(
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
