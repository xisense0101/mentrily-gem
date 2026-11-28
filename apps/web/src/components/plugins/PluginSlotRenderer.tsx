'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type PluginManifest, PluginUiSlotSchema } from '@mentrily/contracts';
import { ArrowClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowClockwise';
import { ArrowSquareOutIcon } from '@phosphor-icons/react/dist/ssr/ArrowSquareOut';
import { PuzzlePieceIcon } from '@phosphor-icons/react/dist/ssr/PuzzlePiece';
import { toast } from 'sonner';
import { authorizedApiFetch, getSupabaseBrowserClient } from '@/lib/supabase/browser';

export type PluginUiSlot = PluginManifest['uiSlots'][number]['slot'];

export type PluginHostMessage = {
  channel: 'mentrily-plugin-v1';
  type: 'mentrily:host:context';
  payload: {
    workspaceSlug: string;
    organizationId: string;
    slot: PluginUiSlot;
    pluginId: string;
    scopes: string[];
    courseId?: string;
    unitId?: string;
    userRole?: string;
  };
};

export type PluginChildMessage =
  | {
      channel: 'mentrily-plugin-v1';
      type: 'mentrily:plugin:ready';
    }
  | {
      channel: 'mentrily-plugin-v1';
      type: 'mentrily:plugin:resize';
      height: number;
    }
  | {
      channel: 'mentrily-plugin-v1';
      type: 'mentrily:plugin:toast';
      level?: 'info' | 'success' | 'error';
      message: string;
    };

export interface PluginSlotSummary {
  id: string;
  name: string;
  version: string;
  scopes: string[];
  uiSlots: Array<{ slot: string; label: string; iframeUrl: string }>;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDSHAKE_TIMEOUT_MS = 4000;

const BLOCKED_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '::1',
  '169.254.169.254',
  'metadata.google.internal',
]);

function isSafePluginIframeUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (BLOCKED_HOSTS.has(host) || host.endsWith('.local') || host.endsWith('.internal')) return false;
    if (/^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

function SandboxedPluginFrame({
  plugin,
  slotEntry,
  workspaceSlug,
  organizationId,
  courseId,
  unitId,
  userRole,
}: {
  plugin: PluginSlotSummary;
  slotEntry: { slot: PluginUiSlot; label: string; iframeUrl: string };
  workspaceSlug: string;
  organizationId: string;
  courseId?: string;
  unitId?: string;
  userRole?: string;
}) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [frameHeight, setFrameHeight] = useState(180);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [bridgeReady, setBridgeReady] = useState(false);
  const [handshakeTimedOut, setHandshakeTimedOut] = useState(false);
  const [retryToken, setRetryToken] = useState(0);

  const safeUrl = isSafePluginIframeUrl(slotEntry.iframeUrl);

  const sendContext = useCallback(() => {
    const targetWindow = iframeRef.current?.contentWindow;
    if (!targetWindow || !safeUrl) return;
    const msg: PluginHostMessage = {
      channel: 'mentrily-plugin-v1',
      type: 'mentrily:host:context',
      payload: {
        workspaceSlug,
        organizationId,
        slot: slotEntry.slot,
        pluginId: plugin.id,
        scopes: plugin.scopes,
        ...(courseId ? { courseId } : {}),
        ...(unitId ? { unitId } : {}),
        ...(userRole ? { userRole } : {}),
      },
    };
    // sandbox="allow-scripts" without allow-same-origin assigns an opaque 'null' origin to the iframe,
    // so event.source matching + '*' targetOrigin with non-secret context is required for delivery.
    targetWindow.postMessage(msg, '*');
  }, [courseId, organizationId, plugin.id, plugin.scopes, safeUrl, slotEntry.slot, unitId, userRole, workspaceSlug]);

  useEffect(() => {
    setIframeLoaded(false);
    setBridgeReady(false);
    setHandshakeTimedOut(false);
  }, [slotEntry.iframeUrl]);

  useEffect(() => {
    if (!safeUrl) return;

    const handleMessage = (event: MessageEvent<unknown>) => {
      if (event.source !== iframeRef.current?.contentWindow) {
        return;
      }
      if (!event.data || typeof event.data !== 'object') {
        return;
      }
      const data = event.data as Partial<PluginChildMessage>;
      if (data.channel !== 'mentrily-plugin-v1' || typeof data.type !== 'string') {
        return;
      }

      if (data.type === 'mentrily:plugin:ready') {
        setBridgeReady(true);
        setHandshakeTimedOut(false);
        sendContext();
      } else if (data.type === 'mentrily:plugin:resize' && typeof data.height === 'number' && Number.isFinite(data.height)) {
        const clamped = Math.max(120, Math.min(640, Math.round(data.height)));
        setFrameHeight(clamped);
      } else if (data.type === 'mentrily:plugin:toast' && typeof data.message === 'string') {
        const cleanMessage = data.message.trim().slice(0, 160);
        if (!cleanMessage) return;
        if (data.level === 'error') {
          toast.error(`${plugin.name}: ${cleanMessage}`);
        } else if (data.level === 'success') {
          toast.success(`${plugin.name}: ${cleanMessage}`);
        } else {
          toast.info(`${plugin.name}: ${cleanMessage}`);
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [plugin.name, safeUrl, sendContext]);

  useEffect(() => {
    if (!safeUrl || (!iframeLoaded && !bridgeReady)) return;
    sendContext();
  }, [bridgeReady, iframeLoaded, safeUrl, sendContext]);

  useEffect(() => {
    if (!safeUrl || bridgeReady) return;
    const delayMs = iframeLoaded ? HANDSHAKE_TIMEOUT_MS : HANDSHAKE_TIMEOUT_MS * 2;
    const timer = window.setTimeout(() => {
      setHandshakeTimedOut(true);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [bridgeReady, iframeLoaded, retryToken, safeUrl]);

  const handleIframeLoad = () => {
    setIframeLoaded(true);
    sendContext();
  };

  const handleRetrySync = () => {
    setHandshakeTimedOut(false);
    setRetryToken((prev) => prev + 1);
    sendContext();
  };

  if (!safeUrl) {
    return (
      <div className="rounded-xl border border-accent-warm/40 bg-accent-peach/30 px-3 py-2 text-xs text-accent-warm">
        Blocked unsafe plugin iframe URL for <span className="font-mono font-semibold">{plugin.id}</span>.
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-background">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-muted px-3 py-2 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <PuzzlePieceIcon weight="duotone" className="size-4 shrink-0 text-primary" />
          <span className="truncate font-bold">{slotEntry.label}</span>
          <span className="rounded-full bg-accent-lavender px-2 py-0.5 font-mono text-[10px] font-semibold text-primary">
            {plugin.id} · v{plugin.version}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-[10px] font-semibold text-muted-ink">
            {bridgeReady
              ? 'Bridge Ready'
              : handshakeTimedOut
                ? 'Awaiting Handshake'
                : 'sandbox="allow-scripts"'}
          </span>
          <a
            href={slotEntry.iframeUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open ${slotEntry.label} in new tab`}
            className="text-muted-ink hover:text-foreground"
          >
            <ArrowSquareOutIcon weight="duotone" className="size-3.5" />
          </a>
        </div>
      </div>
      {!bridgeReady && handshakeTimedOut && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-muted/60 px-3 py-1.5 text-[11px] text-muted-ink">
          <span>
            Host context dispatched; awaiting <code className="font-mono">mentrily:plugin:ready</code> from plugin.
          </span>
          <button
            type="button"
            onClick={handleRetrySync}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[10px] font-bold text-foreground hover:border-primary"
          >
            <ArrowClockwiseIcon className="size-3" />
            Retry sync
          </button>
        </div>
      )}
      <iframe
        ref={iframeRef}
        src={slotEntry.iframeUrl}
        title={`${plugin.name} - ${slotEntry.label}`}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        loading="lazy"
        onLoad={handleIframeLoad}
        style={{ height: `${frameHeight}px` }}
        className="w-full border-0 bg-white"
      />
    </div>
  );
}

export function PluginSlotRenderer({
  slot,
  plugins,
  workspaceSlug = '',
  organizationId = '',
  courseId,
  unitId,
  userRole,
  skipFetch = false,
}: {
  slot: PluginUiSlot;
  plugins?: PluginSlotSummary[];
  workspaceSlug?: string;
  organizationId?: string;
  courseId?: string;
  unitId?: string;
  userRole?: string;
  skipFetch?: boolean;
}) {
  const validSlot = PluginUiSlotSchema.safeParse(slot);
  const [fetchedPlugins, setFetchedPlugins] = useState<PluginSlotSummary[]>([]);
  const [resolvedOrgId, setResolvedOrgId] = useState(organizationId);

  useEffect(() => {
    setResolvedOrgId(organizationId);
  }, [organizationId]);

  useEffect(() => {
    if (plugins !== undefined || skipFetch) return;
    if (!organizationId && (!workspaceSlug || workspaceSlug === 'demo')) return;

    let active = true;
    void (async () => {
      try {
        let targetOrgId = organizationId;
        const supabase = getSupabaseBrowserClient();

        if (!targetOrgId && supabase && workspaceSlug) {
          const { data: orgRow } = await supabase
            .from('organizations')
            .select('id')
            .eq('slug', workspaceSlug)
            .maybeSingle();
          if (orgRow?.id && typeof orgRow.id === 'string') {
            targetOrgId = orgRow.id;
          } else if (courseId && UUID_PATTERN.test(courseId)) {
            const { data: courseRow } = await supabase
              .from('courses')
              .select('organization_id')
              .eq('id', courseId)
              .maybeSingle();
            if (courseRow?.organization_id && typeof courseRow.organization_id === 'string') {
              targetOrgId = courseRow.organization_id;
            }
          }
        }

        if (!active || !targetOrgId) return;
        setResolvedOrgId(targetOrgId);

        let loaded: PluginSlotSummary[] | null = null;
        try {
          const res = await authorizedApiFetch(
            `/v1/ecosystem/plugins?organizationId=${encodeURIComponent(targetOrgId)}`,
          );
          if (res.ok) {
            const json = (await res.json()) as { plugins?: unknown };
            if (Array.isArray(json.plugins)) {
              loaded = json.plugins.filter(
                (item): item is PluginSlotSummary =>
                  Boolean(item) && typeof item === 'object' && typeof (item as PluginSlotSummary).id === 'string',
              );
            }
          }
        } catch {
          // API server optional in web-only mode; fall back to RLS-scoped DB query below.
        }

        if (loaded === null && supabase) {
          const { data: dbPlugins } = await supabase
            .from('workspace_plugins')
            .select('manifest')
            .eq('organization_id', targetOrgId)
            .eq('enabled', true);
          if (Array.isArray(dbPlugins)) {
            loaded = dbPlugins
              .map((row) => (row as { manifest?: unknown }).manifest as PluginSlotSummary | undefined)
              .filter((m): m is PluginSlotSummary => Boolean(m && typeof m.id === 'string'));
          }
        }

        if (active && loaded) {
          setFetchedPlugins(loaded);
        }
      } catch {
        // Non-fatal plugin hydration failure
      }
    })();

    return () => {
      active = false;
    };
  }, [courseId, organizationId, plugins, skipFetch, workspaceSlug]);

  const activePlugins = plugins ?? fetchedPlugins;
  const effectiveOrgId = organizationId || resolvedOrgId;

  const matchingEntries = useMemo(() => {
    if (!validSlot.success) return [];
    const entries: Array<{
      key: string;
      plugin: PluginSlotSummary;
      slotEntry: { slot: PluginUiSlot; label: string; iframeUrl: string };
    }> = [];

    for (const plugin of activePlugins) {
      for (const uiSlot of plugin.uiSlots ?? []) {
        if (uiSlot.slot === validSlot.data) {
          entries.push({
            key: `${plugin.id}:${uiSlot.slot}:${uiSlot.label}`,
            plugin,
            slotEntry: {
              slot: validSlot.data,
              label: uiSlot.label,
              iframeUrl: uiSlot.iframeUrl,
            },
          });
        }
      }
    }
    return entries;
  }, [activePlugins, validSlot]);

  if (!validSlot.success || matchingEntries.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3" data-plugin-slot={validSlot.data}>
      {matchingEntries.map((entry) => (
        <SandboxedPluginFrame
          key={entry.key}
          plugin={entry.plugin}
          slotEntry={entry.slotEntry}
          workspaceSlug={workspaceSlug}
          organizationId={effectiveOrgId}
          courseId={courseId}
          unitId={unitId}
          userRole={userRole}
        />
      ))}
    </div>
  );
}
