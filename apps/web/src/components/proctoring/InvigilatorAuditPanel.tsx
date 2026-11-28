'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowsClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowsClockwise';
import { ClipboardTextIcon } from '@phosphor-icons/react/dist/ssr/ClipboardText';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { WarningIcon } from '@phosphor-icons/react/dist/ssr/Warning';
import { HrLiveCameraMonitor } from '@/components/exam/HrLiveCameraMonitor';
import { authorizedApiFetch, getSupabaseBrowserClient } from '@/lib/supabase/browser';

interface AuditSessionSummary {
  id: string;
  status: string;
  warningCount: number;
  maxWarnings: number;
  title?: string;
  tier?: string;
  startedAt?: string | null;
  endedAt?: string | null;
}

interface OrgSessionOption {
  id: string;
  status: string;
  warning_count: number;
  started_at: string | null;
  ended_at: string | null;
  user_id: string;
  title?: string;
  tier?: string;
}

interface AuditTimelineEvent {
  id: string;
  signal_source: string;
  event_type: string;
  severity: string;
  created_at: string;
  metadata?: Record<string, unknown>;
}

const DEFAULT_ORG_ID = '10000000-0000-4000-8000-000000000001';

export function InvigilatorAuditPanel({
  organizationId,
  activeSessionId,
  userRole,
  defaultLivekitRoomId,
}: {
  organizationId?: string;
  activeSessionId: string;
  userRole: string;
  defaultLivekitRoomId?: string;
}) {
  const [targetSessionId, setTargetSessionId] = useState(activeSessionId);
  const [resolvedRoomId, setResolvedRoomId] = useState<string | undefined>(defaultLivekitRoomId);
  const [sessions, setSessions] = useState<OrgSessionOption[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [loading, setLoading] = useState(false);
  const [terminating, setTerminating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [sessionSummary, setSessionSummary] = useState<AuditSessionSummary | null>(null);
  const [events, setEvents] = useState<AuditTimelineEvent[]>([]);

  useEffect(() => {
    setTargetSessionId(activeSessionId);
  }, [activeSessionId]);

  const targetOrgId = organizationId ?? DEFAULT_ORG_ID;

  const fetchSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const res = await authorizedApiFetch(`/v1/proctoring/sessions/${encodeURIComponent(targetOrgId)}`);
      if (!res.ok) {
        return;
      }
      const data = (await res.json()) as {
        persisted?: boolean;
        sessions?: OrgSessionOption[];
      };
      if (Array.isArray(data.sessions)) {
        setSessions(data.sessions);
      }
    } catch {
      // Non-fatal: manual session ID input remains available
    } finally {
      setLoadingSessions(false);
    }
  }, [targetOrgId]);

  const fetchAudit = useCallback(
    async (sessionIdToLoad = targetSessionId) => {
      if (!sessionIdToLoad.trim()) return;
      setLoading(true);
      setError(null);
      try {
        const res = await authorizedApiFetch(
          `/v1/proctoring/audit/${encodeURIComponent(targetOrgId)}/${encodeURIComponent(sessionIdToLoad.trim())}`,
        );
        if (res.status === 403 || res.status === 401) {
          setError('Staff, instructor, proctor, or HR interviewer role is required to inspect organization audit logs.');
          setSessionSummary(null);
          setEvents([]);
          return;
        }
        if (!res.ok) {
          throw new Error(`Audit endpoint returned HTTP ${res.status}`);
        }
        const data = (await res.json()) as {
          persisted?: boolean;
          session?: AuditSessionSummary | null;
          events?: AuditTimelineEvent[];
        };
        setPersisted(Boolean(data.persisted));
        setSessionSummary(data.session ?? null);
        setEvents(Array.isArray(data.events) ? data.events : []);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Unable to fetch invigilator audit trail.');
      } finally {
        setLoading(false);
      }
    },
    [targetOrgId, targetSessionId],
  );

  const handleTerminateSession = async () => {
    const idToTerminate = sessionSummary?.id ?? targetSessionId.trim();
    if (!idToTerminate) return;
    setTerminating(true);
    setError(null);
    setStatusNotice(null);
    try {
      const res = await authorizedApiFetch(
        `/v1/proctoring/sessions/${encodeURIComponent(idToTerminate)}/terminate`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: 'Terminated remotely via Invigilator Audit Console' }),
        },
      );
      if (res.status === 403 || res.status === 401) {
        setError('Staff, proctor, or manager role is required to remotely terminate a proctoring session.');
        return;
      }
      if (!res.ok) {
        throw new Error(`Terminate endpoint returned HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        terminated?: boolean;
        status?: string;
        endedAt?: string | null;
      };
      setStatusNotice(
        data.terminated
          ? `Session ${idToTerminate.slice(0, 8)}… remotely terminated and outbox event recorded.`
          : `Session ${idToTerminate.slice(0, 8)}… status is ${data.status ?? 'closed'}.`,
      );
      await Promise.all([fetchSessions(), fetchAudit(idToTerminate)]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to terminate proctoring session.');
    } finally {
      setTerminating(false);
    }
  };

  useEffect(() => {
    void fetchSessions();
  }, [fetchSessions]);

  useEffect(() => {
    void fetchAudit(activeSessionId);
  }, [activeSessionId, fetchAudit]);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !/^[0-9a-f-]{36}$/i.test(targetSessionId)) return;
    let cancelled = false;
    void supabase
      .from('proctoring_sessions')
      .select('assessments(livekit_room_id, exam_mode)')
      .eq('id', targetSessionId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return;
        const meta =
          data.assessments && !Array.isArray(data.assessments) && typeof data.assessments === 'object'
            ? (data.assessments as { livekit_room_id?: string | null; exam_mode?: string })
            : null;
        if (typeof meta?.livekit_room_id === 'string' && meta.livekit_room_id.trim()) {
          setResolvedRoomId(meta.livekit_room_id.trim());
        }
      });
    return () => {
      cancelled = true;
    };
  }, [targetSessionId]);

  const hasCurrentInList = sessions.some((s) => s.id === targetSessionId);

  return (
    <section className="glass-card space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-primary">
            <ClipboardTextIcon weight="duotone" className="size-4" />
            Invigilator Audit Trail (Role: {userRole})
          </div>
          <p className="mt-1 text-xs text-muted-ink">
            Queries <code className="font-mono">GET /v1/proctoring/sessions/{targetOrgId.slice(0, 8)}…</code> &amp;{' '}
            <code className="font-mono">GET /v1/proctoring/audit/…</code> for persisted session state and event timeline.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select exam session"
            value={targetSessionId}
            disabled={loadingSessions && sessions.length === 0}
            onChange={(e) => {
              const nextId = e.target.value;
              setTargetSessionId(nextId);
              setStatusNotice(null);
              void fetchAudit(nextId);
            }}
            className="max-w-xs rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-semibold"
          >
            {!hasCurrentInList && targetSessionId && (
              <option value={targetSessionId}>
                Current ({targetSessionId.slice(0, 8)}…)
              </option>
            )}
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.status.toUpperCase()} · {s.title ?? s.id.slice(0, 8)} ({s.warning_count}w) ·{' '}
                {s.started_at ? new Date(s.started_at).toLocaleTimeString() : s.user_id.slice(0, 6)}
              </option>
            ))}
          </select>
          <input
            aria-label="Audit session ID"
            value={targetSessionId}
            onChange={(e) => setTargetSessionId(e.target.value)}
            placeholder="Session UUID"
            className="w-56 rounded-xl border border-border bg-background px-3 py-1.5 font-mono text-xs"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              void fetchSessions();
              void fetchAudit(targetSessionId);
            }}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-bold text-primary-foreground disabled:opacity-60"
          >
            <ArrowsClockwiseIcon className="size-3.5" />
            {loading ? 'Loading…' : 'Refresh Audit'}
          </button>
          {sessionSummary?.status === 'active' && (
            <button
              type="button"
              disabled={terminating}
              onClick={() => void handleTerminateSession()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-xs font-bold text-white transition hover:bg-rose-700 disabled:opacity-60"
            >
              <WarningIcon weight="duotone" className="size-3.5" />
              {terminating ? 'Terminating…' : 'Remote Terminate Session'}
            </button>
          )}
        </div>
      </div>

      {statusNotice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-accent-sage/50 px-4 py-3 text-xs font-semibold text-foreground">
          <ShieldCheckIcon weight="duotone" className="size-4 shrink-0 text-emerald-700" />
          <span>{statusNotice}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-accent-peach/50 px-4 py-3 text-xs font-semibold text-accent-warm">
          <WarningIcon weight="duotone" className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {sessionSummary ? (
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="rounded-xl bg-surface-muted p-3 text-xs">
            <div className="text-muted-ink">Persisted Status</div>
            <div className="mt-1 inline-flex items-center gap-1.5 font-bold uppercase text-foreground">
              <ShieldCheckIcon weight="duotone" className="size-4 text-primary" />
              {sessionSummary.status}
            </div>
          </div>
          <div className="rounded-xl bg-surface-muted p-3 text-xs">
            <div className="text-muted-ink">Warning Count</div>
            <div className="mt-1 font-mono font-bold text-foreground">
              {sessionSummary.warningCount} / {sessionSummary.maxWarnings}
            </div>
          </div>
          <div className="rounded-xl bg-surface-muted p-3 text-xs">
            <div className="text-muted-ink">Assessment &amp; Tier</div>
            <div className="mt-1 font-bold text-primary">
              {sessionSummary.title ?? 'Assessment'} ({sessionSummary.tier ?? 'AI_PROCTORED'})
            </div>
          </div>
          <div className="rounded-xl bg-surface-muted p-3 text-xs">
            <div className="text-muted-ink">Session Window</div>
            <div className="mt-1 font-mono text-[11px] text-foreground">
              {sessionSummary.startedAt ? new Date(sessionSummary.startedAt).toLocaleString() : '—'}
              {sessionSummary.endedAt ? ` -> ${new Date(sessionSummary.endedAt).toLocaleTimeString()}` : ' (open)'}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-border bg-surface-muted/40 px-4 py-3 text-xs text-muted-ink">
          {persisted === false
            ? 'Supabase admin persistence is unconfigured in local preview mode; start a live session with Supabase configured to inspect persisted rows.'
            : 'No persisted proctoring_sessions row found for this session ID in this workspace.'}
        </div>
      )}

      <div className="space-y-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-muted-ink">
          Persisted Event Timeline ({events.length})
        </h3>
        {events.length === 0 ? (
          <p className="text-xs text-muted-ink">No proctoring events recorded for this session yet.</p>
        ) : (
          <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
            {events.map((evt) => (
              <div key={evt.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2 font-mono">
                  <span className="rounded bg-accent-lavender px-2 py-0.5 text-[10px] font-bold text-primary">
                    {evt.signal_source}
                  </span>
                  <span className="font-bold text-foreground">{evt.event_type}</span>
                </div>
                <div className="flex items-center gap-3 font-mono text-[11px]">
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                      evt.severity === 'critical'
                        ? 'bg-rose-100 text-rose-800'
                        : evt.severity === 'warning'
                          ? 'bg-accent-peach text-accent-warm'
                          : 'bg-accent-sage text-foreground'
                    }`}
                  >
                    {evt.severity}
                  </span>
                  <span className="text-muted-ink">{new Date(evt.created_at).toLocaleString()}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <HrLiveCameraMonitor
        organizationId={targetOrgId}
        defaultRoomId={resolvedRoomId ?? defaultLivekitRoomId ?? 'acme-voice-stage-01'}
      />
    </section>
  );
}
