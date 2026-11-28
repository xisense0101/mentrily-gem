'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import type { ProctoringTier } from '@mentrily/contracts';
import { authorizedApiFetch, getSupabaseBrowserClient } from '@/lib/supabase/browser';

export type TransportPreference = 'hybrid_auto' | 'supabase_realtime' | 'go_ws';
export type ActiveTransportEngine = 'disconnected' | 'connecting' | 'supabase_realtime' | 'go_ws_backup';

export interface PresenceParticipant {
  key: string;
  role: string;
  tier: string;
  warningCount: number;
  onlineAt: string;
}

export interface BroadcastSignalPayload {
  signalSource: string;
  eventType: string;
  severity: 'info' | 'warning' | 'critical';
  tier: ProctoringTier;
  senderRole: string;
  timestamp: string;
}

function resolveTicketRole(userRole: string): 'member' | 'proctor' | 'hr_interviewer' {
  if (userRole === 'hr_interviewer') return 'hr_interviewer';
  if (['owner', 'partner_admin', 'admin', 'instructor', 'proctor'].includes(userRole)) {
    return 'proctor';
  }
  return 'member';
}

export function useProctoringTransport(options: {
  sessionId: string;
  organizationId?: string;
  tier: ProctoringTier;
  userId?: string;
  userRole?: string;
  warningCount: number;
}) {
  const { sessionId, organizationId, tier, userId, userRole = 'member', warningCount } = options;
  const [preference, setPreference] = useState<TransportPreference>('hybrid_auto');
  const [activeEngine, setActiveEngine] = useState<ActiveTransportEngine>('disconnected');
  const [presenceList, setPresenceList] = useState<PresenceParticipant[]>([]);
  const [logs, setLogs] = useState<string[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const rtRef = useRef<RealtimeChannel | null>(null);

  const pushLog = useCallback((entry: string) => {
    const stamp = new Date().toLocaleTimeString();
    setLogs((prev) => [`[${stamp}] ${entry}`, ...prev.slice(0, 9)]);
  }, []);

  const teardown = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    if (rtRef.current) {
      const supabase = getSupabaseBrowserClient();
      if (supabase) {
        void supabase.removeChannel(rtRef.current);
      }
      rtRef.current = null;
    }
    setPresenceList([]);
    setActiveEngine('disconnected');
  }, []);

  useEffect(() => teardown, [teardown]);

  const connectGoBackup = useCallback(
    async (reason?: string) => {
      wsRef.current?.close();
      setActiveEngine('connecting');
      if (reason) pushLog(`Failing over to Go WS backup (${reason})...`);
      try {
        const res = await authorizedApiFetch('/v1/proctoring/tickets', {
          method: 'POST',
          body: JSON.stringify({
            sessionId,
            ...(organizationId ? { organizationId } : {}),
            role: resolveTicketRole(userRole),
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const { wsUrl, token } = (await res.json()) as { wsUrl: string; token: string };
        const ws = new WebSocket(`${wsUrl}?token=${encodeURIComponent(token)}`);
        wsRef.current = ws;

        ws.onopen = () => {
          setActiveEngine('go_ws_backup');
          pushLog(`Connected to Go WS backup gateway (${wsUrl})`);
        };
        ws.onmessage = (evt) => {
          pushLog(`Go WS <= ${String(evt.data)}`);
        };
        ws.onerror = () => {
          setActiveEngine('disconnected');
          pushLog('Go WS backup unavailable on :4100');
        };
        ws.onclose = () => {
          setActiveEngine((curr) => (curr === 'go_ws_backup' ? 'disconnected' : curr));
        };
        return true;
      } catch {
        setActiveEngine('disconnected');
        pushLog('Go WS backup handshake failed — start apps/api (:4000) and Go WS (:4100).');
        return false;
      }
    },
    [organizationId, pushLog, sessionId, userRole],
  );

  const connect = useCallback(
    async (overridePref?: TransportPreference) => {
      const mode = overridePref ?? preference;
      teardown();

      const supabase = getSupabaseBrowserClient();
      const shouldTryRealtime = mode !== 'go_ws' && Boolean(supabase && userId);

      if (!shouldTryRealtime) {
        if (mode === 'supabase_realtime') {
          pushLog('Supabase Realtime Broadcast requires an active signed-in Supabase session.');
          return;
        }
        await connectGoBackup('selected Go WS');
        return;
      }

      setActiveEngine('connecting');
      const topic = `proctor:room:${sessionId}`;
      const channel = supabase!.channel(topic, {
        config: {
          broadcast: { self: true },
          presence: { key: userId ?? `anon-${sessionId.slice(0, 6)}` },
        },
      });
      rtRef.current = channel;

      channel
        .on('broadcast', { event: 'proctor_signal' }, ({ payload }) => {
          const p = payload as Partial<BroadcastSignalPayload>;
          pushLog(`Realtime Broadcast <= ${p.signalSource ?? 'SDK'}:${p.eventType ?? 'SIGNAL'} [${p.severity ?? 'info'}]`);
        })
        .on('presence', { event: 'sync' }, () => {
          const state = channel.presenceState<PresenceParticipant>();
          const participants: PresenceParticipant[] = [];
          for (const [key, items] of Object.entries(state)) {
            const first = Array.isArray(items) && items[0] ? items[0] : null;
            if (first) {
              participants.push({
                key,
                role: first.role ?? 'member',
                tier: first.tier ?? tier,
                warningCount: Number(first.warningCount ?? 0),
                onlineAt: first.onlineAt ?? '',
              });
            }
          }
          setPresenceList(participants);
        });

      channel.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          setActiveEngine('supabase_realtime');
          pushLog(`Connected to Supabase Realtime Broadcast + Presence (${topic})`);
          await channel.track({
            key: userId ?? 'candidate',
            role: userRole,
            tier,
            warningCount,
            onlineAt: new Date().toISOString(),
          });
          return;
        }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          pushLog(`Supabase Realtime returned ${status}.`);
          if (mode === 'hybrid_auto') {
            await supabase!.removeChannel(channel);
            rtRef.current = null;
            await connectGoBackup(`Realtime ${status}`);
          } else {
            setActiveEngine('disconnected');
          }
        }
      });
    },
    [connectGoBackup, preference, pushLog, sessionId, teardown, tier, userId, userRole, warningCount],
  );

  const broadcastSignal = useCallback(
    async (payload: BroadcastSignalPayload) => {
      if (activeEngine === 'supabase_realtime' && rtRef.current) {
        const sendRes = await rtRef.current.send({
          type: 'broadcast',
          event: 'proctor_signal',
          payload,
        });
        if (sendRes !== 'ok' && preference === 'hybrid_auto') {
          await connectGoBackup(`Broadcast result: ${sendRes}`);
        }
      }
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'signal', ...payload }));
      }
    },
    [activeEngine, connectGoBackup, preference],
  );

  return useMemo(
    () => ({
      preference,
      setPreference,
      activeEngine,
      presenceList,
      logs,
      pushLog,
      connect,
      disconnect: teardown,
      broadcastSignal,
    }),
    [activeEngine, broadcastSignal, connect, logs, preference, presenceList, pushLog, teardown],
  );
}
