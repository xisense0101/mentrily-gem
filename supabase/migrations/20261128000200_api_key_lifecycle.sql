-- API key lifecycle hardening: bounded credentials, usage visibility, and fast rotation.
alter table public.workspace_api_keys
  add column if not exists expires_at timestamptz,
  add column if not exists last_used_at timestamptz;

create index if not exists workspace_api_keys_expiry_idx
  on public.workspace_api_keys (organization_id, expires_at)
  where revoked_at is null;

comment on column public.workspace_api_keys.expires_at is 'Credential expiry; null is reserved for legacy rows and is treated as non-expiring.';
comment on column public.workspace_api_keys.last_used_at is 'Updated when the credential authenticates an API request.';
