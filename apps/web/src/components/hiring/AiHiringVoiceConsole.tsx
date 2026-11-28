'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowRight';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { MicrophoneIcon } from '@phosphor-icons/react/dist/ssr/Microphone';
import { MicrophoneSlashIcon } from '@phosphor-icons/react/dist/ssr/MicrophoneSlash';
import { PaperPlaneTiltIcon } from '@phosphor-icons/react/dist/ssr/PaperPlaneTilt';
import { RobotIcon } from '@phosphor-icons/react/dist/ssr/Robot';
import { SpeakerHighIcon } from '@phosphor-icons/react/dist/ssr/SpeakerHigh';
import { VideoCameraIcon } from '@phosphor-icons/react/dist/ssr/VideoCamera';
import { HrExamLinkBuilderCard } from '@/components/exam/HrExamLinkBuilderCard';
import { HrLiveCameraMonitor } from '@/components/exam/HrLiveCameraMonitor';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import { toast } from 'sonner';

export type HiringRecommendation = 'strong_hire' | 'hire' | 'hold' | 'no_hire';
export type HiringVoiceProvider = 'livekit_browser_voice' | 'livekit_agents_worker';

export interface RubricScores {
  problemSolving: number;
  technicalDepth: number;
  communication: number;
  systemDesign: number;
}

export interface HiringSessionSummary {
  id: string;
  organizationId: string;
  candidateName: string;
  candidateEmail: string | null;
  roleTitle: string;
  roomId: string;
  voiceProvider: HiringVoiceProvider;
  status: 'active' | 'completed' | 'cancelled';
  rubricScores: Partial<RubricScores>;
  overallScore: number | null;
  recommendation: HiringRecommendation | null;
  summary: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface HiringTurnItem {
  id: string;
  sessionId: string;
  turnIndex: number;
  speaker: 'interviewer' | 'candidate';
  transcript: string;
  scoreDelta: number | null;
  notes: string | null;
  createdAt: string;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

const RECOMMENDATION_BADGE: Record<HiringRecommendation, { label: string; className: string }> = {
  strong_hire: { label: 'strong_hire', className: 'bg-emerald-600 text-white' },
  hire: { label: 'hire', className: 'bg-primary text-primary-foreground' },
  hold: { label: 'hold', className: 'bg-amber-500 text-white' },
  no_hire: { label: 'no_hire', className: 'bg-rose-600 text-white' },
};

const RUBRIC_AXES: Array<{ key: keyof RubricScores; label: string }> = [
  { key: 'problemSolving', label: 'Problem Solving' },
  { key: 'technicalDepth', label: 'Technical Depth' },
  { key: 'communication', label: 'Communication' },
  { key: 'systemDesign', label: 'System Design' },
];

const DEFAULT_ORG_ID = '10000000-0000-4000-8000-000000000001';

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function AiHiringVoiceConsole({
  workspaceSlug: propSlug,
  organizationId,
  initialSessions = [],
}: {
  workspaceSlug?: string;
  organizationId?: string;
  initialSessions?: HiringSessionSummary[];
}) {
  const params = useParams<{ slug?: string }>();
  const workspaceSlug = propSlug ?? (typeof params?.slug === 'string' ? params.slug : 'acme-hiring-team');
  const resolvedOrgId = organizationId ?? DEFAULT_ORG_ID;

  const [candidateName, setCandidateName] = useState('Ada Lovelace');
  const [candidateEmail, setCandidateEmail] = useState('ada@example.org');
  const [roleTitle, setRoleTitle] = useState('Staff Distributed Systems Engineer');
  const [roomId, setRoomId] = useState('acme-voice-stage-01');
  const [voiceProvider, setVoiceProvider] = useState<HiringVoiceProvider>('livekit_browser_voice');

  const [sessions, setSessions] = useState<HiringSessionSummary[]>(initialSessions);
  const [activeSession, setActiveSession] = useState<HiringSessionSummary | null>(initialSessions[0] ?? null);
  const [turnsBySession, setTurnsBySession] = useState<Record<string, HiringTurnItem[]>>({});
  const [candidateDraft, setCandidateDraft] = useState('');

  const [launching, setLaunching] = useState(false);
  const [submittingTurn, setSubmittingTurn] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [komboOrderId, setKomboOrderId] = useState('');
  const [pushingKombo, setPushingKombo] = useState(false);
  const [komboResultNote, setKomboResultNote] = useState<string | null>(null);
  const [loadingSessionId, setLoadingSessionId] = useState<string | null>(null);

  const [speechRecognitionSupported, setSpeechRecognitionSupported] = useState(false);
  const [speechSynthesisSupported, setSpeechSynthesisSupported] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [listening, setListening] = useState(false);
  const [monitorRoomId, setMonitorRoomId] = useState<string>('acme-voice-stage-01');

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const speakPrompt = useCallback(
    (text: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) return;
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.02;
        window.speechSynthesis.speak(utterance);
      } catch {
        // Ignore browser autoplay / synthesis restrictions
      }
    },
    [],
  );

  useEffect(() => {
    setSpeechRecognitionSupported(Boolean(getSpeechRecognitionCtor()));
    setSpeechSynthesisSupported(typeof window !== 'undefined' && 'speechSynthesis' in window);
    return () => {
      recognitionRef.current?.stop();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const syncOrgSessions = async () => {
      try {
        const res = await authorizedApiFetch(`/v1/ai/hiring/sessions/${resolvedOrgId}`);
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as { sessions?: HiringSessionSummary[] };
        if (!cancelled && Array.isArray(json.sessions) && json.sessions.length > 0) {
          setSessions((prev) => {
            const seen = new Set(json.sessions!.map((s) => s.id));
            return [...json.sessions!, ...prev.filter((s) => !seen.has(s.id))];
          });
        }
      } catch {
        // Non-fatal in offline/preview environments
      }
    };
    void syncOrgSessions();
    return () => {
      cancelled = true;
    };
  }, [resolvedOrgId]);

  const activeTurns = activeSession ? (turnsBySession[activeSession.id] ?? []) : [];

  const handleLaunchSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setLaunching(true);
    try {
      const res = await authorizedApiFetch('/v1/ai/hiring/sessions', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: resolvedOrgId,
          candidateName,
          candidateEmail: candidateEmail.trim() || undefined,
          roleTitle,
          roomId,
          voiceProvider,
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(errBody?.message ?? `HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        session: HiringSessionSummary;
        openingTurn?: HiringTurnItem;
        turns?: HiringTurnItem[];
        engine?: string;
      };
      const nextTurns = data.turns ?? (data.openingTurn ? [data.openingTurn] : []);
      setSessions((prev) => [data.session, ...prev.filter((s) => s.id !== data.session.id)]);
      setActiveSession(data.session);
      setTurnsBySession((prev) => ({ ...prev, [data.session.id]: nextTurns }));
      setCandidateDraft('');
      toast.success(`Launched AI voice interview (${data.engine ?? 'ready'})`);
      if (autoSpeak && nextTurns[0]?.transcript) {
        speakPrompt(nextTurns[0].transcript);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to launch AI hiring session');
    } finally {
      setLaunching(false);
    }
  };

  const handleSelectSession = async (session: HiringSessionSummary) => {
    setActiveSession(session);
    if (turnsBySession[session.id]?.length) return;
    setLoadingSessionId(session.id);
    try {
      const res = await authorizedApiFetch(`/v1/ai/hiring/sessions/${resolvedOrgId}/${session.id}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { session: HiringSessionSummary; turns: HiringTurnItem[] };
      setActiveSession(data.session);
      setTurnsBySession((prev) => ({ ...prev, [session.id]: data.turns ?? [] }));
    } catch {
      toast.error('Could not load saved turns for this session');
    } finally {
      setLoadingSessionId(null);
    }
  };

  const toggleVoiceDictation = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      toast.error('Web Speech Recognition is unavailable in this browser; use the text box below.');
      return;
    }

    try {
      const recognition = new Ctor();
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.lang = 'en-US';
      recognition.onresult = (event) => {
        const parts: string[] = [];
        for (let idx = event.resultIndex; idx < event.results.length; idx += 1) {
          const item = event.results[idx];
          const text = item?.[0]?.transcript?.trim();
          if (item?.isFinal && text) {
            parts.push(text);
          }
        }
        if (parts.length > 0) {
          setCandidateDraft((prev) => (prev ? `${prev.trim()} ${parts.join(' ')}` : parts.join(' ')));
        }
      };
      recognition.onerror = () => {
        setListening(false);
      };
      recognition.onend = () => {
        setListening(false);
      };
      recognitionRef.current = recognition;
      recognition.start();
      setListening(true);
    } catch {
      setListening(false);
      toast.error('Could not start microphone speech recognition');
    }
  };

  const handleSubmitTurn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || !candidateDraft.trim()) return;
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
    }

    setSubmittingTurn(true);
    try {
      const res = await authorizedApiFetch(`/v1/ai/hiring/sessions/${activeSession.id}/turn`, {
        method: 'POST',
        body: JSON.stringify({
          organizationId: resolvedOrgId,
          transcript: candidateDraft.trim(),
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(errBody?.message ?? `HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        candidateTurn: HiringTurnItem;
        interviewerTurn: HiringTurnItem;
        turns?: HiringTurnItem[];
      };
      const updatedTurns = data.turns ?? [...activeTurns, data.candidateTurn, data.interviewerTurn];
      setTurnsBySession((prev) => ({ ...prev, [activeSession.id]: updatedTurns }));
      setCandidateDraft('');
      if (autoSpeak && data.interviewerTurn?.transcript) {
        speakPrompt(data.interviewerTurn.transcript);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to submit candidate response');
    } finally {
      setSubmittingTurn(false);
    }
  };

  const handleEvaluateSession = async () => {
    if (!activeSession) return;
    setEvaluating(true);
    try {
      const res = await authorizedApiFetch(`/v1/ai/hiring/sessions/${activeSession.id}/evaluate`, {
        method: 'POST',
        body: JSON.stringify({ organizationId: resolvedOrgId }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(errBody?.message ?? `HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        session: HiringSessionSummary;
      };
      setActiveSession(data.session);
      setSessions((prev) => prev.map((s) => (s.id === data.session.id ? data.session : s)));
      toast.success(`Rubric scored: ${data.session.overallScore ?? 0}/100 (${data.session.recommendation ?? 'scored'})`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to evaluate hiring session');
    } finally {
      setEvaluating(false);
    }
  };

  const handleCancelSession = async () => {
    if (!activeSession || activeSession.status !== 'active') return;
    if (!window.confirm('Cancel this interview? It will stop accepting turns and remain in your history.')) return;
    try {
      const res = await authorizedApiFetch(`/v1/ai/hiring/sessions/${activeSession.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ organizationId: resolvedOrgId }),
      });
      const data = (await res.json().catch(() => null)) as { session?: HiringSessionSummary; message?: string } | null;
      if (!res.ok || !data?.session) throw new Error(data?.message ?? `HTTP ${res.status}`);
      setActiveSession(data.session);
      setSessions((prev) => prev.map((session) => (session.id === data.session!.id ? data.session! : session)));
      toast.success('Interview cancelled.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not cancel interview.');
    }
  };

  const recBadge = activeSession?.recommendation ? RECOMMENDATION_BADGE[activeSession.recommendation] : null;

  return (
    <div className="space-y-6">
      <section className="glass-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold">Launch AI Voice &amp; Rubric Interview</h2>
            <p className="text-xs text-muted-ink">
              Provisions an AI voice interviewer session linked to a LiveKit collaborative stage and 4-axis hiring rubric.
            </p>
          </div>
          <span className="rounded-full bg-accent-lavender px-3 py-1 font-mono text-[11px] font-bold text-primary">
            Groq + Web Speech + LiveKit
          </span>
        </div>

        <form onSubmit={handleLaunchSession} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="hiring-candidate-name" className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">
              Candidate Name
            </label>
            <input
              id="hiring-candidate-name"
              required
              value={candidateName}
              onChange={(e) => setCandidateName(e.target.value)}
              placeholder="Ada Lovelace"
              className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hiring-candidate-email" className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">
              Candidate Email
            </label>
            <input
              id="hiring-candidate-email"
              type="email"
              value={candidateEmail}
              onChange={(e) => setCandidateEmail(e.target.value)}
              placeholder="ada@example.org"
              className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hiring-role-title" className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">
              Role Title
            </label>
            <input
              id="hiring-role-title"
              required
              value={roleTitle}
              onChange={(e) => setRoleTitle(e.target.value)}
              placeholder="Staff Backend Engineer"
              className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hiring-room-id" className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">
              LiveKit Room ID
            </label>
            <input
              id="hiring-room-id"
              required
              pattern="^[a-z0-9][a-z0-9-]{2,64}$"
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              placeholder="acme-voice-stage-01"
              className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 font-mono text-sm"
            />
          </div>
          <div className="flex flex-col justify-end">
            <label htmlFor="hiring-voice-provider" className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">
              Voice Engine
            </label>
            <select
              id="hiring-voice-provider"
              value={voiceProvider}
              onChange={(e) => setVoiceProvider(e.target.value as HiringVoiceProvider)}
              className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold"
            >
              <option value="livekit_browser_voice">Browser Web Speech + LiveKit</option>
              <option value="livekit_agents_worker">LiveKit Agents Worker</option>
            </select>
          </div>
          <div className="sm:col-span-2 lg:col-span-5 flex justify-end pt-1">
            <button
              type="submit"
              disabled={launching}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-primary px-5 text-xs font-bold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:opacity-60"
            >
              <MicrophoneIcon weight="duotone" className="size-4" />
              {launching ? 'Launching Interview...' : 'Launch AI Voice Interview'}
            </button>
          </div>
        </form>
      </section>

      <HrExamLinkBuilderCard
        workspaceSlug={workspaceSlug}
        defaultRoomId={roomId}
        defaultTitle={`${roleTitle} · Live Assessment`}
        defaultCandidateEmail={candidateEmail}
        onExamCreated={(created) => {
          if (created.livekitRoomId) {
            setMonitorRoomId(created.livekitRoomId);
          }
        }}
      />

      <HrLiveCameraMonitor
        organizationId={resolvedOrgId}
        defaultRoomId={activeSession?.roomId ?? monitorRoomId}
        title="Join HR Live Camera Monitor (LiveKit)"
      />

      {activeSession && (
        <section className="glass-card space-y-5 p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl font-bold">{activeSession.candidateName}</h2>
                <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-[11px] font-bold text-foreground">
                  {activeSession.roleTitle}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                    activeSession.status === 'completed'
                      ? 'bg-emerald-600/15 text-emerald-700'
                      : 'bg-accent-lavender text-primary'
                  }`}
                >
                  {activeSession.status}
                </span>
              </div>
              <p className="mt-1 font-mono text-xs text-muted-ink">
                Room: {activeSession.roomId} · Engine: {activeSession.voiceProvider}
                {activeSession.candidateEmail ? ` · ${activeSession.candidateEmail}` : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/w/${workspaceSlug}/live/${activeSession.roomId}`}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-border bg-surface px-3.5 text-xs font-bold text-foreground transition hover:bg-surface-muted"
              >
                <VideoCameraIcon weight="duotone" className="size-4 text-primary" />
                Join LiveKit Stage
                <ArrowRightIcon weight="bold" className="size-3" />
              </Link>
              <button
                type="button"
                disabled={evaluating}
                onClick={handleEvaluateSession}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-foreground px-4 text-xs font-bold text-surface transition hover:opacity-90 disabled:opacity-60"
              >
                <CheckCircleIcon weight="duotone" className="size-4" />
                {evaluating ? 'Scoring Rubric...' : 'Complete & Score Rubric'}
              </button>
              {activeSession.status === 'active' && (
                <button
                  type="button"
                  onClick={() => void handleCancelSession()}
                  className="inline-flex min-h-[38px] items-center rounded-xl border border-rose-200 bg-rose-50 px-3.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
                >
                  Cancel interview
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface-muted px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-semibold text-foreground">
                Voice API: {speechRecognitionSupported ? 'Web Speech Mic Ready' : 'Text Fallback Active (No SpeechRecognition)'}
              </span>
              {speechSynthesisSupported && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-muted-ink">
                  <input
                    type="checkbox"
                    checked={autoSpeak}
                    onChange={(e) => setAutoSpeak(e.target.checked)}
                    className="rounded border-border"
                  />
                  <span>Auto-speak interviewer prompts</span>
                </label>
              )}
            </div>
            <button
              type="button"
              onClick={toggleVoiceDictation}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-[11px] font-bold transition ${
                listening
                  ? 'bg-rose-600 text-white'
                  : 'border border-border bg-surface text-foreground hover:bg-background'
              }`}
            >
              {listening ? (
                <>
                  <MicrophoneSlashIcon weight="duotone" className="size-3.5" />
                  Stop Listening
                </>
              ) : (
                <>
                  <MicrophoneIcon weight="duotone" className="size-3.5 text-primary" />
                  {speechRecognitionSupported ? 'Dictate Voice Answer' : 'Voice Mic Unavailable'}
                </>
              )}
            </button>
          </div>

          <div className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-muted-ink">
              Interview Transcript ({activeTurns.length} turn{activeTurns.length === 1 ? '' : 's'})
            </div>
            {loadingSessionId === activeSession.id ? (
              <div className="rounded-xl border border-border bg-surface p-4 text-xs text-muted-ink">
                Loading transcript turns...
              </div>
            ) : activeTurns.length === 0 ? (
              <div className="rounded-xl border border-border bg-surface p-4 text-xs text-muted-ink">
                No turns recorded yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                {activeTurns.map((turn) => {
                  const isInterviewer = turn.speaker === 'interviewer';
                  return (
                    <div
                      key={turn.id}
                      className={`rounded-2xl border p-4 text-xs ${
                        isInterviewer
                          ? 'border-primary/20 bg-accent-lavender/35'
                          : 'border-border bg-surface'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {isInterviewer ? (
                            <RobotIcon weight="duotone" className="size-4 text-primary" />
                          ) : (
                            <MicrophoneIcon weight="duotone" className="size-4 text-accent-warm" />
                          )}
                          <span className="font-bold uppercase tracking-wider text-[10px]">
                            Turn {turn.turnIndex} · {isInterviewer ? 'AI Interviewer' : activeSession.candidateName}
                          </span>
                          {typeof turn.scoreDelta === 'number' && (
                            <span className="rounded-full bg-accent-sage px-2 py-0.5 font-mono text-[10px] font-bold text-foreground">
                              Turn Score: {turn.scoreDelta}/100
                            </span>
                          )}
                        </div>
                        {isInterviewer && speechSynthesisSupported && (
                          <button
                            type="button"
                            onClick={() => speakPrompt(turn.transcript)}
                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2 py-1 text-[10px] font-bold text-muted-ink hover:text-foreground"
                          >
                            <SpeakerHighIcon weight="duotone" className="size-3" />
                            Speak
                          </button>
                        )}
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                        {turn.transcript}
                      </p>
                      {turn.notes && (
                        <p className="mt-2 border-t border-border/60 pt-1.5 text-[11px] text-muted-ink">
                          Evaluator note: {turn.notes}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {activeSession.status === 'active' && (
            <form onSubmit={handleSubmitTurn} className="space-y-2.5 border-t border-border pt-4">
              <label htmlFor="hiring-candidate-response" className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">
                Candidate Response (Voice Dictation or Text Fallback)
              </label>
              <textarea
                id="hiring-candidate-response"
                rows={3}
                value={candidateDraft}
                onChange={(e) => setCandidateDraft(e.target.value)}
                placeholder="Speak via microphone above or type candidate transcript to evaluate and generate the next probing follow-up..."
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submittingTurn || !candidateDraft.trim()}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:opacity-60"
                >
                  <PaperPlaneTiltIcon weight="duotone" className="size-4" />
                  {submittingTurn ? 'Evaluating Turn...' : 'Submit Candidate Answer'}
                </button>
              </div>
            </form>
          )}

          {activeSession.status === 'completed' && (
            <div className="rounded-2xl border border-border bg-surface-muted/70 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">
                    4-Axis Hiring Rubric Scorecard
                  </div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="font-display text-3xl font-bold text-foreground">
                      {activeSession.overallScore ?? 0}
                    </span>
                    <span className="text-xs font-semibold text-muted-ink">/ 100 overall</span>
                  </div>
                </div>
                {recBadge && (
                  <span className={`rounded-full px-3.5 py-1 font-mono text-xs font-bold uppercase ${recBadge.className}`}>
                    {recBadge.label}
                  </span>
                )}
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {RUBRIC_AXES.map(({ key, label }) => {
                  const score = activeSession.rubricScores?.[key] ?? 0;
                  return (
                    <div key={key} className="rounded-xl border border-border bg-surface p-3">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span>{label}</span>
                        <span className="font-mono text-primary">{score}</span>
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-muted">
                        <div
                          className="h-full rounded-full bg-primary transition-all"
                          style={{ width: `${Math.max(0, Math.min(100, score))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {activeSession.summary && (
                <p className="mt-4 text-xs leading-relaxed text-foreground">{activeSession.summary}</p>
              )}

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border/80 pt-4">
                <input
                  value={komboOrderId}
                  onChange={(e) => setKomboOrderId(e.target.value)}
                  placeholder="Kombo ATS Order ID (e.g. kmb_ord_...)"
                  aria-label="Kombo ATS Order ID"
                  className="min-w-[210px] flex-1 rounded-xl border border-border bg-surface px-3 py-2 font-mono text-xs"
                />
                <button
                  type="button"
                  disabled={pushingKombo}
                  onClick={async () => {
                    const targetOrderId = komboOrderId.trim() || `kmb_ord_${activeSession.id.slice(0, 8)}`;
                    setPushingKombo(true);
                    setKomboResultNote(null);
                    try {
                      const res = await authorizedApiFetch(
                        `/v1/integrations/kombo/orders/${encodeURIComponent(targetOrderId)}/result`,
                        {
                          method: 'POST',
                          body: JSON.stringify({
                            organizationId: activeSession.organizationId,
                            status: 'COMPLETED',
                            score: activeSession.overallScore ?? 0,
                            recommendation: activeSession.recommendation ?? undefined,
                            summary: activeSession.summary ?? undefined,
                            rubricScores: activeSession.rubricScores,
                          }),
                        },
                      );
                      const json = (await res.json()) as { mode?: string; orderId?: string };
                      if (!res.ok) throw new Error('Kombo write-back failed');
                      setKomboResultNote(`Pushed to Kombo (${json.mode ?? 'ok'}) · ${json.orderId ?? targetOrderId}`);
                      toast.success('Scorecard pushed to Kombo ATS.');
                    } catch {
                      toast.error('Could not push scorecard to Kombo ATS.');
                    } finally {
                      setPushingKombo(false);
                    }
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-xs hover:opacity-95 disabled:opacity-55"
                >
                  {pushingKombo ? 'Pushing…' : 'Push Scorecard to Kombo ATS'}
                </button>
                {komboResultNote && (
                  <span className="text-[11px] font-semibold text-emerald-700">{komboResultNote}</span>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      <section className="glass-card p-6">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold">
            Organization Hiring Sessions ({sessions.length})
          </h2>
          <span className="text-[11px] text-muted-ink">Select a session to inspect transcript or resume</span>
        </div>

        {sessions.length === 0 ? (
          <p className="text-xs text-muted-ink">
            No AI voice interview sessions recorded yet. Launch one above to start candidate evaluation.
          </p>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {sessions.map((session) => {
              const isSelected = activeSession?.id === session.id;
              const badge = session.recommendation ? RECOMMENDATION_BADGE[session.recommendation] : null;
              return (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => void handleSelectSession(session)}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-xs transition ${
                    isSelected
                      ? 'border-primary bg-accent-lavender/45 ring-1 ring-primary'
                      : 'border-border bg-surface hover:bg-surface-muted'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-bold text-foreground">{session.candidateName}</div>
                    <div className="truncate text-[11px] text-muted-ink">
                      {session.roleTitle} · <span className="font-mono">{session.roomId}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {typeof session.overallScore === 'number' && (
                      <span className="rounded-full bg-surface-muted px-2 py-0.5 font-mono text-[10px] font-bold">
                        {session.overallScore}/100
                      </span>
                    )}
                    {badge ? (
                      <span className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${badge.className}`}>
                        {badge.label}
                      </span>
                    ) : (
                      <span className="rounded-full bg-accent-peach px-2 py-0.5 font-mono text-[10px] font-bold text-accent-warm">
                        {session.status}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
