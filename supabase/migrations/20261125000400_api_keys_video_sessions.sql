-- Mentrily Gem: Scoped Vertical SaaS API Keys & Live Video / HR / Webinar Sessions

create table public.workspace_api_keys (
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

create index workspace_api_keys_org_idx
  on public.workspace_api_keys (organization_id, revoked_at, created_at desc);

create table public.live_video_sessions (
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

create index live_video_sessions_org_idx
  on public.live_video_sessions (organization_id, mode, created_at desc);

alter table public.workspace_api_keys enable row level security;
alter table public.live_video_sessions enable row level security;

revoke all on public.workspace_api_keys, public.live_video_sessions from public, anon, authenticated;
grant select, insert, update (revoked_at) on public.workspace_api_keys to authenticated;
grant select, insert on public.live_video_sessions to authenticated;

create policy api_keys_read_manager on public.workspace_api_keys
  for select to authenticated
  using (private.is_organization_manager(organization_id));

create policy api_keys_insert_manager on public.workspace_api_keys
  for insert to authenticated
  with check (private.is_organization_manager(organization_id) and created_by = (select auth.uid()));

create policy api_keys_revoke_manager on public.workspace_api_keys
  for update to authenticated
  using (private.is_organization_manager(organization_id))
  with check (private.is_organization_manager(organization_id));

create policy live_video_read_member on public.live_video_sessions
  for select to authenticated
  using (private.is_organization_member(organization_id));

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
