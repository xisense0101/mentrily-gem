import { notFound } from 'next/navigation';
import { createClient } from '@supabase/supabase-js';
import { SlidersHorizontalIcon } from '@phosphor-icons/react/dist/ssr/SlidersHorizontal';
import { AppShell } from '@/components/shell/AppShell';
import type { CustomHostnameMeta, CustomHostnameStatus } from '@/app/w/[slug]/admin/actions';
import {
  AdminEcosystemConsole,
  type ExternalIntegrationSummary,
  type IssuedApiKeySummary,
  type OutboxEventSummary,
  type RegisteredPluginSummary,
  type WorkspaceMemberSummary,
} from '@/components/admin/AdminEcosystemConsole';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import { AppIcon } from '@/components/icons/AppIcon';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import { canAccessWorkspaceArea, findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';

export const dynamic = 'force-dynamic';

export default async function WorkspaceAdminPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const directory = await getWorkspaceDirectory();
  const workspace = findAccessibleWorkspace(directory, slug);
  if (!workspace || !canAccessWorkspaceArea(workspace, 'admin')) notFound();

  const isLiveWorkspace = directory.mode === 'live' && Boolean(workspace.organizationId);
  let initialMembers: WorkspaceMemberSummary[] = [];
  let initialKeys: IssuedApiKeySummary[] = [];
  let initialPlugins: RegisteredPluginSummary[] = [];
  let initialOutbox: OutboxEventSummary[] = [];
  let initialConnectors: ExternalIntegrationSummary[] = [];
  let initialCustomHostname = workspace.customHostname ?? '';
  let initialCustomHostnameStatus: CustomHostnameStatus = 'unverified';
  let initialCustomHostnameMeta: CustomHostnameMeta = {};

  const envConnectorStatus: Record<string, boolean> = {
    svix: Boolean(process.env.SVIX_AUTH_TOKEN?.trim()),
    linear: Boolean(
      process.env.LINEAR_API_KEY?.trim() ||
        process.env.LINEAR_ACCESS_TOKEN?.trim() ||
        process.env.LINEAR_WEBHOOK_SECRET?.trim() ||
        process.env.LINEAR_CLIENT_ID?.trim(),
    ),
    notion: Boolean(process.env.NOTION_API_KEY?.trim()),
    discord: Boolean(process.env.DISCORD_WEBHOOK_URL?.trim() || process.env.DISCORD_BOT_TOKEN?.trim()),
    kombo: Boolean(process.env.KOMBO_API_KEY?.trim() || process.env.KOMBO_WEBHOOK_SECRET?.trim()),
    lti: true,
  };

  if (isLiveWorkspace && workspace.organizationId && getSupabaseConfig()) {
    try {
      const supabase = await createSupabaseServerClient();
      const [membersRes, keysRes, pluginsRes, outboxRes, connectorsRes, orgRes] = await Promise.all([
        supabase
          .from('organization_memberships')
          .select('user_id, role, seat_consumed, created_at')
          .eq('organization_id', workspace.organizationId)
          .order('created_at', { ascending: true })
          .limit(50),
        supabase
          .from('workspace_api_keys')
          .select('id, name, key_prefix, scopes, created_at')
          .eq('organization_id', workspace.organizationId)
          .is('revoked_at', null)
          .order('created_at', { ascending: false })
          .limit(20),
        supabase
          .from('workspace_plugins')
          .select('manifest')
          .eq('organization_id', workspace.organizationId)
          .eq('enabled', true)
          .limit(20),
        supabase
          .from('outbox_events')
          .select('id, event_type, processed_at, created_at')
          .eq('organization_id', workspace.organizationId)
          .order('created_at', { ascending: false })
          .limit(15),
        supabase
          .from('external_integrations')
          .select('id, provider, external_ref, config, status, created_at')
          .eq('organization_id', workspace.organizationId)
          .order('created_at', { ascending: true }),
        supabase
          .from('organizations')
          .select('custom_hostname, custom_hostname_status, custom_hostname_meta')
          .eq('id', workspace.organizationId)
          .maybeSingle(),
      ]);

      const url = (process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL)?.trim();
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
      const admin =
        url && serviceKey
          ? createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
          : null;

      const emailById = new Map<string, string>();
      if (admin && Array.isArray(membersRes.data) && membersRes.data.length > 0) {
        const { data: usersData } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
        for (const u of usersData?.users ?? []) {
          if (u.id && u.email) emailById.set(u.id, u.email);
        }
      }

      if (Array.isArray(membersRes.data)) {
        initialMembers = membersRes.data.map((m) => {
          const row = m as Record<string, unknown>;
          const uid = String(row.user_id);
          return {
            userId: uid,
            email: emailById.get(uid) ?? `member-${uid.slice(0, 8)}`,
            role: String(row.role),
            status: row.seat_consumed ? 'Seat Consumed' : 'Observer',
          };
        });
      }

      if (Array.isArray(keysRes.data)) {
        initialKeys = keysRes.data.map((k) => {
          const row = k as Record<string, unknown>;
          return {
            id: String(row.id),
            name: String(row.name),
            keyPrefix: String(row.keyPrefix ?? row.key_prefix),
            scopes: Array.isArray(row.scopes) ? (row.scopes as string[]) : [],
            createdAt: String(row.createdAt ?? row.created_at),
            expiresAt: String(row.expiresAt ?? row.expires_at ?? new Date(8640000000000000).toISOString()),
            ...((row.lastUsedAt ?? row.last_used_at) ? { lastUsedAt: String(row.lastUsedAt ?? row.last_used_at) } : {}),
          };
        });
      }

      if (Array.isArray(pluginsRes.data)) {
        initialPlugins = pluginsRes.data
          .map((p) => (p as Record<string, unknown>).manifest as RegisteredPluginSummary | undefined)
          .filter((p): p is RegisteredPluginSummary => Boolean(p && typeof p.id === 'string'));
      }

      let outboxRows = Array.isArray(outboxRes.data) ? outboxRes.data : null;
      if ((!outboxRows || outboxRes.error) && admin) {
        const adminOutbox = await admin
          .from('outbox_events')
          .select('id, event_type, processed_at, created_at')
          .eq('organization_id', workspace.organizationId)
          .order('created_at', { ascending: false })
          .limit(15);
        if (Array.isArray(adminOutbox.data)) {
          outboxRows = adminOutbox.data;
        }
      }
      if (Array.isArray(outboxRows)) {
        initialOutbox = outboxRows.map((o) => {
          const row = o as Record<string, unknown>;
          return {
            id: Number(row.id),
            eventType: String(row.event_type),
            processedAt: row.processed_at ? String(row.processed_at) : null,
            createdAt: String(row.created_at),
          };
        });
      }

      if (Array.isArray(connectorsRes.data)) {
        initialConnectors = connectorsRes.data.map((c) => {
          const row = c as Record<string, unknown>;
          return {
            id: String(row.id),
            provider: String(row.provider),
            externalRef: row.external_ref ? String(row.external_ref) : null,
            config: (row.config && typeof row.config === 'object' ? row.config : {}) as Record<string, unknown>,
            status: String(row.status),
            createdAt: String(row.created_at),
          };
        });
      }

      if (orgRes.data && typeof orgRes.data === 'object') {
        const orgRow = orgRes.data as Record<string, unknown>;
        if (typeof orgRow.custom_hostname === 'string') {
          initialCustomHostname = orgRow.custom_hostname;
        }
        if (
          orgRow.custom_hostname_status === 'unverified' ||
          orgRow.custom_hostname_status === 'pending_dns' ||
          orgRow.custom_hostname_status === 'verified' ||
          orgRow.custom_hostname_status === 'error'
        ) {
          initialCustomHostnameStatus = orgRow.custom_hostname_status;
        }
        if (
          orgRow.custom_hostname_meta &&
          typeof orgRow.custom_hostname_meta === 'object' &&
          !Array.isArray(orgRow.custom_hostname_meta)
        ) {
          initialCustomHostnameMeta = orgRow.custom_hostname_meta as CustomHostnameMeta;
        }
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return (
    <AppShell workspace={workspace} workspaces={directory.workspaces}>
      <div className="space-y-5">
        <div className="glass-card grid gap-6 p-6 md:grid-cols-[1fr_auto] md:items-center">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-lavender px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-primary">
              <SlidersHorizontalIcon weight="duotone" className="size-3.5" /> Enterprise Controls, Partner Portals &amp; Connectors
            </span>
            <h1 className="mt-2.5 font-display text-3xl font-bold">{workspace.name} · Control Plane</h1>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-ink">
              Configure Cloudflare for SaaS partner hostnames, Spotify Confidence WASM feature flags, PostHog + Datadog
              + Sentry telemetry, third-party LMS/ATS connectors, Remote MCP plugins, and seat RBAC.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              {['logos:cloudflare-icon', 'logos:posthog-icon', 'logos:sentry-icon', 'logos:datadog-icon', 'logos:stripe'].map(
                (logo) => (
                  <AppIcon key={logo} icon={logo} className="size-5" />
                ),
              )}
            </div>
          </div>
          <EditorialIllustration
            name="business-analytics"
            accent="primary"
            className="h-36 w-auto shrink-0 sm:h-40"
          />
        </div>
        <AdminEcosystemConsole
          workspaceSlug={workspace.slug}
          organizationId={workspace.organizationId}
          maxSeats={workspace.maxSeats}
          isLiveWorkspace={isLiveWorkspace}
          currentUserRole={workspace.role}
          initialCustomHostname={initialCustomHostname}
          initialCustomHostnameStatus={initialCustomHostnameStatus}
          initialCustomHostnameMeta={initialCustomHostnameMeta}
          initialMembers={initialMembers}
          initialKeys={initialKeys}
          initialPlugins={initialPlugins}
          initialOutbox={initialOutbox}
          initialConnectors={initialConnectors}
          envConnectorStatus={envConnectorStatus}
        />
      </div>
    </AppShell>
  );
}
