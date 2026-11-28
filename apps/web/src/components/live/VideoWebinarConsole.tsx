'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowRight';
import { VideoCameraIcon } from '@phosphor-icons/react/dist/ssr/VideoCamera';
import {
  EditorialIllustration,
  type EditorialIllustrationName,
} from '@/components/illustrations/EditorialIllustration';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import { toast } from 'sonner';

type VideoMode = 'hr_interview' | 'cohort_breakout' | 'webinar_10k';

export interface PersistedVideoSessionSummary {
  id: string;
  roomId: string;
  title: string;
  mode: string;
  stageEngine: string;
  broadcastEngine: string;
  createdAt: string;
}

interface PlannedSession {
  organizationId: string;
  title: string;
  roomId: string;
  mode: VideoMode;
  stageEngine: string;
  broadcastEngine?: string;
  egressTarget?: string;
  chatLayer?: string;
  liveToVod?: boolean;
  collaboration?: string[];
  recordingEgress?: string;
  breakoutRoomsSupported?: boolean;
  livekitUrl: string;
  livekitConfigured: boolean;
}

const MODE_CARDS: Array<{
  mode: VideoMode;
  label: string;
  badge: string;
  desc: string;
  illustration: EditorialIllustrationName;
  accent: 'primary' | 'warm' | 'ink';
  tint: string;
}> = [
  {
    mode: 'hr_interview',
    label: 'HR & Engineering Interview',
    badge: 'LiveKit + Monaco + Excalidraw',
    desc: '1:1 or panel hiring stage paired with shared code compiler & room recording to R2.',
    illustration: 'hire',
    accent: 'primary',
    tint: 'bg-accent-lavender/80',
  },
  {
    mode: 'cohort_breakout',
    label: 'Cohort Classroom Breakouts',
    badge: 'Cloudflare RealtimeKit ($0.002/min)',
    desc: 'Low-cost interactive cohort discussions with automated room breakout splits.',
    illustration: 'group-video',
    accent: 'ink',
    tint: 'bg-accent-sage/85',
  },
  {
    mode: 'webinar_10k',
    label: '10,000-Seat Live-to-VOD Webinar',
    badge: 'LiveKit Egress -> Mux LL-HLS',
    desc: 'RTMP egress into Mux for 2-5s LL-HLS DVR, live polls/Q&A, and instant VOD replay.',
    illustration: 'video-call',
    accent: 'warm',
    tint: 'bg-accent-peach/80',
  },
];

export function VideoWebinarConsole({
  workspaceSlug: propSlug,
  organizationId,
  initialSessions = [],
}: {
  workspaceSlug?: string;
  organizationId?: string;
  initialSessions?: PersistedVideoSessionSummary[];
}) {
  const params = useParams<{ slug?: string }>();
  const workspaceSlug = propSlug ?? (typeof params?.slug === 'string' ? params.slug : 'creator-studio');
  const [mode, setMode] = useState<VideoMode>('hr_interview');
  const [title, setTitle] = useState('Staff Backend Systems Interview Panel');
  const [roomId, setRoomId] = useState('acme-staff-swe-panel');
  const [loading, setLoading] = useState(false);
  const [planned, setPlanned] = useState<PlannedSession | null>(null);
  const [sessions, setSessions] = useState<PersistedVideoSessionSummary[]>(initialSessions);

  const provisionRoom = async () => {
    setLoading(true);
    try {
      const res = await authorizedApiFetch('/v1/commerce/video/plan', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: organizationId ?? '10000000-0000-4000-8000-000000000001',
          mode,
          title,
          roomId,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as PlannedSession;
      setPlanned(json);
      setSessions((prev) => [
        {
          id: `live-${Date.now()}`,
          roomId: json.roomId,
          title: json.title,
          mode: json.mode,
          stageEngine: json.stageEngine,
          broadcastEngine: json.broadcastEngine ?? 'none',
          createdAt: new Date().toISOString(),
        },
        ...prev.filter((s) => s.roomId !== json.roomId),
      ]);
      toast.success(`Provisioned ${json.stageEngine} room "${json.roomId}"`);
    } catch {
      toast.error('Ensure room slug matches [a-z0-9-] and apps/api is running on :4000.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-3">
        {MODE_CARDS.map((card) => {
          const active = mode === card.mode;
          return (
            <button
              key={card.mode}
              type="button"
              onClick={() => setMode(card.mode)}
              className={`mentori-pastel-card flex flex-col p-5 text-left ${card.tint} ${
                active ? 'ring-2 ring-primary' : 'opacity-90 hover:opacity-100'
              }`}
            >
              <div className="flex w-full items-start justify-between gap-2">
                <EditorialIllustration name={card.illustration} accent={card.accent} className="h-20 w-auto shrink-0" />
                <span className="rounded-full bg-surface/80 px-2.5 py-0.5 text-[10px] font-bold text-foreground">
                  {card.badge}
                </span>
              </div>
              <h2 className="mt-4 font-display text-lg font-bold">{card.label}</h2>
              <p className="mt-1 text-xs leading-relaxed text-muted-ink">{card.desc}</p>
            </button>
          );
        })}
      </div>

      <section className="glass-card p-6">
        <div className="grid gap-3 md:grid-cols-[1.2fr_1fr_auto] md:items-end">
          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">Session Title</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">Room Slug</label>
            <input
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 font-mono text-sm"
            />
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={provisionRoom}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-primary px-5 text-xs font-bold text-primary-foreground shadow-xs"
          >
            <VideoCameraIcon weight="duotone" className="size-4" />
            {loading ? 'Provisioning...' : 'Launch Room Topology'}
          </button>
        </div>

        {planned && (
          <div className="mt-5 grid gap-3 border-t border-border pt-4 text-xs sm:grid-cols-3">
            <div className="rounded-xl bg-surface-muted p-3.5">
              <div className="text-muted-ink">Stage &amp; WebRTC URL</div>
              <div className="mt-1 font-bold text-primary">{planned.stageEngine}</div>
              <div className="mt-0.5 truncate font-mono text-[11px] text-muted-ink">{planned.livekitUrl}</div>
            </div>
            <div className="rounded-xl bg-surface-muted p-3.5">
              <div className="text-muted-ink">Broadcast / Collaboration</div>
              <div className="mt-1 font-bold">
                {planned.broadcastEngine ?? (planned.collaboration ? planned.collaboration.join(' · ') : 'Breakout SFU')}
              </div>
              {planned.egressTarget && (
                <div className="mt-0.5 truncate font-mono text-[11px] text-accent-warm">{planned.egressTarget}</div>
              )}
            </div>
            <div className="rounded-xl bg-surface-muted p-3.5">
              <div className="text-muted-ink">Live Recording / VOD</div>
              <div className="mt-1 font-bold">
                {planned.liveToVod ? 'Mux Instant Live-to-VOD' : planned.recordingEgress ?? 'Breakout Ready'}
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <span className="text-[11px] text-muted-ink">
                  LiveKit keys: {planned.livekitConfigured ? 'Configured' : 'Set LIVEKIT_API_KEY'}
                </span>
                <Link
                  href={`/w/${workspaceSlug}/live/${planned.roomId}`}
                  className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-primary-foreground"
                >
                  Join Room <ArrowRightIcon weight="bold" className="size-3" />
                </Link>
              </div>
            </div>
          </div>
        )}

        {sessions.length > 0 && (
          <div className="mt-5 border-t border-border pt-4">
            <div className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-ink">
              Saved Workspace Rooms ({sessions.length})
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-bold">{s.title}</div>
                    <div className="truncate font-mono text-[11px] text-muted-ink">{s.roomId}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="rounded-full bg-accent-lavender px-2.5 py-0.5 font-mono text-[10px] font-bold text-primary">
                      {s.mode}
                    </span>
                    <Link
                      href={`/w/${workspaceSlug}/live/${s.roomId}`}
                      className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-foreground px-2.5 text-[11px] font-bold text-surface transition hover:opacity-90"
                    >
                      Join Room <ArrowRightIcon weight="bold" className="size-3" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
