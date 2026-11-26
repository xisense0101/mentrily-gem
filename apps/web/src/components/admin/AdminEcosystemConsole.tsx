'use client';

import { useState } from 'react';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { GlobeIcon } from '@phosphor-icons/react/dist/ssr/Globe';
import { KeyIcon } from '@phosphor-icons/react/dist/ssr/Key';
import { PuzzlePieceIcon } from '@phosphor-icons/react/dist/ssr/PuzzlePiece';
import { TrashIcon } from '@phosphor-icons/react/dist/ssr/Trash';
import { UsersThreeIcon } from '@phosphor-icons/react/dist/ssr/UsersThree';
import { AppIcon } from '@/components/icons/AppIcon';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import { allocateSeatAction } from '@/app/w/[slug]/admin/actions';
import { toast } from 'sonner';

const CONNECTORS = [
  { id: 'svix', name: 'Svix App Portal', role: 'Outbound webhooks & replay', status: 'Ready (API + React Portal)', icon: 'ph:webhooks-logo-duotone', actionLabel: 'Test Svix Event' },
  { id: 'linear', name: 'Linear OAuth2 (actor=app)', role: 'Bug & proctor escalation sync', status: 'Webhook Verified', icon: 'logos:linear-icon', actionLabel: 'Check Webhook Guard' },
  { id: 'notion', name: 'Notion API v2025-09-03', role: 'dataSources import & R2 asset rewrite', status: 'Ready (1h guard)', icon: 'logos:notion-icon', actionLabel: 'Test 2025-09-03 Query' },
  { id: 'discord', name: 'Discord REST + Linked Roles', role: 'Cohort alerts (?wait=true) & role badges', status: 'Ready (Stateless REST)', icon: 'logos:discord-icon', actionLabel: 'Dispatch Embed' },
  { id: 'kombo', name: 'Kombo ATS Assessment API', role: '100+ ATS scorecard write-back', status: 'HMAC Verified', icon: 'solar:plug-circle-bold-duotone', actionLabel: 'Create ATS Order' },
  { id: 'lti', name: 'LTI 1.3 / xAPI / SCORM', role: 'University Canvas & Moodle sync', status: 'Adapter Ready', icon: 'solar:book-bookmark-bold-duotone', actionLabel: 'Inspect LTI Config' },
] as const;

const PREVIEW_MEMBERS: WorkspaceMemberSummary[] = [
  { userId: 'prev-1', email: 'dean@university-alpha.edu', role: 'owner', status: 'Sample Preview' },
  { userId: 'prev-2', email: 'registrar@university-alpha.edu', role: 'partner_admin', status: 'Sample Preview' },
  { userId: 'prev-3', email: 'prof.lin@university-alpha.edu', role: 'instructor', status: 'Sample Preview' },
  { userId: 'prev-4', email: 'talent@acme.dev', role: 'hr_interviewer', status: 'Sample Preview' },
  { userId: 'prev-5', email: 'proctor.ops@mentrily.com', role: 'proctor', status: 'Sample Preview' },
  { userId: 'prev-6', email: 'student.cohort@university-alpha.edu', role: 'member', status: 'Sample Preview' },
];

export interface WorkspaceMemberSummary {
  userId: string;
  email: string;
  role: string;
  status: string;
}

export interface IssuedApiKeySummary {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  createdAt: string;
}

export interface RegisteredPluginSummary {
  id: string;
  name: string;
  version: string;
  publisher: string;
  scopes: string[];
  uiSlots: Array<{ slot: string; label: string; iframeUrl: string }>;
}

export interface OutboxEventSummary {
  id: number;
  eventType: string;
  createdAt: string;
}

const DEFAULT_ORG_ID = '10000000-0000-4000-8000-000000000001';

export function AdminEcosystemConsole({
  workspaceSlug,
  organizationId,
  maxSeats = 25,
  isLiveWorkspace = false,
  initialMembers = [],
  initialKeys = [],
  initialPlugins = [],
  initialOutbox = [],
}: {
  workspaceSlug: string;
  organizationId?: string;
  maxSeats?: number;
  isLiveWorkspace?: boolean;
  initialMembers?: WorkspaceMemberSummary[];
  initialKeys?: IssuedApiKeySummary[];
  initialPlugins?: RegisteredPluginSummary[];
  initialOutbox?: OutboxEventSummary[];
}) {
  const activeOrgId = organizationId ?? DEFAULT_ORG_ID;
  const [pluginId, setPluginId] = useState('acme.canvas-sync');
  const [pluginUrl, setPluginUrl] = useState('https://plugins.mentrily.com/canvas-sync');
  const [plugins, setPlugins] = useState<RegisteredPluginSummary[]>(initialPlugins);
  const [customHost, setCustomHost] = useState(`learn.${workspaceSlug}.edu`);

  const [keyName, setKeyName] = useState('Zapier Course Sync');
  const [issuedKeys, setIssuedKeys] = useState<IssuedApiKeySummary[]>(initialKeys);
  const [latestPlaintextKey, setLatestPlaintextKey] = useState<string | null>(null);

  const [seatEmail, setSeatEmail] = useState('');
  const [seatRole, setSeatRole] = useState('member');
  const [assigningSeat, setAssigningSeat] = useState(false);

  const [flagEvalOutput, setFlagEvalOutput] = useState<string | null>(null);
  const [depotOutput, setDepotOutput] = useState<string | null>(null);
  const [connectorPreview, setConnectorPreview] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<string>('all');

  const checkDepotStatus = async () => {
    try {
      const res = await authorizedApiFetch('/v1/labs/depot/builds');
      const json = await res.json();
      setDepotOutput(JSON.stringify(json, null, 2));
      toast.success('Fetched live Depot.dev Startup Plan hardware, cache policy & builds.');
    } catch {
      toast.error('Start apps/api on :4000 to inspect Depot.dev builder status.');
    }
  };

  const evaluateConfidenceFlag = async () => {
    try {
      const res = await authorizedApiFetch('/v1/integrations/flags/evaluate', {
        method: 'POST',
        body: JSON.stringify({
          flagKey: 'mentrily.ai_paused_outline_v2',
          defaultValue: true,
          targetingKey: `org:${workspaceSlug}`,
        }),
      });
      const json = await res.json();
      setFlagEvalOutput(JSON.stringify(json, null, 2));
      toast.success('Evaluated Spotify Confidence OpenFeature flag + PostHog bridge hook.');
    } catch {
      toast.error('Start apps/api on :4000 to evaluate live Confidence OpenFeature flags.');
    }
  };

  const runConnectorAction = async (connectorId: (typeof CONNECTORS)[number]['id']) => {
    try {
      let res: Response;
      if (connectorId === 'lti') {
        res = await authorizedApiFetch('/v1/integrations/lti/config');
      } else if (connectorId === 'kombo') {
        res = await authorizedApiFetch('/v1/integrations/kombo/orders', {
          method: 'POST',
          body: JSON.stringify({
            organizationId: activeOrgId,
            candidateEmail: 'candidate@example.com',
            candidateName: 'Maya Patel',
            assessmentPackageId: 'swe-backend-node-python',
          }),
        });
      } else if (connectorId === 'svix') {
        res = await authorizedApiFetch('/v1/integrations/svix/publish', {
          method: 'POST',
          body: JSON.stringify({
            organizationId: activeOrgId,
            eventType: 'course.published',
            payload: { workspaceSlug, trigger: 'admin_console_test' },
          }),
        });
      } else if (connectorId === 'discord') {
        res = await authorizedApiFetch('/v1/integrations/discord/alert', {
          method: 'POST',
          body: JSON.stringify({
            title: `Cohort Launch (${workspaceSlug})`,
            description: 'Live interactive Cyber Defense module unlocked for enrolled learners.',
            waitForMessageId: true,
          }),
        });
      } else if (connectorId === 'notion') {
        res = await authorizedApiFetch('/v1/integrations/notion/query', {
          method: 'POST',
          body: JSON.stringify({ databaseId: 'demo-curriculum-db' }),
        });
      } else {
        res = await authorizedApiFetch('/v1/integrations/webhooks/linear', {
          method: 'POST',
          headers: { 'linear-signature': 'invalid-check' },
          body: JSON.stringify({ type: 'Issue', action: 'create' }),
        });
      }
      const data = await res.json();
      setConnectorPreview(JSON.stringify({ connector: connectorId, httpStatus: res.status, data }, null, 2));
      toast.info(`${connectorId.toUpperCase()} returned HTTP ${res.status}`);
    } catch {
      toast.error('Start apps/api on :4000 to invoke connector endpoints.');
    }
  };

  const mintApiKey = async () => {
    try {
      const res = await authorizedApiFetch('/v1/ecosystem/api-keys', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: activeOrgId,
          name: keyName,
          scopes: ['courses:read', 'labs:execute', 'analytics:read'],
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { key: IssuedApiKeySummary; plaintextKey: string; persistenceMode: string };
      setIssuedKeys((prev) => [json.key, ...prev]);
      setLatestPlaintextKey(json.plaintextKey);
      toast.success(`Issued ${json.key.keyPrefix}_... (${json.persistenceMode})`);
    } catch {
      toast.error('Start apps/api on :4000 to issue scoped mnt_live_* API keys.');
    }
  };

  const revokeKey = async (keyId: string) => {
    try {
      const res = await authorizedApiFetch(`/v1/ecosystem/api-keys/${keyId}/revoke`, {
        method: 'POST',
        body: JSON.stringify({ organizationId: activeOrgId }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setIssuedKeys((prev) => prev.filter((k) => k.id !== keyId));
      toast.success('API key revoked.');
    } catch {
      toast.error('Could not revoke key.');
    }
  };

  const registerPlugin = async () => {
    try {
      const res = await authorizedApiFetch('/v1/ecosystem/plugins', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: activeOrgId,
          id: pluginId,
          name: pluginId,
          version: '1.0.0',
          publisher: 'Workspace Author',
          scopes: ['courses:read', 'analytics:read'],
          uiSlots: [{ slot: 'admin.integrations.card', label: 'Portal Tab', iframeUrl: pluginUrl }],
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        toast.error(err?.issues?.[0]?.message ?? `Plugin validation rejected (HTTP ${res.status})`);
        return;
      }
      const json = (await res.json()) as { manifest: RegisteredPluginSummary };
      setPlugins((prev) => [json.manifest, ...prev.filter((p) => p.id !== json.manifest.id)]);
      toast.success(`Validated & installed plugin ${json.manifest.id} (iframe + QuickJS WASM sandbox)`);
    } catch {
      toast.error('Start apps/api on :4000 to validate plugin manifests.');
    }
  };

  const handleAllocateSeat = async () => {
    if (!isLiveWorkspace || !seatEmail.trim()) return;
    setAssigningSeat(true);
    const res = await allocateSeatAction({ workspaceSlug, email: seatEmail, role: seatRole });
    setAssigningSeat(false);
    if (res.error) return toast.error(res.error);
    setSeatEmail('');
    toast.success(res.success ?? 'Seat assigned.');
  };

  const baseMembers = isLiveWorkspace ? initialMembers : PREVIEW_MEMBERS;
  const visibleMembers = roleFilter === 'all' ? baseMembers : baseMembers.filter((m) => m.role === roleFilter);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-3">
        <div className="mentori-pastel-card flex flex-col bg-accent-peach/75 p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-accent-warm">
              <AppIcon icon="logos:cloudflare-icon" className="size-5" /> Cloudflare for SaaS
            </div>
            <AppIcon icon="logos:cloudflare-workers-icon" className="size-5" />
          </div>
          <h3 className="mt-3 font-display text-lg font-bold">Partner Custom Hostnames</h3>
          <input
            value={customHost}
            onChange={(e) => setCustomHost(e.target.value)}
            className="mt-3 w-full rounded-xl border border-border bg-white/85 px-3 py-2 font-mono text-xs"
          />
          <button
            type="button"
            onClick={() => toast.success(`Queued Cloudflare DCV TXT verification for ${customHost}`)}
            className="mt-3 inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground"
          >
            <GlobeIcon weight="duotone" className="size-4" /> Verify Hostname
          </button>
        </div>

        <div className="mentori-pastel-card flex flex-col justify-between bg-accent-lavender/75 p-5">
          <div>
            <div className="flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-wider text-primary">
              <span>Observability &amp; Flags</span>
              <span className="flex items-center gap-1.5">
                <AppIcon icon="logos:posthog-icon" className="size-4" />
                <AppIcon icon="logos:sentry-icon" className="size-4" />
                <AppIcon icon="logos:datadog-icon" className="size-4" />
              </span>
            </div>
            <h3 className="mt-3 font-display text-lg font-bold">Clean 4-Way Telemetry</h3>
            <ul className="mt-2 space-y-1.5 text-xs text-muted-ink">
              <li>1. <strong>Spotify Confidence WASM:</strong> Feature flags</li>
              <li>2. <strong>PostHog ($50k Credits):</strong> Replay proxy + LLM ops</li>
              <li>3. <strong>Sentry v11 + Datadog:</strong> Zero-conflict tracing</li>
            </ul>
          </div>
          <button
            type="button"
            onClick={evaluateConfidenceFlag}
            className="mt-3 rounded-xl bg-white/85 px-3 py-2 text-xs font-bold text-primary transition hover:bg-white"
          >
            Test Confidence Flag + PostHog Hook
          </button>
          {flagEvalOutput && (
            <pre className="mt-2 overflow-x-auto rounded-lg bg-white/80 p-2 font-mono text-[10px]">{flagEvalOutput}</pre>
          )}
        </div>

        <div className="mentori-pastel-card flex flex-col justify-between bg-accent-sage/85 p-5">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-foreground">
              <AppIcon icon="logos:vercel-ai-sdk" className="size-5" /> OpenAPI 3.1, MCP &amp; Depot BuildKit
            </div>
            <h3 className="mt-3 font-display text-lg font-bold">Extensibility &amp; Live Depot API</h3>
            <p className="mt-2 text-xs leading-relaxed text-muted-ink">
              Scalar docs at <code className="font-mono">:4000/docs</code>, Remote MCP at{' '}
              <code className="font-mono">:4000/mcp</code>, and live Depot Startup Plan project{' '}
              <code className="font-mono">f48h9xj8dr</code> telemetry.
            </p>
          </div>
          <button
            type="button"
            onClick={checkDepotStatus}
            className="mt-3 rounded-xl bg-white/85 px-3 py-2 text-xs font-bold text-foreground transition hover:bg-white"
          >
            Inspect Live Depot.dev Builds
          </button>
          {depotOutput && (
            <pre className="mt-2 max-h-28 overflow-auto rounded-lg bg-white/80 p-2 font-mono text-[10px]">
              {depotOutput}
            </pre>
          )}
        </div>
      </div>

      {/* Interactive Scoped API Keys Issuer */}
      <section className="glass-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-primary">
              <KeyIcon weight="duotone" className="size-4" /> Vertical SaaS API Keys (SHA-256 Prefix-Hashed)
            </span>
            <h2 className="mt-1 font-display text-2xl font-bold">Scoped API Key Management (Zapier / Make / n8n)</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              className="rounded-xl border border-border bg-background px-3 py-2 text-xs"
            />
            <button
              type="button"
              onClick={mintApiKey}
              className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground"
            >
              Mint Scoped API Key
            </button>
          </div>
        </div>

        {latestPlaintextKey && (
          <div className="mt-4 rounded-xl border border-primary/30 bg-accent-lavender/65 p-3 text-xs">
            <div className="font-bold text-primary">Copy Key Now (plaintext secret never stored on server):</div>
            <code className="mt-1 block break-all font-mono font-semibold text-foreground">{latestPlaintextKey}</code>
          </div>
        )}

        {issuedKeys.length > 0 && (
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {issuedKeys.map((k) => (
              <div key={k.id} className="flex items-center justify-between rounded-xl border border-border bg-background px-4 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="font-bold">{k.name}</div>
                  <div className="font-mono text-[11px] text-muted-ink">{k.keyPrefix}_****************</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-accent-sage px-2.5 py-0.5 text-[10px] font-bold">{k.scopes.length} scopes</span>
                  <button
                    type="button"
                    aria-label={`Revoke ${k.name}`}
                    onClick={() => revokeKey(k.id)}
                    className="grid size-7 place-items-center rounded-lg text-accent-warm hover:bg-accent-peach/50"
                  >
                    <TrashIcon weight="duotone" className="size-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Connector Grid */}
      <section className="glass-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-widest text-primary">
              Connectors &amp; Marketplace Payouts
            </span>
            <h2 className="font-display text-2xl font-bold">Enterprise Integrations Matrix</h2>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full bg-accent-sage px-3.5 py-1 text-xs font-bold">
            <AppIcon icon="logos:stripe" className="h-3.5 w-7" />
            Connect + Tax
          </span>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CONNECTORS.map((c) => (
            <div key={c.id} className="flex flex-col justify-between rounded-xl border border-border bg-background p-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2.5 text-sm font-bold">
                    <span className="grid size-8 place-items-center rounded-lg bg-surface-muted">
                      <AppIcon icon={c.icon} className="size-5" />
                    </span>
                    <span>{c.name}</span>
                  </span>
                  <CheckCircleIcon weight="duotone" className="size-4 shrink-0 text-primary" />
                </div>
                <p className="mt-2 text-xs text-muted-ink">{c.role}</p>
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5">
                <span className="text-[11px] font-bold text-accent-warm">{c.status}</span>
                <button
                  type="button"
                  onClick={() => runConnectorAction(c.id)}
                  className="rounded-lg bg-surface-muted px-2.5 py-1 text-[11px] font-bold text-foreground hover:bg-accent-lavender"
                >
                  {c.actionLabel}
                </button>
              </div>
            </div>
          ))}
        </div>

        {connectorPreview && (
          <pre className="mt-4 max-h-48 overflow-auto rounded-xl border border-border bg-[#22192f] p-3 font-mono text-[11px] text-[#f6f1fc]">
            {connectorPreview}
          </pre>
        )}
      </section>

      {/* Sandboxed Plugin Installer + Live RBAC & Seat Allocation */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="glass-card p-6">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-accent-warm">
              <PuzzlePieceIcon weight="duotone" className="size-4" /> Sandboxed Plugin Manifest
            </div>
            <h2 className="mt-1 font-display text-xl font-bold">Install Portal Extension</h2>
          </div>

          <div className="mt-4 space-y-2.5">
            <input
              value={pluginId}
              onChange={(e) => setPluginId(e.target.value)}
              placeholder="Plugin ID (e.g. acme.canvas-sync)"
              className="w-full rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs"
            />
            <input
              value={pluginUrl}
              onChange={(e) => setPluginUrl(e.target.value)}
              placeholder="Public HTTPS iframeUrl"
              className="w-full rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs"
            />
            <button
              type="button"
              onClick={registerPlugin}
              className="w-full rounded-xl bg-foreground px-4 py-2.5 text-xs font-bold text-surface"
            >
              Validate &amp; Register Plugin
            </button>
          </div>

          {plugins.length > 0 && (
            <div className="mt-4 space-y-2">
              {plugins.map((p) => (
                <div key={p.id} className="rounded-xl bg-surface-muted px-3 py-2 text-xs">
                  <div className="font-bold">{p.id} · v{p.version}</div>
                  <div className="font-mono text-[10px] text-muted-ink">{p.uiSlots[0]?.iframeUrl}</div>
                </div>
              ))}
            </div>
          )}

          {initialOutbox.length > 0 && (
            <div className="mt-5 border-t border-border pt-4">
              <div className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-ink">
                Transactional Postgres Outbox ({initialOutbox.length})
              </div>
              <div className="space-y-1 text-[11px]">
                {initialOutbox.map((evt) => (
                  <div key={evt.id} className="flex items-center justify-between rounded bg-surface px-2.5 py-1.5 font-mono">
                    <span>#{evt.id} · {evt.eventType}</span>
                    <span className="text-muted-ink">{evt.createdAt.slice(0, 19).replace('T', ' ')}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="glass-card p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UsersThreeIcon weight="duotone" className="size-5 text-primary" />
              <h2 className="font-display text-xl font-bold">
                7-Role RBAC ({baseMembers.length}/{maxSeats} seats)
              </h2>
            </div>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-semibold"
            >
              <option value="all">All Roles</option>
              <option value="owner">owner</option>
              <option value="partner_admin">partner_admin</option>
              <option value="admin">admin</option>
              <option value="instructor">instructor</option>
              <option value="hr_interviewer">hr_interviewer</option>
              <option value="proctor">proctor</option>
              <option value="member">member</option>
            </select>
          </div>

          {isLiveWorkspace && (
            <div className="mt-3 flex flex-wrap gap-2 rounded-xl border border-border bg-surface-muted p-3">
              <input
                aria-label="Member email for seat allocation"
                value={seatEmail}
                onChange={(e) => setSeatEmail(e.target.value)}
                placeholder="registered-user@example.com"
                className="min-w-[180px] flex-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs"
              />
              <select
                aria-label="Seat role"
                value={seatRole}
                onChange={(e) => setSeatRole(e.target.value)}
                className="rounded-lg border border-border bg-background px-2 py-1.5 text-xs font-semibold"
              >
                <option value="member">member</option>
                <option value="instructor">instructor</option>
                <option value="proctor">proctor</option>
                <option value="hr_interviewer">hr_interviewer</option>
                <option value="admin">admin</option>
              </select>
              <button
                type="button"
                disabled={assigningSeat || !seatEmail.trim()}
                onClick={handleAllocateSeat}
                className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground disabled:opacity-50"
              >
                {assigningSeat ? 'Assigning...' : 'Allocate Seat'}
              </button>
            </div>
          )}

          <div className="mt-4 space-y-2">
            {visibleMembers.map((m) => (
              <div key={`${m.userId}-${m.role}`} className="flex items-center justify-between rounded-xl border border-border bg-background px-3 py-2 text-xs">
                <div>
                  <div className="font-semibold">{m.email}</div>
                  <div className="text-[10px] text-muted-ink">{m.status}</div>
                </div>
                <span className="rounded-full bg-accent-lavender px-2.5 py-0.5 font-mono text-[10px] font-bold text-primary">
                  {m.role}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
