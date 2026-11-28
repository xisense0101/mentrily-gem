'use server';

import { resolve4, resolveCname } from 'node:dns/promises';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import { canAccessWorkspaceArea, findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';

export interface WorkspaceMemberRecord {
  userId: string;
  email: string;
  role: string;
  status: string;
}

export interface ExternalConnectorRecord {
  id: string;
  provider: string;
  externalRef: string | null;
  config: Record<string, unknown>;
  status: string;
  createdAt: string;
}

export interface AllocateSeatResult {
  error?: string;
  success?: string;
  member?: WorkspaceMemberRecord;
}

export interface ActionStatusResult {
  error?: string;
  success?: string;
}

export interface UpdateConnectorResult extends ActionStatusResult {
  connector?: ExternalConnectorRecord;
}

export interface UpdateSeatsResult extends ActionStatusResult {
  maxSeats?: number;
}

export type CustomHostnameStatus = 'unverified' | 'pending_dns' | 'verified' | 'error';

export interface CustomHostnameDnsLookup {
  checkedAt: string;
  cnameRecords: string[];
  aRecords: string[];
  matchedTarget: boolean;
  error?: string;
}

export interface CustomHostnameMeta {
  cnameTarget?: string;
  cloudflareMode?: 'live_cloudflare' | 'db_only';
  cloudflareCustomHostnameId?: string;
  cloudflareStatus?: string;
  cloudflareSslStatus?: string;
  dcvTxtName?: string;
  dcvTxtValue?: string;
  kvSynced?: boolean;
  kvKey?: string;
  dnsLookup?: CustomHostnameDnsLookup;
  lastCheckedAt?: string;
  lastError?: string;
}

export interface UpdateHostnameResult extends ActionStatusResult {
  customHostname?: string | null;
  customHostnameStatus?: CustomHostnameStatus;
  customHostnameMeta?: CustomHostnameMeta;
  cloudflareMode?: 'live_cloudflare' | 'db_only';
  cloudflareStatus?: string;
  dcvTxtName?: string;
  dcvTxtValue?: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOSTNAME_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

const ASSIGNABLE_ROLES = new Set([
  'partner_admin',
  'admin',
  'instructor',
  'proctor',
  'hr_interviewer',
  'member',
]);

const VALID_PROVIDERS = new Set([
  'svix',
  'linear',
  'notion',
  'discord',
  'kombo_ats',
  'lti_1_3',
  'xapi_lrs',
  'stripe_connect',
]);

const VALID_CONNECTOR_STATUSES = new Set(['connected', 'paused', 'error']);

function normalizeProvider(raw: string): string {
  if (raw === 'kombo') return 'kombo_ats';
  if (raw === 'lti') return 'lti_1_3';
  return raw;
}

async function requireLiveAdminWorkspace(workspaceSlug: string) {
  if (!getSupabaseConfig()) {
    return { error: 'This action requires configured Supabase.' } as const;
  }
  const directory = await getWorkspaceDirectory();
  const workspace = directory.mode === 'live' ? findAccessibleWorkspace(directory, workspaceSlug) : null;
  if (!workspace?.organizationId || !canAccessWorkspaceArea(workspace, 'admin')) {
    return { error: 'Only workspace owners or admins can perform this operation.' } as const;
  }
  return { workspace } as const;
}

function getServiceAdminClient() {
  const url = (process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL)?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function allocateSeatAction(input: {
  workspaceSlug: string;
  email: string;
  role: string;
}): Promise<AllocateSeatResult> {
  const cleanEmail = input.email.trim().toLowerCase();
  if (!cleanEmail.includes('@') || !ASSIGNABLE_ROLES.has(input.role)) {
    return { error: 'Provide a valid user email and assignable workspace role.' };
  }

  const authCheck = await requireLiveAdminWorkspace(input.workspaceSlug);
  if ('error' in authCheck) return { error: authCheck.error };
  const { workspace } = authCheck;

  const adminClient = getServiceAdminClient();
  if (!adminClient) {
    return { error: 'Server directory lookup key is unavailable.' };
  }

  try {
    const { data: usersData, error: listErr } = await adminClient.auth.admin.listUsers({ page: 1, perPage: 200 });
    if (listErr) {
      return { error: 'Unable to look up registered account directory.' };
    }

    let targetUser = usersData.users.find((u) => u.email?.toLowerCase() === cleanEmail);
    let wasInvited = false;

    if (!targetUser) {
      const siteUrl = (process.env.SITE_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? '').trim().replace(/\/+$/, '');
      const { data: inviteData, error: inviteErr } = await adminClient.auth.admin.inviteUserByEmail(cleanEmail, {
        ...(siteUrl ? { redirectTo: `${siteUrl}/auth/callback` } : {}),
        data: { invited_workspace: input.workspaceSlug },
      });
      if (inviteErr || !inviteData.user) {
        return { error: inviteErr?.message || `Unable to invite ${cleanEmail}.` };
      }
      targetUser = inviteData.user;
      wasInvited = true;
    }

    const supabase = await createSupabaseServerClient();
    const { error: rpcError } = await supabase.rpc('allocate_organization_seat', {
      p_organization_id: workspace.organizationId,
      p_target_user_id: targetUser.id,
      p_role: input.role,
    });

    if (rpcError) {
      return { error: rpcError.message || 'Seat limit reached or insufficient role permission.' };
    }

    revalidatePath(`/w/${input.workspaceSlug}/admin`);
    return {
      success: wasInvited
        ? `Invited ${cleanEmail} and assigned ${input.role}.`
        : `Assigned ${cleanEmail} as ${input.role}.`,
      member: {
        userId: targetUser.id,
        email: cleanEmail,
        role: input.role,
        status: wasInvited ? 'Invited · Seat Consumed' : 'Seat Consumed',
      },
    };
  } catch {
    return { error: 'Seat allocation failed. Please try again.' };
  }
}

export async function updateMemberRoleAction(input: {
  workspaceSlug: string;
  userId: string;
  role: string;
}): Promise<ActionStatusResult> {
  if (!UUID_PATTERN.test(input.userId) || !ASSIGNABLE_ROLES.has(input.role)) {
    return { error: 'Invalid member ID or assignable role.' };
  }

  const authCheck = await requireLiveAdminWorkspace(input.workspaceSlug);
  if ('error' in authCheck) return { error: authCheck.error };
  const { workspace } = authCheck;

  try {
    const supabase = await createSupabaseServerClient();
    const { error: rpcError } = await supabase.rpc('allocate_organization_seat', {
      p_organization_id: workspace.organizationId,
      p_target_user_id: input.userId,
      p_role: input.role,
    });
    if (rpcError) {
      return { error: rpcError.message || 'Unable to update member role.' };
    }
    revalidatePath(`/w/${input.workspaceSlug}/admin`);
    return { success: `Updated member role to ${input.role}.` };
  } catch {
    return { error: 'Role update failed. Please try again.' };
  }
}

export async function removeMemberAction(input: {
  workspaceSlug: string;
  userId: string;
}): Promise<ActionStatusResult> {
  if (!UUID_PATTERN.test(input.userId)) {
    return { error: 'Invalid member ID.' };
  }

  const authCheck = await requireLiveAdminWorkspace(input.workspaceSlug);
  if ('error' in authCheck) return { error: authCheck.error };
  const { workspace } = authCheck;

  const adminClient = getServiceAdminClient();
  if (!adminClient) {
    return { error: 'Server directory key is unavailable.' };
  }

  try {
    const { data: existing, error: fetchErr } = await adminClient
      .from('organization_memberships')
      .select('role')
      .eq('organization_id', workspace.organizationId)
      .eq('user_id', input.userId)
      .maybeSingle();

    if (fetchErr || !existing) {
      return { error: 'Workspace membership not found.' };
    }
    const targetRole = String(existing.role);
    if (targetRole === 'owner') {
      return { error: 'Cannot remove organization owner.' };
    }
    if ((targetRole === 'admin' || targetRole === 'partner_admin') && workspace.role !== 'owner') {
      return { error: 'Only workspace owners can remove admins or partner admins.' };
    }

    const { error: deleteErr } = await adminClient
      .from('organization_memberships')
      .delete()
      .eq('organization_id', workspace.organizationId)
      .eq('user_id', input.userId)
      .neq('role', 'owner');

    if (deleteErr) {
      return { error: deleteErr.message || 'Failed to release workspace seat.' };
    }

    revalidatePath(`/w/${input.workspaceSlug}/admin`);
    return { success: 'Member removed and seat released.' };
  } catch {
    return { error: 'Member removal failed. Please try again.' };
  }
}

export async function updateConnectorConfigAction(input: {
  workspaceSlug: string;
  provider: string;
  externalRef?: string | null;
  status?: string;
  config?: Record<string, unknown>;
}): Promise<UpdateConnectorResult> {
  const normalizedProvider = normalizeProvider(input.provider.trim());
  const nextStatus = input.status?.trim() || 'connected';
  if (!VALID_PROVIDERS.has(normalizedProvider) || !VALID_CONNECTOR_STATUSES.has(nextStatus)) {
    return { error: 'Invalid connector provider or status.' };
  }

  const authCheck = await requireLiveAdminWorkspace(input.workspaceSlug);
  if ('error' in authCheck) return { error: authCheck.error };
  const { workspace } = authCheck;

  try {
    const supabase = await createSupabaseServerClient();
    const { data: existingRow } = await supabase
      .from('external_integrations')
      .select('config')
      .eq('organization_id', workspace.organizationId)
      .eq('provider', normalizedProvider)
      .maybeSingle();

    const existingConfig =
      existingRow?.config && typeof existingRow.config === 'object'
        ? (existingRow.config as Record<string, unknown>)
        : {};
    const nextConfig: Record<string, unknown> = { ...existingConfig };
    if (input.config && typeof input.config === 'object') {
      for (const [key, value] of Object.entries(input.config)) {
        if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) {
          delete nextConfig[key];
        } else {
          nextConfig[key] = typeof value === 'string' ? value.trim() : value;
        }
      }
    }

    const { data, error } = await supabase
      .from('external_integrations')
      .upsert(
        {
          organization_id: workspace.organizationId,
          provider: normalizedProvider,
          external_ref: input.externalRef?.trim() || null,
          config: nextConfig,
          status: nextStatus,
        },
        { onConflict: 'organization_id,provider' },
      )
      .select('id, provider, external_ref, config, status, created_at')
      .single();

    if (error || !data) {
      return { error: error?.message || 'Failed to save connector configuration.' };
    }

    revalidatePath(`/w/${input.workspaceSlug}/admin`);
    return {
      success: `Saved ${normalizedProvider} connector (${nextStatus}).`,
      connector: {
        id: String(data.id),
        provider: String(data.provider),
        externalRef: data.external_ref ? String(data.external_ref) : null,
        config: (data.config && typeof data.config === 'object' ? data.config : {}) as Record<string, unknown>,
        status: String(data.status),
        createdAt: String(data.created_at),
      },
    };
  } catch {
    return { error: 'Connector update failed. Please try again.' };
  }
}

interface CloudflareCustomHostnameRecord {
  id?: string;
  status?: string;
  ownership_verification?: { name?: string; value?: string };
  ssl?: {
    status?: string;
    validation_records?: Array<{ txt_name?: string; txt_value?: string }>;
  };
}

function getSaasCnameTarget(): string {
  const raw =
    process.env.CLOUDFLARE_SAAS_CNAME_TARGET ??
    process.env.NEXT_PUBLIC_SAAS_CNAME_TARGET ??
    'customers.mentrily.com';
  return raw.trim().toLowerCase().replace(/\.+$/, '') || 'customers.mentrily.com';
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('DNS lookup timed out')), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function inspectHostnameDns(hostname: string, cnameTarget: string): Promise<CustomHostnameDnsLookup> {
  const checkedAt = new Date().toISOString();
  const normalizedTarget = cnameTarget.trim().toLowerCase().replace(/\.+$/, '');

  const [cnameRes, aRes, targetARes] = await Promise.allSettled([
    withTimeout(resolveCname(hostname), 4000),
    withTimeout(resolve4(hostname), 4000),
    withTimeout(resolve4(normalizedTarget), 4000),
  ]);

  const cnameRecords =
    cnameRes.status === 'fulfilled'
      ? cnameRes.value.map((rec) => rec.trim().toLowerCase().replace(/\.+$/, '')).filter(Boolean)
      : [];
  const aRecords =
    aRes.status === 'fulfilled'
      ? aRes.value.map((ip) => ip.trim()).filter(Boolean)
      : [];
  const targetARecords =
    targetARes.status === 'fulfilled'
      ? targetARes.value.map((ip) => ip.trim()).filter(Boolean)
      : [];

  const cnameMatched = cnameRecords.some(
    (rec) => rec === normalizedTarget || rec.endsWith(`.${normalizedTarget}`),
  );
  const ipMatched =
    cnameRecords.length === 0 &&
    aRecords.length > 0 &&
    targetARecords.length > 0 &&
    aRecords.some((ip) => targetARecords.includes(ip));
  const matchedTarget = cnameMatched || ipMatched;

  let error: string | undefined;
  if (cnameRecords.length === 0 && aRecords.length === 0) {
    const firstErr = cnameRes.status === 'rejected' ? cnameRes.reason : aRes.status === 'rejected' ? aRes.reason : null;
    if (firstErr instanceof Error) {
      error = firstErr.message;
    }
  }

  return {
    checkedAt,
    cnameRecords,
    aRecords,
    matchedTarget,
    ...(error ? { error } : {}),
  };
}

function getCloudflareKvConfig() {
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim();
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const namespaceId = process.env.CLOUDFLARE_KV_NAMESPACE_ID?.trim();
  if (!token || !accountId || !namespaceId) return null;
  return { token, accountId, namespaceId };
}

async function syncCloudflareKvHost(
  hostname: string,
  payload: { slug: string; organizationId: string },
): Promise<boolean> {
  const cfg = getCloudflareKvConfig();
  if (!cfg) return false;
  try {
    const kvKey = `host:${hostname}`;
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfg.accountId)}/storage/kv/namespaces/${encodeURIComponent(cfg.namespaceId)}/values/${encodeURIComponent(kvKey)}`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      },
    );
    return res.ok;
  } catch {
    return false;
  }
}

async function deleteCloudflareKvHost(hostname: string): Promise<boolean> {
  const cfg = getCloudflareKvConfig();
  if (!cfg || !hostname) return false;
  try {
    const kvKey = `host:${hostname}`;
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfg.accountId)}/storage/kv/namespaces/${encodeURIComponent(cfg.namespaceId)}/values/${encodeURIComponent(kvKey)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${cfg.token}` },
        signal: AbortSignal.timeout(8000),
      },
    );
    return res.ok;
  } catch {
    return false;
  }
}

async function deleteCloudflareCustomHostname(hostname: string, knownId?: string): Promise<boolean> {
  const cfToken = process.env.CLOUDFLARE_API_TOKEN?.trim();
  const cfZoneId = process.env.CLOUDFLARE_ZONE_ID?.trim();
  if (!cfToken || !cfZoneId || !hostname) return false;

  const cfHeaders = { Authorization: `Bearer ${cfToken}` };
  try {
    let targetId = knownId;
    if (!targetId) {
      const listRes = await fetch(
        `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(cfZoneId)}/custom_hostnames?hostname=${encodeURIComponent(hostname)}`,
        { method: 'GET', headers: cfHeaders, signal: AbortSignal.timeout(8000) },
      );
      if (listRes.ok) {
        const json = (await listRes.json()) as { result?: CloudflareCustomHostnameRecord[] };
        targetId = json.result?.[0]?.id;
      }
    }
    if (!targetId) return false;

    const delRes = await fetch(
      `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(cfZoneId)}/custom_hostnames/${encodeURIComponent(targetId)}`,
      { method: 'DELETE', headers: cfHeaders, signal: AbortSignal.timeout(8000) },
    );
    return delRes.ok;
  } catch {
    return false;
  }
}

async function fetchOrRegisterCloudflareHostname(
  hostname: string,
  createIfMissing: boolean,
): Promise<{
  configured: boolean;
  record?: CloudflareCustomHostnameRecord | null;
  error?: string;
}> {
  const cfToken = process.env.CLOUDFLARE_API_TOKEN?.trim();
  const cfZoneId = process.env.CLOUDFLARE_ZONE_ID?.trim();
  if (!cfToken || !cfZoneId) {
    return { configured: false };
  }

  const cfHeaders = {
    Authorization: `Bearer ${cfToken}`,
    'Content-Type': 'application/json',
  };

  try {
    let createStatus: number | null = null;
    let createErrText = '';
    if (createIfMissing) {
      const createRes = await fetch(
        `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(cfZoneId)}/custom_hostnames`,
        {
          method: 'POST',
          headers: cfHeaders,
          body: JSON.stringify({
            hostname,
            ssl: {
              method: 'txt',
              type: 'dv',
              settings: { min_tls_version: '1.2' },
            },
          }),
          signal: AbortSignal.timeout(8000),
        },
      );
      if (createRes.ok) {
        const json = (await createRes.json()) as { result?: CloudflareCustomHostnameRecord };
        return { configured: true, record: json.result ?? null };
      }
      createStatus = createRes.status;
      createErrText = await createRes.text();
    }

    const listRes = await fetch(
      `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(cfZoneId)}/custom_hostnames?hostname=${encodeURIComponent(hostname)}`,
      {
        method: 'GET',
        headers: cfHeaders,
        signal: AbortSignal.timeout(8000),
      },
    );
    if (listRes.ok) {
      const listJson = (await listRes.json()) as { result?: CloudflareCustomHostnameRecord[] };
      return { configured: true, record: listJson.result?.[0] ?? null };
    }

    return {
      configured: true,
      error: `Cloudflare Custom Hostnames API returned HTTP ${createStatus ?? listRes.status}: ${(createErrText || (await listRes.text())).slice(0, 140)}`,
    };
  } catch (err) {
    return {
      configured: true,
      error: err instanceof Error ? err.message : 'Cloudflare Custom Hostnames request failed.',
    };
  }
}

async function readOrganizationHostnameState(organizationId: string): Promise<{
  customHostname: string | null;
  meta: CustomHostnameMeta;
}> {
  const reader = getServiceAdminClient() ?? (await createSupabaseServerClient());
  const { data } = await reader
    .from('organizations')
    .select('custom_hostname, custom_hostname_meta')
    .eq('id', organizationId)
    .maybeSingle();

  const row = data as { custom_hostname?: unknown; custom_hostname_meta?: unknown } | null;
  return {
    customHostname: typeof row?.custom_hostname === 'string' && row.custom_hostname ? row.custom_hostname : null,
    meta:
      row?.custom_hostname_meta && typeof row.custom_hostname_meta === 'object' && !Array.isArray(row.custom_hostname_meta)
        ? (row.custom_hostname_meta as CustomHostnameMeta)
        : {},
  };
}

async function persistOrganizationHostnameState(
  organizationId: string,
  status: CustomHostnameStatus,
  meta: CustomHostnameMeta,
): Promise<void> {
  const adminClient = getServiceAdminClient();
  if (!adminClient) return;
  await adminClient
    .from('organizations')
    .update({
      custom_hostname_status: status,
      custom_hostname_meta: meta,
    })
    .eq('id', organizationId);
}

async function evaluateAndPersistHostname(
  workspace: { organizationId: string; slug: string },
  hostname: string,
  createCfIfMissing: boolean,
): Promise<UpdateHostnameResult> {
  const cnameTarget = getSaasCnameTarget();
  const [dnsLookup, cfRes, kvSynced] = await Promise.all([
    inspectHostnameDns(hostname, cnameTarget),
    fetchOrRegisterCloudflareHostname(hostname, createCfIfMissing),
    syncCloudflareKvHost(hostname, { slug: workspace.slug, organizationId: workspace.organizationId }),
  ]);

  const cfRecord = cfRes.record;
  const dcvTxtName =
    cfRecord?.ownership_verification?.name ?? cfRecord?.ssl?.validation_records?.[0]?.txt_name;
  const dcvTxtValue =
    cfRecord?.ownership_verification?.value ?? cfRecord?.ssl?.validation_records?.[0]?.txt_value;

  let nextStatus: CustomHostnameStatus;
  if (cfRes.error) {
    nextStatus = 'error';
  } else if (cfRes.configured && cfRecord) {
    nextStatus = cfRecord.status === 'active' ? 'verified' : 'pending_dns';
  } else {
    nextStatus = dnsLookup.matchedTarget ? 'verified' : 'pending_dns';
  }

  const meta: CustomHostnameMeta = {
    cnameTarget,
    cloudflareMode: cfRes.configured ? 'live_cloudflare' : 'db_only',
    ...(cfRecord?.id ? { cloudflareCustomHostnameId: cfRecord.id } : {}),
    ...(cfRecord?.status ? { cloudflareStatus: cfRecord.status } : {}),
    ...(cfRecord?.ssl?.status ? { cloudflareSslStatus: cfRecord.ssl.status } : {}),
    ...(dcvTxtName ? { dcvTxtName } : {}),
    ...(dcvTxtValue ? { dcvTxtValue } : {}),
    kvSynced,
    ...(kvSynced ? { kvKey: `host:${hostname}` } : {}),
    dnsLookup,
    lastCheckedAt: dnsLookup.checkedAt,
    ...(cfRes.error ? { lastError: cfRes.error } : {}),
  };

  await persistOrganizationHostnameState(workspace.organizationId, nextStatus, meta);

  if (cfRes.error) {
    return {
      error: `Saved hostname ${hostname}, but Cloudflare API returned: ${cfRes.error}`,
      customHostname: hostname,
      customHostnameStatus: nextStatus,
      customHostnameMeta: meta,
      cloudflareMode: 'live_cloudflare',
    };
  }

  const successMessage =
    nextStatus === 'verified'
      ? `Verified ${hostname} (${cfRes.configured ? `Cloudflare ${cfRecord?.status ?? 'active'}` : `DNS CNAME/A resolves to ${cnameTarget}`}${kvSynced ? ' · KV synced' : ''}).`
      : `Saved ${hostname} (${nextStatus}). Point CNAME ${hostname} → ${cnameTarget}${dcvTxtName ? ' and add the Cloudflare TXT DCV record' : ''}.`;

  return {
    success: successMessage,
    customHostname: hostname,
    customHostnameStatus: nextStatus,
    customHostnameMeta: meta,
    cloudflareMode: cfRes.configured ? 'live_cloudflare' : 'db_only',
    ...(cfRecord?.status ? { cloudflareStatus: cfRecord.status } : {}),
    ...(dcvTxtName ? { dcvTxtName } : {}),
    ...(dcvTxtValue ? { dcvTxtValue } : {}),
  };
}

async function clearHostnameInternal(
  organizationId: string,
  workspaceSlug: string,
): Promise<UpdateHostnameResult> {
  const existing = await readOrganizationHostnameState(organizationId);
  if (existing.customHostname) {
    await Promise.all([
      deleteCloudflareKvHost(existing.customHostname),
      deleteCloudflareCustomHostname(existing.customHostname, existing.meta.cloudflareCustomHostnameId),
    ]);
  }

  const supabase = await createSupabaseServerClient();
  const { error: rpcError } = await supabase.rpc('update_organization_settings', {
    p_organization_id: organizationId,
    p_custom_hostname: '',
  });
  if (rpcError) {
    return { error: rpcError.message || 'Unable to clear organization custom hostname.' };
  }

  await persistOrganizationHostnameState(organizationId, 'unverified', {});
  revalidatePath(`/w/${workspaceSlug}/admin`);

  return {
    success: existing.customHostname
      ? `Cleared custom hostname ${existing.customHostname} and stale edge records.`
      : 'Cleared custom hostname.',
    customHostname: null,
    customHostnameStatus: 'unverified',
    customHostnameMeta: {},
    cloudflareMode: 'db_only',
  };
}

export async function updateCustomHostnameAction(input: {
  workspaceSlug: string;
  customHostname: string;
}): Promise<UpdateHostnameResult> {
  const cleanHost = input.customHostname.trim().toLowerCase();
  if (cleanHost && !HOSTNAME_PATTERN.test(cleanHost)) {
    return { error: 'Enter a valid FQDN hostname (e.g. learn.university.edu) or leave blank to clear.' };
  }

  const authCheck = await requireLiveAdminWorkspace(input.workspaceSlug);
  if ('error' in authCheck) return { error: authCheck.error };
  const { workspace } = authCheck;
  const organizationId = workspace.organizationId!;

  try {
    if (!cleanHost) {
      return await clearHostnameInternal(organizationId, input.workspaceSlug);
    }

    const previous = await readOrganizationHostnameState(organizationId);
    if (previous.customHostname && previous.customHostname !== cleanHost) {
      await Promise.all([
        deleteCloudflareKvHost(previous.customHostname),
        deleteCloudflareCustomHostname(previous.customHostname, previous.meta.cloudflareCustomHostnameId),
      ]);
    }

    const supabase = await createSupabaseServerClient();
    const { data: rpcData, error: rpcError } = await supabase.rpc('update_organization_settings', {
      p_organization_id: organizationId,
      p_custom_hostname: cleanHost,
    });

    if (rpcError) {
      return { error: rpcError.message || 'Unable to update organization custom hostname.' };
    }

    const updatedRow = Array.isArray(rpcData)
      ? (rpcData[0] as { custom_hostname?: string | null } | undefined)
      : undefined;
    const savedHost = updatedRow?.custom_hostname ?? cleanHost;

    const result = await evaluateAndPersistHostname(
      { organizationId, slug: workspace.slug },
      savedHost,
      true,
    );
    revalidatePath(`/w/${input.workspaceSlug}/admin`);
    return result;
  } catch {
    return { error: 'Custom hostname update failed. Please try again.' };
  }
}

export async function refreshCustomHostnameStatusAction(
  organizationId: string,
  workspaceSlug: string,
): Promise<UpdateHostnameResult> {
  if (!UUID_PATTERN.test(organizationId)) {
    return { error: 'Invalid organization ID.' };
  }

  const authCheck = await requireLiveAdminWorkspace(workspaceSlug);
  if ('error' in authCheck) return { error: authCheck.error };
  const { workspace } = authCheck;
  if (workspace.organizationId !== organizationId) {
    return { error: 'Organization mismatch for this workspace.' };
  }

  try {
    const existing = await readOrganizationHostnameState(organizationId);
    const activeHost = existing.customHostname ?? workspace.customHostname ?? null;
    if (!activeHost) {
      return { error: 'No custom hostname is currently configured for this workspace.' };
    }

    const result = await evaluateAndPersistHostname(
      { organizationId, slug: workspace.slug },
      activeHost,
      false,
    );
    revalidatePath(`/w/${workspaceSlug}/admin`);
    return result;
  } catch {
    return { error: 'Failed to refresh custom hostname status.' };
  }
}

export async function clearCustomHostnameAction(
  organizationId: string,
  workspaceSlug: string,
): Promise<UpdateHostnameResult> {
  if (!UUID_PATTERN.test(organizationId)) {
    return { error: 'Invalid organization ID.' };
  }

  const authCheck = await requireLiveAdminWorkspace(workspaceSlug);
  if ('error' in authCheck) return { error: authCheck.error };
  const { workspace } = authCheck;
  if (workspace.organizationId !== organizationId) {
    return { error: 'Organization mismatch for this workspace.' };
  }

  try {
    return await clearHostnameInternal(organizationId, workspaceSlug);
  } catch {
    return { error: 'Failed to clear custom hostname.' };
  }
}

export async function updateWorkspaceSeatsAction(
  organizationId: string,
  maxSeats: number,
  workspaceSlug?: string,
): Promise<UpdateSeatsResult> {
  if (!UUID_PATTERN.test(organizationId)) {
    return { error: 'Invalid organization ID.' };
  }
  if (!Number.isInteger(maxSeats) || maxSeats < 1 || maxSeats > 100000) {
    return { error: 'Seat cap must be a whole number between 1 and 100,000.' };
  }
  if (!getSupabaseConfig()) {
    return { error: 'This action requires configured Supabase.' };
  }

  const directory = await getWorkspaceDirectory();
  const workspace =
    directory.mode === 'live'
      ? directory.workspaces.find((item) => item.organizationId === organizationId) ?? null
      : null;

  if (!workspace?.organizationId || !canAccessWorkspaceArea(workspace, 'admin')) {
    return { error: 'Only workspace owners or admins can update seat allocation limits.' };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data: rpcData, error: rpcError } = await supabase.rpc('update_organization_settings', {
      p_organization_id: organizationId,
      p_max_seats: maxSeats,
    });

    if (rpcError) {
      return { error: rpcError.message || 'Unable to update workspace seat cap.' };
    }

    const updatedRow = Array.isArray(rpcData)
      ? (rpcData[0] as { max_seats?: number | null } | undefined)
      : undefined;
    const savedMaxSeats =
      typeof updatedRow?.max_seats === 'number' ? updatedRow.max_seats : maxSeats;

    revalidatePath(`/w/${workspaceSlug || workspace.slug}/admin`);
    return {
      success: `Updated workspace seat cap to ${savedMaxSeats}.`,
      maxSeats: savedMaxSeats,
    };
  } catch {
    return { error: 'Seat cap update failed. Please try again.' };
  }
}

export async function setAuditedViewAsAction(input: {
  organizationId: string;
  workspaceSlug: string;
  viewAsRole: string | null;
}) {
  const cookieStore = await cookies();
  const nextRole = input.viewAsRole?.trim() || null;
  if (nextRole) {
    cookieStore.set('mentrily_view_as', nextRole, {
      httpOnly: false,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 2,
    });
  } else {
    cookieStore.delete('mentrily_view_as');
  }

  if (getSupabaseConfig() && UUID_PATTERN.test(input.organizationId)) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data: userData } = await supabase.auth.getUser();
      if (userData.user?.id) {
        await supabase.from('audit_records').insert({
          organization_id: input.organizationId,
          actor_id: userData.user.id,
          action: nextRole ? 'admin.view_as.start' : 'admin.view_as.stop',
          entity_type: 'workspace_impersonation',
          metadata: {
            workspaceSlug: input.workspaceSlug,
            viewAsRole: nextRole,
          },
        });
      }
    } catch {
      // Non-fatal in preview/unauthenticated mode
    }
  }

  revalidatePath(`/w/${input.workspaceSlug}`);
  return {
    viewAsRole: nextRole,
    message: nextRole
      ? `Viewing workspace as ${nextRole} (logged to audit_records; PostHog telemetry paused).`
      : 'Exited View-As mode and resumed standard role.',
  };
}
