'use client';

import { useState } from 'react';
import { PluginUiSlotSchema } from '@mentrily/contracts';
import { ArrowClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowClockwise';
import { BankIcon } from '@phosphor-icons/react/dist/ssr/Bank';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { CircleDashedIcon } from '@phosphor-icons/react/dist/ssr/CircleDashed';
import { GlobeIcon } from '@phosphor-icons/react/dist/ssr/Globe';
import { KeyIcon } from '@phosphor-icons/react/dist/ssr/Key';
import { PaperPlaneTiltIcon } from '@phosphor-icons/react/dist/ssr/PaperPlaneTilt';
import { PuzzlePieceIcon } from '@phosphor-icons/react/dist/ssr/PuzzlePiece';
import { TrashIcon } from '@phosphor-icons/react/dist/ssr/Trash';
import { UsersThreeIcon } from '@phosphor-icons/react/dist/ssr/UsersThree';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/ssr/WarningCircle';
import { AppIcon } from '@/components/icons/AppIcon';
import { PluginSlotRenderer, type PluginUiSlot } from '@/components/plugins/PluginSlotRenderer';
import { AdminEnterpriseToolsCard } from './AdminEnterpriseToolsCard';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import {
  allocateSeatAction,
  clearCustomHostnameAction,
  refreshCustomHostnameStatusAction,
  removeMemberAction,
  updateConnectorConfigAction,
  updateCustomHostnameAction,
  updateMemberRoleAction,
  updateWorkspaceSeatsAction,
  type CustomHostnameMeta,
  type CustomHostnameStatus,
} from '@/app/w/[slug]/admin/actions';
import { toast } from 'sonner';

const CONNECTORS = [
  {
    id: 'svix',
    dbProvider: 'svix',
    name: 'Svix App Portal',
    role: 'Outbound webhooks & replay',
    icon: 'ph:webhooks-logo-duotone',
    actionLabel: 'Test Svix Event',
    refPlaceholder: 'Svix App UID (optional)',
  },
  {
    id: 'linear',
    dbProvider: 'linear',
    name: 'Linear OAuth2 (actor=app)',
    role: 'Bug & proctor escalation sync',
    icon: 'logos:linear-icon',
    actionLabel: 'Create Test Issue',
    refPlaceholder: 'Linear Team ID (e.g. ENG)',
  },
  {
    id: 'notion',
    dbProvider: 'notion',
    name: 'Notion API v2025-09-03',
    role: 'dataSources import & R2 asset rewrite',
    icon: 'logos:notion-icon',
    actionLabel: 'Test 2025-09-03 Query',
    refPlaceholder: 'Notion Database ID',
  },
  {
    id: 'discord',
    dbProvider: 'discord',
    name: 'Discord REST + Linked Roles',
    role: 'Cohort alerts (?wait=true) & role badges',
    icon: 'logos:discord-icon',
    actionLabel: 'Dispatch Embed',
    refPlaceholder: 'Channel or Guild ID',
  },
  {
    id: 'kombo',
    dbProvider: 'kombo_ats',
    name: 'Kombo ATS Assessment API',
    role: '100+ ATS scorecard write-back',
    icon: 'solar:plug-circle-bold-duotone',
    actionLabel: 'Create ATS Order',
    refPlaceholder: 'Kombo Integration ID',
  },
  {
    id: 'lti',
    dbProvider: 'lti_1_3',
    name: 'LTI 1.3 / xAPI / SCORM',
    role: 'University Canvas & Moodle sync',
    icon: 'solar:book-bookmark-bold-duotone',
    actionLabel: 'Inspect LTI Config',
    refPlaceholder: 'Platform Issuer URL',
  },
] as const;

const API_KEY_SCOPES = [
  'courses:read',
  'courses:write',
  'labs:execute',
  'proctoring:write',
  'analytics:read',
] as const;

const ASSIGNABLE_ROLES = [
  'member',
  'instructor',
  'proctor',
  'hr_interviewer',
  'admin',
  'partner_admin',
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
  expiresAt: string;
  lastUsedAt?: string;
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
  processedAt: string | null;
  createdAt: string;
}

export interface ExternalIntegrationSummary {
  id: string;
  provider: string;
  externalRef: string | null;
  config: Record<string, unknown>;
  status: string;
  createdAt: string;
}

interface VendorPayoutTransferSummary {
  id: string;
  orderId: string;
  sellerOrganizationId: string;
  stripeAccountId: string | null;
  amountCents: number;
  stripeTransferId: string | null;
  status: string;
  createdAt: string;
}

interface PayoutSummaryTotals {
  totalTransferredCents: number;
  totalSimulatedCents: number;
  totalPendingCents: number;
  totalFailedCents: number;
}

const DEFAULT_ORG_ID = '10000000-0000-4000-8000-000000000001';

const HOSTNAME_STATUS_BADGE: Record<CustomHostnameStatus, string> = {
  verified: 'border-emerald-300 bg-emerald-500/15 text-emerald-700',
  pending_dns: 'border-amber-300 bg-amber-500/15 text-amber-800',
  unverified: 'border-border bg-white/80 text-muted-ink',
  error: 'border-rose-300 bg-rose-500/15 text-rose-700',
};

export function AdminEcosystemConsole({
  workspaceSlug,
  organizationId,
  maxSeats = 25,
  isLiveWorkspace = false,
  currentUserRole = 'owner',
  initialCustomHostname = '',
  initialCustomHostnameStatus = 'unverified',
  initialCustomHostnameMeta = {},
  initialMembers = [],
  initialKeys = [],
  initialPlugins = [],
  initialOutbox = [],
  initialConnectors = [],
  envConnectorStatus = {},
}: {
  workspaceSlug: string;
  organizationId?: string;
  maxSeats?: number;
  isLiveWorkspace?: boolean;
  currentUserRole?: string;
  initialCustomHostname?: string;
  initialCustomHostnameStatus?: CustomHostnameStatus;
  initialCustomHostnameMeta?: CustomHostnameMeta;
  initialMembers?: WorkspaceMemberSummary[];
  initialKeys?: IssuedApiKeySummary[];
  initialPlugins?: RegisteredPluginSummary[];
  initialOutbox?: OutboxEventSummary[];
  initialConnectors?: ExternalIntegrationSummary[];
  envConnectorStatus?: Record<string, boolean>;
}) {
  const activeOrgId = organizationId ?? DEFAULT_ORG_ID;

  const [customHost, setCustomHost] = useState(
    initialCustomHostname || (isLiveWorkspace ? '' : `learn.${workspaceSlug}.edu`),
  );
  const [verifyingHost, setVerifyingHost] = useState(false);
  const [refreshingHost, setRefreshingHost] = useState(false);
  const [clearingHost, setClearingHost] = useState(false);
  const [hostnameStatus, setHostnameStatus] = useState<CustomHostnameStatus>(initialCustomHostnameStatus);
  const [hostnameMeta, setHostnameMeta] = useState<CustomHostnameMeta>(initialCustomHostnameMeta);

  const [pluginId, setPluginId] = useState('acme.canvas-sync');
  const [pluginUrl, setPluginUrl] = useState('https://plugins.mentrily.com/canvas-sync');
  const [pluginSlot, setPluginSlot] = useState<PluginUiSlot>('admin.integrations.card');
  const [plugins, setPlugins] = useState<RegisteredPluginSummary[]>(initialPlugins);

  const [keyName, setKeyName] = useState('Zapier Course Sync');
  const [keyExpiryDays, setKeyExpiryDays] = useState('90');
  const [selectedScopes, setSelectedScopes] = useState<string[]>([
    'courses:read',
    'labs:execute',
    'analytics:read',
  ]);
  const [issuedKeys, setIssuedKeys] = useState<IssuedApiKeySummary[]>(initialKeys);
  const [latestPlaintextKey, setLatestPlaintextKey] = useState<string | null>(null);

  const [connectors, setConnectors] = useState<ExternalIntegrationSummary[]>(initialConnectors);
  const [editingConnectorId, setEditingConnectorId] = useState<string | null>(null);
  const [connectorRefDraft, setConnectorRefDraft] = useState('');
  const [connectorWebhookUrlDraft, setConnectorWebhookUrlDraft] = useState('');
  const [connectorApiKeyDraft, setConnectorApiKeyDraft] = useState('');
  const [connectorTeamIdDraft, setConnectorTeamIdDraft] = useState('');
  const [connectorStatusDraft, setConnectorStatusDraft] = useState<'connected' | 'paused' | 'error'>('connected');
  const [savingConnector, setSavingConnector] = useState(false);

  const [outboxEvents, setOutboxEvents] = useState<OutboxEventSummary[]>(initialOutbox);
  const [dispatchingOutbox, setDispatchingOutbox] = useState(false);

  const [members, setMembers] = useState<WorkspaceMemberSummary[]>(
    isLiveWorkspace ? initialMembers : PREVIEW_MEMBERS,
  );
  const [seatCap, setSeatCap] = useState(maxSeats);
  const [seatCapDraft, setSeatCapDraft] = useState(String(maxSeats));
  const [savingSeatCap, setSavingSeatCap] = useState(false);
  const [seatEmail, setSeatEmail] = useState('');
  const [seatRole, setSeatRole] = useState('member');
  const [assigningSeat, setAssigningSeat] = useState(false);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);

  const [flagEvalOutput, setFlagEvalOutput] = useState<string | null>(null);
  const [depotOutput, setDepotOutput] = useState<string | null>(null);
  const [connectorPreview, setConnectorPreview] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<string>('all');

  const [onboardingConnect, setOnboardingConnect] = useState(false);
  const [connectOnboardingUrl, setConnectOnboardingUrl] = useState<string | null>(null);
  const [connectAccountOverride, setConnectAccountOverride] = useState<{
    accountId: string;
    status: string;
    mode: string;
  } | null>(null);
  const [payoutsLoading, setPayoutsLoading] = useState(false);
  const [payoutsLoaded, setPayoutsLoaded] = useState(false);
  const [payouts, setPayouts] = useState<VendorPayoutTransferSummary[]>([]);
  const [payoutSummary, setPayoutSummary] = useState<PayoutSummaryTotals | null>(null);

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
          organizationId: activeOrgId,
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

  const applyHostnameActionResult = (res: Awaited<ReturnType<typeof updateCustomHostnameAction>>) => {
    if (res.customHostname !== undefined) {
      setCustomHost(res.customHostname ?? '');
    }
    if (res.customHostnameStatus) {
      setHostnameStatus(res.customHostnameStatus);
    }
    if (res.customHostnameMeta) {
      setHostnameMeta(res.customHostnameMeta);
    } else if (res.cloudflareMode || res.cloudflareStatus || res.dcvTxtName || res.dcvTxtValue) {
      setHostnameMeta((prev) => ({
        ...prev,
        ...(res.cloudflareMode ? { cloudflareMode: res.cloudflareMode } : {}),
        ...(res.cloudflareStatus ? { cloudflareStatus: res.cloudflareStatus } : {}),
        ...(res.dcvTxtName ? { dcvTxtName: res.dcvTxtName } : {}),
        ...(res.dcvTxtValue ? { dcvTxtValue: res.dcvTxtValue } : {}),
      }));
    }
  };

  const handleVerifyHostname = async () => {
    if (!isLiveWorkspace) {
      toast.info('Custom hostname persistence is available in live Supabase workspaces.');
      return;
    }
    setVerifyingHost(true);
    const res = await updateCustomHostnameAction({ workspaceSlug, customHostname: customHost });
    setVerifyingHost(false);
    applyHostnameActionResult(res);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(res.success ?? `Updated hostname ${customHost}`);
  };

  const handleRefreshHostname = async () => {
    if (!isLiveWorkspace) {
      toast.info('Hostname DNS verification is available in live Supabase workspaces.');
      return;
    }
    setRefreshingHost(true);
    const res = await refreshCustomHostnameStatusAction(activeOrgId, workspaceSlug);
    setRefreshingHost(false);
    applyHostnameActionResult(res);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(res.success ?? 'Refreshed custom hostname DNS & SSL status.');
  };

  const handleClearHostname = async () => {
    if (!isLiveWorkspace) {
      setCustomHost('');
      setHostnameStatus('unverified');
      setHostnameMeta({});
      toast.info('Cleared preview custom hostname.');
      return;
    }
    setClearingHost(true);
    const res = await clearCustomHostnameAction(activeOrgId, workspaceSlug);
    setClearingHost(false);
    applyHostnameActionResult(res);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(res.success ?? 'Cleared custom hostname.');
  };

  const findDbConnector = (dbProvider: string) =>
    connectors.find((item) => item.provider === dbProvider);

  const openConnectorEditor = (c: (typeof CONNECTORS)[number]) => {
    if (editingConnectorId === c.id) {
      setEditingConnectorId(null);
      return;
    }
    const existing = findDbConnector(c.dbProvider);
    const cfg = existing?.config ?? {};
    setConnectorRefDraft(existing?.externalRef ?? '');
    setConnectorWebhookUrlDraft(typeof cfg.webhookUrl === 'string' ? cfg.webhookUrl : '');
    setConnectorApiKeyDraft(
      typeof cfg.apiKey === 'string'
        ? cfg.apiKey
        : typeof cfg.accessToken === 'string'
          ? cfg.accessToken
          : '',
    );
    setConnectorTeamIdDraft(typeof cfg.teamId === 'string' ? cfg.teamId : '');
    const status = existing?.status;
    setConnectorStatusDraft(
      status === 'paused' || status === 'error' ? status : 'connected',
    );
    setEditingConnectorId(c.id);
  };

  const saveConnectorConfig = async (c: (typeof CONNECTORS)[number]) => {
    if (!isLiveWorkspace) {
      toast.info('Saving connector configs to external_integrations requires a live workspace.');
      return;
    }
    setSavingConnector(true);
    const existing = findDbConnector(c.dbProvider);
    const existingConfig = existing?.config ?? {};
    const nextConfig: Record<string, unknown> = { ...existingConfig };

    const cleanWebhookUrl = connectorWebhookUrlDraft.trim();
    const cleanApiKey = connectorApiKeyDraft.trim();
    const cleanTeamId = connectorTeamIdDraft.trim();

    if (cleanWebhookUrl) {
      nextConfig.webhookUrl = cleanWebhookUrl;
    } else if (typeof existingConfig.webhookUrl === 'string' && existingConfig.webhookUrl.trim()) {
      nextConfig.webhookUrl = '';
    }

    if (cleanApiKey) {
      nextConfig.apiKey = cleanApiKey;
    } else if (typeof existingConfig.apiKey === 'string' && existingConfig.apiKey.trim()) {
      nextConfig.apiKey = '';
    }

    if (cleanTeamId) {
      nextConfig.teamId = cleanTeamId;
    } else if (typeof existingConfig.teamId === 'string' && existingConfig.teamId.trim()) {
      nextConfig.teamId = '';
    }

    const res = await updateConnectorConfigAction({
      workspaceSlug,
      provider: c.dbProvider,
      externalRef: connectorRefDraft,
      status: connectorStatusDraft,
      config: nextConfig,
    });
    setSavingConnector(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    if (res.connector) {
      const saved = res.connector;
      setConnectors((prev) => [
        ...prev.filter((item) => item.provider !== saved.provider),
        saved,
      ]);
    }
    setEditingConnectorId(null);
    toast.success(res.success ?? `Saved ${c.name} configuration.`);
  };

  const runConnectorAction = async (connectorId: (typeof CONNECTORS)[number]['id']) => {
    try {
      let res: Response;
      if (connectorId === 'lti') {
        res = await authorizedApiFetch(`/v1/integrations/lti/config?workspaceSlug=${encodeURIComponent(workspaceSlug)}`);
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
            organizationId: activeOrgId,
            title: `Cohort Launch (${workspaceSlug})`,
            description: 'Live interactive Cyber Defense module unlocked for enrolled learners.',
            waitForMessageId: true,
          }),
        });
      } else if (connectorId === 'notion') {
        const notionRef = findDbConnector('notion')?.externalRef;
        res = await authorizedApiFetch('/v1/integrations/notion/query', {
          method: 'POST',
          body: JSON.stringify({
            organizationId: activeOrgId,
            databaseId: notionRef || 'demo-curriculum-db',
          }),
        });
      } else {
        const linearConnector = findDbConnector('linear');
        const linearConfigTeamId =
          typeof linearConnector?.config?.teamId === 'string' ? linearConnector.config.teamId.trim() : '';
        const linearTeamId = linearConfigTeamId || linearConnector?.externalRef;
        res = await authorizedApiFetch('/v1/integrations/linear/issues', {
          method: 'POST',
          body: JSON.stringify({
            organizationId: activeOrgId,
            teamId: linearTeamId || 'ENG',
            title: `Proctor Escalation Check (${workspaceSlug})`,
            description: 'Escalation verification dispatched from Mentrily Admin Control Plane.',
            priority: 2,
          }),
        });
      }
      const data = await res.json();
      setConnectorPreview(JSON.stringify({ connector: connectorId, httpStatus: res.status, data }, null, 2));
      toast.info(`${connectorId.toUpperCase()} returned HTTP ${res.status}`);
    } catch {
      toast.error('Start apps/api on :4000 to invoke connector endpoints.');
    }
  };

  const openSvixPortal = async () => {
    try {
      const res = await authorizedApiFetch('/v1/integrations/svix/portal', {
        method: 'POST',
        body: JSON.stringify({ organizationId: activeOrgId }),
      });
      const data = (await res.json()) as { url?: string | null; note?: string };
      setConnectorPreview(JSON.stringify({ connector: 'svix-portal', httpStatus: res.status, data }, null, 2));
      if (data.url) {
        window.open(data.url, '_blank', 'noopener,noreferrer');
        toast.success('Opened Svix App Portal.');
      } else {
        toast.info(data.note ?? `Svix Portal returned HTTP ${res.status}`);
      }
    } catch {
      toast.error('Start apps/api on :4000 to open Svix App Portal.');
    }
  };

  const toggleScope = (scope: string) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((item) => item !== scope) : [...prev, scope],
    );
  };

  const mintApiKey = async () => {
    if (selectedScopes.length === 0) {
      toast.error('Select at least one API key scope.');
      return;
    }
    try {
      const res = await authorizedApiFetch('/v1/ecosystem/api-keys', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: activeOrgId,
          name: keyName,
          scopes: selectedScopes,
          expiresInDays: Number(keyExpiryDays),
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

  const rotateKey = async (key: IssuedApiKeySummary) => {
    try {
      const res = await authorizedApiFetch(`/v1/ecosystem/api-keys/${key.id}/rotate`, {
        method: 'POST',
        body: JSON.stringify({ organizationId: activeOrgId, expiresInDays: Number(keyExpiryDays) || 90 }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { rotated: boolean; key?: IssuedApiKeySummary; plaintextKey?: string };
      if (!json.rotated || !json.key || !json.plaintextKey) throw new Error('Rotation was rejected');
      setIssuedKeys((prev) => [json.key!, ...prev.filter((item) => item.id !== key.id)]);
      setLatestPlaintextKey(json.plaintextKey);
      toast.success(`Rotated ${key.name}. Copy the replacement secret now.`);
    } catch {
      toast.error('Could not rotate API key.');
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
          uiSlots: [{ slot: pluginSlot, label: `${pluginId} (${pluginSlot})`, iframeUrl: pluginUrl }],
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

  const uninstallPlugin = async (targetPluginId: string) => {
    try {
      const res = await authorizedApiFetch(
        `/v1/ecosystem/plugins/${encodeURIComponent(targetPluginId)}?organizationId=${encodeURIComponent(activeOrgId)}`,
        { method: 'DELETE' },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setPlugins((prev) => prev.filter((p) => p.id !== targetPluginId));
      toast.success(`Uninstalled plugin ${targetPluginId}.`);
    } catch {
      toast.error('Could not uninstall plugin.');
    }
  };

  const dispatchOutbox = async () => {
    setDispatchingOutbox(true);
    try {
      const res = await authorizedApiFetch('/v1/integrations/outbox/dispatch', {
        method: 'POST',
        body: JSON.stringify({ organizationId: activeOrgId, limit: 25 }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        pendingFound: number;
        dispatchedCount: number;
        failedCount: number;
        results?: Array<{ eventId: number; stamped: boolean }>;
      };
      const stampedIds = new Set(
        (json.results ?? []).filter((r) => r.stamped).map((r) => r.eventId),
      );
      if (stampedIds.size > 0) {
        const nowIso = new Date().toISOString();
        setOutboxEvents((prev) =>
          prev.map((evt) => (stampedIds.has(evt.id) ? { ...evt, processedAt: nowIso } : evt)),
        );
      }
      toast.success(
        `Outbox dispatch complete: ${json.dispatchedCount}/${json.pendingFound} stamped (${json.failedCount} failed).`,
      );
    } catch {
      toast.error('Start apps/api on :4000 to dispatch pending outbox events.');
    } finally {
      setDispatchingOutbox(false);
    }
  };

  const handleSaveSeatCap = async () => {
    const parsed = Number.parseInt(seatCapDraft, 10);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100000) {
      toast.error('Seat cap must be a whole number between 1 and 100,000.');
      return;
    }
    if (!isLiveWorkspace) {
      setSeatCap(parsed);
      toast.info('Seat cap persistence is available in live Supabase workspaces.');
      return;
    }
    setSavingSeatCap(true);
    const res = await updateWorkspaceSeatsAction(activeOrgId, parsed, workspaceSlug);
    setSavingSeatCap(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    const nextCap = res.maxSeats ?? parsed;
    setSeatCap(nextCap);
    setSeatCapDraft(String(nextCap));
    toast.success(res.success ?? `Updated seat cap to ${nextCap}.`);
  };

  const handleAllocateSeat = async () => {
    if (!isLiveWorkspace || !seatEmail.trim()) return;
    setAssigningSeat(true);
    const res = await allocateSeatAction({ workspaceSlug, email: seatEmail, role: seatRole });
    setAssigningSeat(false);
    if (res.error) return toast.error(res.error);
    if (res.member) {
      const nextMember = res.member;
      setMembers((prev) => {
        const exists = prev.some((m) => m.userId === nextMember.userId);
        return exists
          ? prev.map((m) => (m.userId === nextMember.userId ? nextMember : m))
          : [...prev, nextMember];
      });
    }
    setSeatEmail('');
    toast.success(res.success ?? 'Seat assigned.');
  };

  const handleMemberRoleChange = async (userId: string, nextRole: string) => {
    if (!isLiveWorkspace) return;
    setBusyMemberId(userId);
    const res = await updateMemberRoleAction({ workspaceSlug, userId, role: nextRole });
    setBusyMemberId(null);
    if (res.error) return toast.error(res.error);
    setMembers((prev) => prev.map((m) => (m.userId === userId ? { ...m, role: nextRole } : m)));
    toast.success(res.success ?? `Updated role to ${nextRole}.`);
  };

  const handleRemoveMember = async (userId: string, email: string) => {
    if (!isLiveWorkspace) return;
    setBusyMemberId(userId);
    const res = await removeMemberAction({ workspaceSlug, userId });
    setBusyMemberId(null);
    if (res.error) return toast.error(res.error);
    setMembers((prev) => prev.filter((m) => m.userId !== userId));
    toast.success(res.success ?? `Removed ${email}.`);
  };

  const visibleMembers = roleFilter === 'all' ? members : members.filter((m) => m.role === roleFilter);
  const pendingOutboxCount = outboxEvents.filter((evt) => !evt.processedAt).length;

  const stripeConnectRecord = findDbConnector('stripe_connect');
  const stripeConnectAccountId =
    connectAccountOverride?.accountId ??
    stripeConnectRecord?.externalRef ??
    (typeof stripeConnectRecord?.config?.accountId === 'string' ? stripeConnectRecord.config.accountId : null);
  const stripeConnectMode =
    connectAccountOverride?.mode ??
    (typeof stripeConnectRecord?.config?.mode === 'string'
      ? stripeConnectRecord.config.mode
      : stripeConnectAccountId?.startsWith('acct_sandbox_')
        ? 'sandbox'
        : stripeConnectAccountId
          ? 'stripe'
          : null);

  const handleOnboardStripeConnect = async () => {
    setOnboardingConnect(true);
    try {
      const res = await authorizedApiFetch('/v1/commerce/connect/onboard', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: activeOrgId,
          workspaceSlug,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        accountId?: string;
        onboardingUrl?: string | null;
        mode?: string;
        message?: string;
      };
      if (!res.ok || !json.accountId) {
        toast.error(json.message ?? `Stripe Connect onboarding failed (HTTP ${res.status}).`);
        return;
      }

      const mode = json.mode ?? 'sandbox';
      setConnectAccountOverride({ accountId: json.accountId, status: 'connected', mode });
      setConnectOnboardingUrl(json.onboardingUrl ?? null);
      setConnectors((prev) => [
        ...prev.filter((item) => item.provider !== 'stripe_connect'),
        {
          id: stripeConnectRecord?.id ?? `local-${activeOrgId}`,
          provider: 'stripe_connect',
          externalRef: json.accountId!,
          config: { accountId: json.accountId, mode, onboardingUrl: json.onboardingUrl ?? null },
          status: 'connected',
          createdAt: stripeConnectRecord?.createdAt ?? new Date().toISOString(),
        },
      ]);

      if (json.onboardingUrl) {
        window.open(json.onboardingUrl, '_blank', 'noopener,noreferrer');
        toast.success(`Generated Stripe Connect Express onboarding link for ${json.accountId}.`);
      } else {
        toast.success(`Connected sandbox Stripe Express account ${json.accountId}.`);
      }
    } catch {
      toast.error('Start apps/api on :4000 to onboard Stripe Connect Express.');
    } finally {
      setOnboardingConnect(false);
    }
  };

  const handleLoadPayouts = async () => {
    setPayoutsLoading(true);
    try {
      const res = await authorizedApiFetch(`/v1/commerce/payouts/${encodeURIComponent(activeOrgId)}`);
      const json = (await res.json().catch(() => ({}))) as {
        connectAccount?: { accountId: string; status: string; mode: string } | null;
        summary?: PayoutSummaryTotals;
        payouts?: VendorPayoutTransferSummary[];
        message?: string;
      };
      if (!res.ok) {
        toast.error(json.message ?? `Failed to load payout ledger (HTTP ${res.status}).`);
        return;
      }
      if (json.connectAccount) {
        setConnectAccountOverride(json.connectAccount);
      }
      setPayoutSummary(
        json.summary ?? {
          totalTransferredCents: 0,
          totalSimulatedCents: 0,
          totalPendingCents: 0,
          totalFailedCents: 0,
        },
      );
      setPayouts(Array.isArray(json.payouts) ? json.payouts : []);
      setPayoutsLoaded(true);
      toast.success('Loaded Stripe Connect payout ledger.');
    } catch {
      toast.error('Start apps/api on :4000 to load organization payout transfers.');
    } finally {
      setPayoutsLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-3">
        <div className="mentori-pastel-card flex flex-col bg-accent-peach/75 p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-accent-warm">
              <AppIcon icon="logos:cloudflare-icon" className="size-5" /> Cloudflare for SaaS
            </div>
            <span
              data-hostname-status={hostnameStatus}
              className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold ${HOSTNAME_STATUS_BADGE[hostnameStatus]}`}
            >
              {hostnameStatus}
            </span>
          </div>
          <h3 className="mt-3 font-display text-lg font-bold">Partner Custom Hostnames</h3>
          <input
            aria-label="Custom workspace hostname"
            value={customHost}
            onChange={(e) => setCustomHost(e.target.value)}
            placeholder={`learn.${workspaceSlug}.edu`}
            className="mt-3 w-full rounded-xl border border-border bg-white/85 px-3 py-2 font-mono text-xs"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={verifyingHost || refreshingHost || clearingHost}
              onClick={handleVerifyHostname}
              className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-60"
            >
              <GlobeIcon weight="duotone" className="size-4" />
              {verifyingHost ? 'Provisioning...' : 'Verify Hostname'}
            </button>
            <button
              type="button"
              disabled={verifyingHost || refreshingHost || clearingHost || !customHost.trim()}
              onClick={handleRefreshHostname}
              className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-border bg-white/85 px-3 text-xs font-bold text-foreground hover:bg-white disabled:opacity-50"
            >
              <ArrowClockwiseIcon className="size-3.5" />
              {refreshingHost ? 'Checking...' : 'Refresh Status'}
            </button>
            <button
              type="button"
              disabled={verifyingHost || refreshingHost || clearingHost || (!customHost.trim() && hostnameStatus === 'unverified')}
              onClick={handleClearHostname}
              className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-border bg-white/85 px-3 text-xs font-bold text-accent-warm hover:bg-white disabled:opacity-50"
            >
              <TrashIcon weight="duotone" className="size-3.5" />
              {clearingHost ? 'Clearing...' : 'Clear'}
            </button>
          </div>
          {(hostnameMeta.cnameTarget || hostnameMeta.dcvTxtName || hostnameMeta.dnsLookup || hostnameMeta.lastError) && (
            <div className="mt-2.5 space-y-1 rounded-lg bg-white/80 p-2.5 font-mono text-[10px] text-foreground">
              <div>
                Mode: {hostnameMeta.cloudflareMode ?? 'db_only'}
                {hostnameMeta.cloudflareStatus ? ` · CF: ${hostnameMeta.cloudflareStatus}` : ''}
                {hostnameMeta.kvSynced ? ' · KV synced' : ''}
              </div>
              {hostnameMeta.cnameTarget && (
                <div className="break-all">
                  CNAME: {customHost || '<hostname>'} → {hostnameMeta.cnameTarget}
                </div>
              )}
              {hostnameMeta.dcvTxtName && (
                <div className="break-all">
                  TXT: {hostnameMeta.dcvTxtName} → {hostnameMeta.dcvTxtValue}
                </div>
              )}
              {hostnameMeta.dnsLookup && (
                <div className="break-all text-muted-ink">
                  DNS:{' '}
                  {hostnameMeta.dnsLookup.cnameRecords.length > 0
                    ? `CNAME [${hostnameMeta.dnsLookup.cnameRecords.join(', ')}]`
                    : hostnameMeta.dnsLookup.aRecords.length > 0
                      ? `A [${hostnameMeta.dnsLookup.aRecords.join(', ')}]`
                      : hostnameMeta.dnsLookup.error || 'No CNAME/A records found yet'}
                </div>
              )}
              {hostnameMeta.lastError && (
                <div className="break-all text-rose-700">Error: {hostnameMeta.lastError}</div>
              )}
            </div>
          )}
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
              aria-label="API Key Name"
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              className="rounded-xl border border-border bg-background px-3 py-2 text-xs"
            />
            <label className="inline-flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2 text-xs text-muted-ink">
              Expires in
              <input
                aria-label="API key expiry in days"
                type="number"
                min={1}
                max={3650}
                value={keyExpiryDays}
                onChange={(e) => setKeyExpiryDays(e.target.value)}
                className="w-14 bg-transparent text-center font-semibold text-foreground outline-none"
              />
              days
            </label>
            <button
              type="button"
              disabled={selectedScopes.length === 0 || !keyName.trim()}
              onClick={mintApiKey}
              className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50"
            >
              Mint Scoped API Key
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">Scopes:</span>
          {API_KEY_SCOPES.map((scope) => {
            const checked = selectedScopes.includes(scope);
            return (
              <label
                key={scope}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
                  checked
                    ? 'border-primary bg-accent-lavender/70 text-primary'
                    : 'border-border bg-background text-muted-ink'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleScope(scope)}
                  className="size-3.5 accent-primary"
                />
                <span>{scope}</span>
              </label>
            );
          })}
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
                  <div className="mt-1 flex flex-wrap gap-1">
                    {k.scopes.map((s) => (
                      <span key={s} className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-ink">
                        {s}
                      </span>
                    ))}
                  </div>
                  <div className="mt-1 text-[10px] text-muted-ink">
                    Expires {new Date(k.expiresAt).toLocaleDateString()} · {k.lastUsedAt ? `used ${new Date(k.lastUsedAt).toLocaleDateString()}` : 'not used yet'}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="rounded-full bg-accent-sage px-2.5 py-0.5 text-[10px] font-bold">{k.scopes.length} scopes</span>
                  <button
                    type="button"
                    aria-label={`Rotate ${k.name}`}
                    onClick={() => rotateKey(k)}
                    className="grid size-7 place-items-center rounded-lg text-primary hover:bg-accent-lavender/60"
                    title="Rotate secret"
                  >
                    <ArrowClockwiseIcon weight="bold" className="size-4" />
                  </button>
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

        {/* Stripe Connect Express Onboarding & Seller Payout Ledger */}
        <div className="mt-4 rounded-xl border border-border bg-surface-muted/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-background">
                <BankIcon weight="duotone" className="size-5 text-primary" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-base font-bold">Stripe Connect Express Onboarding &amp; Payouts</h3>
                  {stripeConnectAccountId ? (
                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-700">
                      {stripeConnectMode === 'sandbox' ? 'Sandbox' : 'Live'} · {stripeConnectAccountId}
                    </span>
                  ) : (
                    <span className="rounded-full bg-background px-2.5 py-0.5 text-[10px] font-bold text-muted-ink">
                      Not onboarded
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-muted-ink">
                  Onboard this workspace as a marketplace seller to receive automated Separate Charges &amp; Transfers payouts.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={onboardingConnect}
                onClick={handleOnboardStripeConnect}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-bold text-primary-foreground disabled:opacity-50"
              >
                <BankIcon weight="duotone" className="size-4" />
                {onboardingConnect
                  ? 'Provisioning...'
                  : stripeConnectAccountId
                    ? 'Refresh Connect Onboarding'
                    : 'Onboard Stripe Connect'}
              </button>
              <button
                type="button"
                disabled={payoutsLoading}
                onClick={handleLoadPayouts}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-bold text-foreground hover:bg-surface disabled:opacity-50"
              >
                <ArrowClockwiseIcon className="size-3.5" />
                {payoutsLoading ? 'Loading...' : payoutsLoaded ? 'Refresh Payouts' : 'Load Payout Ledger'}
              </button>
            </div>
          </div>

          {connectOnboardingUrl && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/25 bg-accent-lavender/45 px-3 py-2 text-xs">
              <span className="font-semibold text-foreground">Stripe Connect Express onboarding link ready:</span>
              <a
                href={connectOnboardingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono font-bold text-primary underline"
              >
                Open Express Onboarding
              </a>
            </div>
          )}

          {payoutsLoaded && payoutSummary && (
            <div className="mt-3 space-y-3 border-t border-border/80 pt-3">
              <div className="grid gap-2 sm:grid-cols-4">
                <div className="rounded-lg bg-background p-2.5 text-xs">
                  <div className="text-[11px] text-muted-ink">Transferred (Live)</div>
                  <div className="mt-0.5 font-display text-base font-bold text-emerald-700">
                    ${(payoutSummary.totalTransferredCents / 100).toFixed(2)}
                  </div>
                </div>
                <div className="rounded-lg bg-background p-2.5 text-xs">
                  <div className="text-[11px] text-muted-ink">Simulated (Sandbox)</div>
                  <div className="mt-0.5 font-display text-base font-bold text-primary">
                    ${(payoutSummary.totalSimulatedCents / 100).toFixed(2)}
                  </div>
                </div>
                <div className="rounded-lg bg-background p-2.5 text-xs">
                  <div className="text-[11px] text-muted-ink">Pending</div>
                  <div className="mt-0.5 font-display text-base font-bold text-amber-700">
                    ${(payoutSummary.totalPendingCents / 100).toFixed(2)}
                  </div>
                </div>
                <div className="rounded-lg bg-background p-2.5 text-xs">
                  <div className="text-[11px] text-muted-ink">Failed</div>
                  <div className="mt-0.5 font-display text-base font-bold text-rose-700">
                    ${(payoutSummary.totalFailedCents / 100).toFixed(2)}
                  </div>
                </div>
              </div>

              {payouts.length === 0 ? (
                <div className="rounded-lg bg-background px-3 py-2 text-xs text-muted-ink">
                  No vendor payout transfers recorded for this workspace yet.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {payouts.map((payout) => (
                    <div
                      key={payout.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-background px-3 py-2 font-mono text-[11px]"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-foreground">Order #{payout.orderId.slice(0, 8)}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            payout.status === 'transferred'
                              ? 'bg-emerald-500/15 text-emerald-700'
                              : payout.status === 'simulated'
                                ? 'bg-accent-lavender text-primary'
                                : payout.status === 'failed'
                                  ? 'bg-rose-500/15 text-rose-700'
                                  : 'bg-amber-500/15 text-amber-800'
                          }`}
                        >
                          {payout.status}
                        </span>
                        {payout.stripeTransferId && (
                          <span className="text-muted-ink">Transfer: {payout.stripeTransferId}</span>
                        )}
                        {!payout.stripeTransferId && payout.stripeAccountId && (
                          <span className="text-muted-ink">Acct: {payout.stripeAccountId}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-muted-ink">{payout.createdAt.slice(0, 19).replace('T', ' ')}</span>
                        <span className="font-bold text-emerald-700">${(payout.amountCents / 100).toFixed(2)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CONNECTORS.map((c) => {
            const dbRecord = findDbConnector(c.dbProvider);
            const envReady = Boolean(envConnectorStatus[c.id]);
            const dbStatus = dbRecord?.status;
            const isConnected = dbStatus === 'connected';
            const isPaused = dbStatus === 'paused';
            const isError = dbStatus === 'error';

            const statusLabel = dbRecord
              ? isConnected
                ? dbRecord.externalRef
                  ? `Connected · ${dbRecord.externalRef}`
                  : 'Connected (DB)'
                : isPaused
                  ? 'Paused (DB)'
                  : 'Error (DB)'
              : envReady
                ? 'Env Ready'
                : 'Not configured';

            const statusColorClass = isError
              ? 'text-red-600'
              : isConnected || envReady
                ? 'text-primary'
                : isPaused
                  ? 'text-accent-warm'
                  : 'text-muted-ink';

            return (
              <div key={c.id} className="flex flex-col justify-between rounded-xl border border-border bg-background p-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2.5 text-sm font-bold">
                      <span className="grid size-8 place-items-center rounded-lg bg-surface-muted">
                        <AppIcon icon={c.icon} className="size-5" />
                      </span>
                      <span>{c.name}</span>
                    </span>
                    {isError ? (
                      <WarningCircleIcon weight="duotone" className="size-4 shrink-0 text-red-600" />
                    ) : isConnected ? (
                      <CheckCircleIcon weight="duotone" className="size-4 shrink-0 text-emerald-600" />
                    ) : envReady && !isPaused ? (
                      <CheckCircleIcon weight="duotone" className="size-4 shrink-0 text-primary" />
                    ) : (
                      <CircleDashedIcon weight="duotone" className="size-4 shrink-0 text-muted-ink/60" />
                    )}
                  </div>
                  <p className="mt-2 text-xs text-muted-ink">{c.role}</p>

                  {editingConnectorId === c.id && (
                    <div className="mt-3 space-y-2 rounded-lg border border-border bg-surface-muted p-2.5 text-xs">
                      <input
                        aria-label={`${c.name} externalRef`}
                        value={connectorRefDraft}
                        onChange={(e) => setConnectorRefDraft(e.target.value)}
                        placeholder={c.refPlaceholder}
                        className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-[11px]"
                      />
                      <input
                        aria-label={`${c.name} webhookUrl`}
                        value={connectorWebhookUrlDraft}
                        onChange={(e) => setConnectorWebhookUrlDraft(e.target.value)}
                        placeholder="Webhook URL (config.webhookUrl)"
                        className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-[11px]"
                      />
                      <input
                        aria-label={`${c.name} apiKey`}
                        type="password"
                        autoComplete="off"
                        value={connectorApiKeyDraft}
                        onChange={(e) => setConnectorApiKeyDraft(e.target.value)}
                        placeholder="API Key / Token (config.apiKey)"
                        className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-[11px]"
                      />
                      <input
                        aria-label={`${c.name} teamId`}
                        value={connectorTeamIdDraft}
                        onChange={(e) => setConnectorTeamIdDraft(e.target.value)}
                        placeholder="Team / Org ID (config.teamId)"
                        className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-[11px]"
                      />
                      <div className="flex items-center gap-2">
                        <select
                          aria-label={`${c.name} status`}
                          value={connectorStatusDraft}
                          onChange={(e) =>
                            setConnectorStatusDraft(e.target.value as 'connected' | 'paused' | 'error')
                          }
                          className="rounded-lg border border-border bg-background px-2 py-1 text-[11px] font-semibold"
                        >
                          <option value="connected">connected</option>
                          <option value="paused">paused</option>
                          <option value="error">error</option>
                        </select>
                        <button
                          type="button"
                          disabled={savingConnector}
                          onClick={() => saveConnectorConfig(c)}
                          className="rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-primary-foreground disabled:opacity-50"
                        >
                          {savingConnector ? 'Saving...' : 'Save'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
                  <span className={`truncate text-[11px] font-bold ${statusColorClass}`}>{statusLabel}</span>
                  <div className="flex items-center gap-1.5">
                    {c.id === 'svix' && (
                      <button
                        type="button"
                        onClick={openSvixPortal}
                        className="rounded-lg bg-surface-muted px-2 py-1 text-[11px] font-bold text-foreground hover:bg-accent-lavender"
                      >
                        Portal
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openConnectorEditor(c)}
                      className="rounded-lg bg-surface-muted px-2 py-1 text-[11px] font-bold text-muted-ink hover:text-foreground"
                    >
                      {editingConnectorId === c.id ? 'Close' : 'Configure'}
                    </button>
                    <button
                      type="button"
                      onClick={() => runConnectorAction(c.id)}
                      className="rounded-lg bg-surface-muted px-2.5 py-1 text-[11px] font-bold text-foreground hover:bg-accent-lavender"
                    >
                      {c.actionLabel}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {connectorPreview && (
          <pre className="mt-4 max-h-48 overflow-auto rounded-xl border border-border bg-[#22192f] p-3 font-mono text-[11px] text-[#f6f1fc]">
            {connectorPreview}
          </pre>
        )}

        <div className="mt-4 space-y-3">
          <PluginSlotRenderer
            slot="admin.integrations.card"
            plugins={plugins}
            workspaceSlug={workspaceSlug}
            organizationId={activeOrgId}
            userRole={currentUserRole}
          />
          <PluginSlotRenderer
            slot="admin.analytics.tab"
            plugins={plugins}
            workspaceSlug={workspaceSlug}
            organizationId={activeOrgId}
            userRole={currentUserRole}
          />
        </div>
      </section>

      {/* Sandboxed Plugin Installer + Outbox + Live RBAC & Seat Allocation */}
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
            <select
              aria-label="Plugin UI Slot"
              value={pluginSlot}
              onChange={(e) => setPluginSlot(e.target.value as PluginUiSlot)}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs"
            >
              {PluginUiSlotSchema.options.map((slotOption) => (
                <option key={slotOption} value={slotOption}>
                  {slotOption}
                </option>
              ))}
            </select>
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
                <div key={p.id} className="flex items-center justify-between gap-2 rounded-xl bg-surface-muted px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold">{p.id} · v{p.version}</div>
                    <div className="truncate font-mono text-[10px] text-muted-ink">{p.uiSlots[0]?.iframeUrl}</div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Uninstall ${p.id}`}
                    onClick={() => uninstallPlugin(p.id)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-[11px] font-bold text-accent-warm hover:bg-accent-peach/40"
                  >
                    <TrashIcon weight="duotone" className="size-3.5" />
                    Uninstall
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="mt-5 border-t border-border pt-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wider text-muted-ink">
                Transactional Postgres Outbox ({pendingOutboxCount} pending / {outboxEvents.length} recent)
              </div>
              <button
                type="button"
                disabled={dispatchingOutbox}
                onClick={dispatchOutbox}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-primary-foreground disabled:opacity-50"
              >
                <PaperPlaneTiltIcon weight="duotone" className="size-3.5" />
                {dispatchingOutbox ? 'Dispatching...' : 'Dispatch Pending Outbox'}
              </button>
            </div>
            {outboxEvents.length === 0 ? (
              <div className="rounded-lg bg-surface px-3 py-2 text-[11px] text-muted-ink">
                No outbox events recorded yet for this workspace.
              </div>
            ) : (
              <div className="space-y-1 text-[11px]">
                {outboxEvents.map((evt) => (
                  <div key={evt.id} className="flex items-center justify-between gap-2 rounded bg-surface px-2.5 py-1.5 font-mono">
                    <span className="truncate">#{evt.id} · {evt.eventType}</span>
                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          evt.processedAt
                            ? 'bg-accent-sage text-foreground'
                            : 'bg-accent-peach text-accent-warm'
                        }`}
                      >
                        {evt.processedAt ? 'Dispatched' : 'Pending'}
                      </span>
                      <span className="text-muted-ink">{evt.createdAt.slice(0, 19).replace('T', ' ')}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="glass-card p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UsersThreeIcon weight="duotone" className="size-5 text-primary" />
              <h2 className="font-display text-xl font-bold">
                7-Role RBAC ({members.length}/{seatCap} seats)
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 rounded-lg border border-border bg-surface-muted px-2 py-1 text-xs">
                <span className="font-semibold text-muted-ink">Seat Cap (maxSeats)</span>
                <input
                  aria-label="Seat Cap (maxSeats)"
                  type="number"
                  min={1}
                  max={100000}
                  value={seatCapDraft}
                  onChange={(e) => setSeatCapDraft(e.target.value)}
                  className="w-20 rounded border border-border bg-background px-2 py-0.5 font-mono text-xs"
                />
                <button
                  type="button"
                  disabled={savingSeatCap}
                  onClick={handleSaveSeatCap}
                  className="rounded bg-primary px-2 py-0.5 text-[11px] font-bold text-primary-foreground disabled:opacity-50"
                >
                  {savingSeatCap ? 'Saving...' : 'Save'}
                </button>
              </div>
              <select
                aria-label="Filter members by role"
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
          </div>

          {isLiveWorkspace && (
            <div className="mt-3 flex flex-wrap gap-2 rounded-xl border border-border bg-surface-muted p-3">
              <input
                aria-label="Member email for seat allocation"
                value={seatEmail}
                onChange={(e) => setSeatEmail(e.target.value)}
                placeholder="user@example.com (invites if unregistered)"
                className="min-w-[180px] flex-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs"
              />
              <select
                aria-label="Seat role"
                value={seatRole}
                onChange={(e) => setSeatRole(e.target.value)}
                className="rounded-lg border border-border bg-background px-2 py-1.5 text-xs font-semibold"
              >
                {ASSIGNABLE_ROLES.map((roleOption) => (
                  <option key={roleOption} value={roleOption}>
                    {roleOption}
                  </option>
                ))}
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
              <div key={`${m.userId}-${m.role}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-semibold">{m.email}</div>
                  <div className="text-[10px] text-muted-ink">{m.status}</div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {isLiveWorkspace && m.role !== 'owner' ? (
                    <>
                      <select
                        aria-label={`Role for ${m.email}`}
                        disabled={busyMemberId === m.userId}
                        value={m.role}
                        onChange={(e) => handleMemberRoleChange(m.userId, e.target.value)}
                        className="rounded-lg border border-border bg-surface-muted px-2 py-1 font-mono text-[11px] font-semibold"
                      >
                        {ASSIGNABLE_ROLES.map((roleOption) => (
                          <option
                            key={roleOption}
                            value={roleOption}
                            disabled={
                              (roleOption === 'admin' || roleOption === 'partner_admin') &&
                              currentUserRole !== 'owner'
                            }
                          >
                            {roleOption}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={busyMemberId === m.userId}
                        aria-label={`Remove ${m.email}`}
                        onClick={() => handleRemoveMember(m.userId, m.email)}
                        className="grid size-7 place-items-center rounded-lg text-accent-warm hover:bg-accent-peach/50 disabled:opacity-50"
                      >
                        <TrashIcon weight="duotone" className="size-4" />
                      </button>
                    </>
                  ) : (
                    <span className="rounded-full bg-accent-lavender px-2.5 py-0.5 font-mono text-[10px] font-bold text-primary">
                      {m.role}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <AdminEnterpriseToolsCard organizationId={organizationId} workspaceSlug={workspaceSlug} />
    </div>
  );
}
