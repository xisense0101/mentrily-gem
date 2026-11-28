-- Vertical slices completion: labs sessions, marketplace orders/transfers, syllabus preview,
-- proctoring submission, outbox/integrations/plugins manager RLS, and live video metadata.

create table if not exists public.lab_sessions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  unit_id uuid references public.course_units(id) on delete set null,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('e2b', 'modal', 'kata', 'jupyterlite', 'webcontainer')),
  preset_id text not null,
  sandbox_id text not null,
  status text not null default 'ready' check (status in ('ready', 'preview_simulated', 'terminated', 'error')),
  launch_path text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists lab_sessions_org_user_idx
  on public.lab_sessions (organization_id, user_id, created_at desc);

alter table public.lab_sessions enable row level security;
revoke all on public.lab_sessions from public, anon, authenticated;
grant select, insert, update on public.lab_sessions to authenticated;

create policy lab_sessions_read_own_or_staff on public.lab_sessions
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or private.is_organization_author(organization_id)
    or private.is_organization_manager(organization_id)
  );

create policy lab_sessions_insert_member on public.lab_sessions
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and private.is_organization_member(organization_id)
  );

create policy lab_sessions_update_own_or_staff on public.lab_sessions
  for update to authenticated
  using (
    user_id = (select auth.uid())
    or private.is_organization_manager(organization_id)
  )
  with check (
    user_id = (select auth.uid())
    or private.is_organization_manager(organization_id)
  );

create table if not exists public.marketplace_orders (
  id uuid primary key default gen_random_uuid(),
  buyer_user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'refunded')),
  currency text not null default 'usd',
  total_cents integer not null check (total_cents >= 0),
  platform_fee_cents integer not null default 0 check (platform_fee_cents >= 0),
  stripe_session_id text unique,
  stripe_payment_intent_id text,
  transfer_group text not null,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create table if not exists public.marketplace_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.marketplace_orders(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  seller_organization_id uuid not null references public.organizations(id) on delete cascade,
  unit_amount_cents integer not null check (unit_amount_cents >= 0),
  platform_fee_cents integer not null default 0 check (platform_fee_cents >= 0),
  vendor_net_cents integer not null default 0 check (vendor_net_cents >= 0)
);

create table if not exists public.vendor_payout_transfers (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.marketplace_orders(id) on delete cascade,
  seller_organization_id uuid not null references public.organizations(id) on delete cascade,
  stripe_account_id text,
  amount_cents integer not null check (amount_cents >= 0),
  stripe_transfer_id text,
  status text not null default 'pending' check (status in ('pending', 'transferred', 'simulated', 'failed')),
  created_at timestamptz not null default now()
);

alter table public.marketplace_orders enable row level security;
alter table public.marketplace_order_items enable row level security;
alter table public.vendor_payout_transfers enable row level security;

revoke all on public.marketplace_orders, public.marketplace_order_items, public.vendor_payout_transfers from public, anon, authenticated;
grant select on public.marketplace_orders, public.marketplace_order_items to authenticated;

create policy marketplace_orders_read_own on public.marketplace_orders
  for select to authenticated
  using (buyer_user_id = (select auth.uid()));

create policy marketplace_order_items_read on public.marketplace_order_items
  for select to authenticated
  using (
    exists (
      select 1 from public.marketplace_orders o
      where o.id = marketplace_order_items.order_id
        and o.buyer_user_id = (select auth.uid())
    )
    or private.is_organization_manager(seller_organization_id)
  );

create or replace function public.get_course_syllabus_preview(p_course_id uuid)
returns table (
  module_id uuid,
  module_title text,
  module_position integer,
  unit_id uuid,
  unit_title text,
  unit_kind text,
  unit_position integer,
  estimated_minutes integer
)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_course public.courses%rowtype;
begin
  select * into v_course from public.courses where id = p_course_id;
  if not found then
    return;
  end if;

  if not (
    (v_course.status = 'published' and v_course.visibility in ('marketplace', 'unlisted'))
    or (auth.uid() is not null and private.is_organization_member(v_course.organization_id))
  ) then
    return;
  end if;

  return query
  select
    m.id as module_id,
    m.title as module_title,
    m.position as module_position,
    u.id as unit_id,
    u.title as unit_title,
    u.kind as unit_kind,
    u.position as unit_position,
    u.estimated_minutes
  from public.course_modules m
  join public.course_units u on u.module_id = m.id
  where m.course_id = p_course_id
  order by m.position asc, u.position asc;
end;
$$;

create or replace function public.submit_proctoring_session(
  p_session_id uuid,
  p_status text default 'submitted'
)
returns table (session_id uuid, status text, warning_count integer)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_session public.proctoring_sessions%rowtype;
begin
  if v_caller is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_status not in ('submitted', 'terminated') then
    raise exception 'invalid session status' using errcode = '22023';
  end if;

  select * into v_session
  from public.proctoring_sessions
  where id = p_session_id
  for update;

  if not found or (v_session.user_id <> v_caller and not private.is_organization_manager(v_session.organization_id)) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  update public.proctoring_sessions
  set status = p_status,
      ended_at = coalesce(ended_at, now())
  where id = p_session_id
  returning id, proctoring_sessions.status, proctoring_sessions.warning_count
  into session_id, status, warning_count;

  insert into public.outbox_events (organization_id, event_type, payload)
  values (
    v_session.organization_id,
    'proctoring.session_' || p_status,
    jsonb_build_object('sessionId', p_session_id, 'userId', v_session.user_id, 'warningCount', warning_count)
  );

  return next;
end;
$$;

create or replace function public.update_organization_settings(
  p_organization_id uuid,
  p_custom_hostname text default null,
  p_max_seats integer default null
)
returns table (id uuid, custom_hostname text, max_seats integer)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_clean_host text := nullif(lower(btrim(coalesce(p_custom_hostname, ''))), '');
begin
  if auth.uid() is null or not private.is_organization_manager(p_organization_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_max_seats is not null and (p_max_seats < 1 or p_max_seats > 100000) then
    raise exception 'invalid max_seats' using errcode = '22023';
  end if;

  return query
  update public.organizations o
  set
    custom_hostname = case when p_custom_hostname is not null then v_clean_host else o.custom_hostname end,
    max_seats = coalesce(p_max_seats, o.max_seats)
  where o.id = p_organization_id
  returning o.id, o.custom_hostname, o.max_seats;
end;
$$;

revoke all on function public.get_course_syllabus_preview(uuid),
  public.submit_proctoring_session(uuid, text),
  public.update_organization_settings(uuid, text, integer) from public, anon, authenticated;

grant execute on function public.get_course_syllabus_preview(uuid) to anon, authenticated;
grant execute on function public.submit_proctoring_session(uuid, text),
  public.update_organization_settings(uuid, text, integer) to authenticated;

grant select on public.outbox_events to authenticated;
create policy outbox_events_read_manager on public.outbox_events
  for select to authenticated
  using (private.is_organization_manager(organization_id));

grant insert, update, delete on public.external_integrations to authenticated;
create policy external_integrations_manage on public.external_integrations
  for all to authenticated
  using (private.is_organization_manager(organization_id))
  with check (private.is_organization_manager(organization_id));

grant delete on public.workspace_plugins to authenticated;
create policy workspace_plugins_delete_manager on public.workspace_plugins
  for delete to authenticated
  using (private.is_organization_manager(organization_id));

alter table public.live_video_sessions add column if not exists course_id uuid references public.courses(id) on delete set null;
alter table public.live_video_sessions add column if not exists provider_room_id text;
alter table public.live_video_sessions add column if not exists playback_url text;
alter table public.live_video_sessions add column if not exists status text not null default 'ready' check (status in ('ready', 'live', 'ended'));
