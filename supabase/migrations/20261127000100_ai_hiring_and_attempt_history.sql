-- AI Hiring & Voice Interview sessions + structured turns, and unit attempt history support.

create table if not exists public.ai_hiring_sessions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  candidate_name text not null check (char_length(btrim(candidate_name)) between 1 and 120),
  candidate_email text,
  role_title text not null check (char_length(btrim(role_title)) between 2 and 160),
  room_id text not null check (room_id ~ '^[a-z0-9][a-z0-9-]{2,64}$'),
  voice_provider text not null default 'livekit_browser_voice' check (voice_provider in ('livekit_browser_voice', 'livekit_agents_worker')),
  status text not null default 'active' check (status in ('active', 'completed', 'cancelled')),
  rubric_scores jsonb not null default '{}'::jsonb,
  overall_score integer check (overall_score is null or (overall_score between 0 and 100)),
  recommendation text check (recommendation is null or recommendation in ('strong_hire', 'hire', 'hold', 'no_hire')),
  summary text,
  kombo_order_id text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists ai_hiring_sessions_org_idx
  on public.ai_hiring_sessions (organization_id, created_at desc);

create table if not exists public.ai_hiring_turns (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.ai_hiring_sessions(id) on delete cascade,
  turn_index integer not null check (turn_index >= 0),
  speaker text not null check (speaker in ('interviewer', 'candidate')),
  transcript text not null check (char_length(btrim(transcript)) between 1 and 10000),
  score_delta integer check (score_delta is null or (score_delta between 0 and 100)),
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists ai_hiring_turns_session_idx
  on public.ai_hiring_turns (session_id, turn_index asc);

alter table public.ai_hiring_sessions enable row level security;
alter table public.ai_hiring_turns enable row level security;

revoke all on public.ai_hiring_sessions, public.ai_hiring_turns from public, anon, authenticated;
grant select, insert, update on public.ai_hiring_sessions to authenticated;
grant select, insert on public.ai_hiring_turns to authenticated;

create policy ai_hiring_sessions_read_staff on public.ai_hiring_sessions
  for select to authenticated
  using (
    created_by = (select auth.uid())
    or private.is_organization_author(organization_id)
    or private.is_organization_manager(organization_id)
    or exists (
      select 1 from public.organization_memberships m
      where m.organization_id = ai_hiring_sessions.organization_id
        and m.user_id = (select auth.uid())
        and m.role = 'hr_interviewer'
    )
  );

create policy ai_hiring_sessions_write_staff on public.ai_hiring_sessions
  for all to authenticated
  using (
    private.is_organization_author(organization_id)
    or private.is_organization_manager(organization_id)
    or exists (
      select 1 from public.organization_memberships m
      where m.organization_id = ai_hiring_sessions.organization_id
        and m.user_id = (select auth.uid())
        and m.role = 'hr_interviewer'
    )
  )
  with check (
    private.is_organization_author(organization_id)
    or private.is_organization_manager(organization_id)
    or exists (
      select 1 from public.organization_memberships m
      where m.organization_id = ai_hiring_sessions.organization_id
        and m.user_id = (select auth.uid())
        and m.role = 'hr_interviewer'
    )
  );

create policy ai_hiring_turns_read_staff on public.ai_hiring_turns
  for select to authenticated
  using (
    exists (
      select 1 from public.ai_hiring_sessions s
      where s.id = ai_hiring_turns.session_id
        and (
          s.created_by = (select auth.uid())
          or private.is_organization_author(s.organization_id)
          or private.is_organization_manager(s.organization_id)
        )
    )
  );

create policy ai_hiring_turns_insert_staff on public.ai_hiring_turns
  for insert to authenticated
  with check (
    exists (
      select 1 from public.ai_hiring_sessions s
      where s.id = ai_hiring_turns.session_id
        and (
          s.created_by = (select auth.uid())
          or private.is_organization_author(s.organization_id)
          or private.is_organization_manager(s.organization_id)
        )
    )
  );
