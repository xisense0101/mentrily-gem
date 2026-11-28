'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import posthog from 'posthog-js';
import { useScreenDisciplineSDK } from '@skilliq/proctoring-sdk/adapters/react';
import { type CodeExecutionProviderName, type CodeExecutionResult, type ProctoringTier } from '@mentrily/contracts';
import { CameraIcon } from '@phosphor-icons/react/dist/ssr/Camera';
import { ClipboardTextIcon } from '@phosphor-icons/react/dist/ssr/ClipboardText';
import { LockKeyIcon } from '@phosphor-icons/react/dist/ssr/LockKey';
import { PaperPlaneRightIcon } from '@phosphor-icons/react/dist/ssr/PaperPlaneRight';
import { PlayIcon } from '@phosphor-icons/react/dist/ssr/Play';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { ShieldWarningIcon } from '@phosphor-icons/react/dist/ssr/ShieldWarning';
import { TerminalWindowIcon } from '@phosphor-icons/react/dist/ssr/TerminalWindow';
import { UsersIcon } from '@phosphor-icons/react/dist/ssr/Users';
import { WarningIcon } from '@phosphor-icons/react/dist/ssr/Warning';
import { AppIcon } from '@/components/icons/AppIcon';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import {
  recordPostgresProctoringEventAction,
  startLiveProctoringSessionAction,
  submitProctoringSessionAction,
} from '@/app/w/[slug]/exam/actions';
import { toast } from 'sonner';
import { InvigilatorAuditPanel } from './InvigilatorAuditPanel';
import { type TransportPreference, useProctoringTransport } from './useProctoringTransport';

const DEMO_SESSION_ID = 'bbbbbbbb-0000-4000-8000-000000000001';

const DEFAULT_SNIPPETS: Record<'python' | 'javascript' | 'go' | 'sql_postgres', string> = {
  python: 'print("Zero-trust sandbox running cleanly")',
  javascript: 'console.log("Zero-trust sandbox running cleanly");',
  go: 'package main\nimport "fmt"\nfunc main() { fmt.Println("Zero-trust sandbox running cleanly") }',
  sql_postgres: "SELECT 'Zero-trust sandbox running cleanly';",
};

const TIER_DEFAULT_SOURCES: Record<ProctoringTier, string[]> = {
  BASIC_EVENT_MONITORING: ['SKILIQ_SDK', 'CLIPBOARD_GUARD'],
  AI_PROCTORED: ['SKILIQ_SDK', 'CLIPBOARD_GUARD', 'MEDIAPIPE_VISION', 'SILERO_VAD'],
  RESERVED_LIVE_MONITORING: [
    'SKILIQ_SDK',
    'CLIPBOARD_GUARD',
    'MEDIAPIPE_VISION',
    'SILERO_VAD',
    'SEB_JS_API',
    'ELECTRON_IPC',
  ],
};

interface ProctoringPolicyResponse {
  tier: ProctoringTier;
  allowedSources: string[];
  primaryTransport: string;
  backupTransport: string;
  channelPattern: string;
  webcamStaggerMs: { face: number; object: number } | null;
}

interface SebWindow extends Window {
  SafeExamBrowser?: {
    security?: {
      browserExamKey?: string;
      configKey?: string;
    };
  };
}

export interface PersistedProctoringSession {
  id: string;
  assessmentId: string;
  status: string;
  warningCount: number;
  maxWarnings?: number;
}

export interface PersistedAuditRow {
  id: string;
  signalSource: string;
  eventType: string;
  severity: string;
  createdAt: string;
}

export function ProctoringSandboxWorkspace({
  workspaceSlug,
  organizationId,
  userId,
  userRole = 'member',
  isLiveWorkspace = false,
  initialSession = null,
  initialAuditEvents = [],
}: {
  workspaceSlug?: string;
  organizationId?: string;
  userId?: string;
  userRole?: string;
  isLiveWorkspace?: boolean;
  initialSession?: PersistedProctoringSession | null;
  initialAuditEvents?: PersistedAuditRow[];
}) {
  const [activeTab, setActiveTab] = useState<'exam' | 'audit'>('exam');
  const [tier, setTier] = useState<ProctoringTier>('AI_PROCTORED');
  const [policy, setPolicy] = useState<ProctoringPolicyResponse | null>(null);
  const [practiceMode, setPracticeMode] = useState(true);
  const [provider, setProvider] = useState<CodeExecutionProviderName>('onlinecompiler');
  const [language, setLanguage] = useState<'python' | 'javascript' | 'go' | 'sql_postgres'>('python');
  const [code, setCode] = useState(DEFAULT_SNIPPETS.python);
  const [output, setOutput] = useState<CodeExecutionResult | null>(null);
  const [running, setRunning] = useState(false);
  const [suiteRunning, setSuiteRunning] = useState(false);
  const [sebKeyInput, setSebKeyInput] = useState('');
  const [sebStatus, setSebStatus] = useState<string | null>(null);
  const [mediaCheck, setMediaCheck] = useState<string>('Not checked');

  const [session, setSession] = useState<PersistedProctoringSession | null>(initialSession);
  const [previewStatus, setPreviewStatus] = useState<'active' | 'submitted' | 'terminated'>('active');
  const [auditEvents, setAuditEvents] = useState<PersistedAuditRow[]>(initialAuditEvents);
  const [startingSession, setStartingSession] = useState(false);
  const [submittingExam, setSubmittingExam] = useState(false);

  const activeSessionId = session?.id ?? DEMO_SESSION_ID;
  const warningCount = session?.warningCount ?? 0;
  const maxWarnings = session?.maxWarnings ?? 5;
  const effectiveStatus = session?.status ?? previewStatus;
  const isExamLocked = effectiveStatus === 'submitted' || effectiveStatus === 'terminated';

  const allowedSources = useMemo(
    () => new Set(policy?.allowedSources ?? TIER_DEFAULT_SOURCES[tier]),
    [policy, tier],
  );
  const avAllowed = allowedSources.has('MEDIAPIPE_VISION') || allowedSources.has('SILERO_VAD');
  const clipboardAllowed = allowedSources.has('CLIPBOARD_GUARD');
  const sebAllowed = allowedSources.has('SEB_JS_API');

  const transport = useProctoringTransport({
    sessionId: activeSessionId,
    organizationId,
    tier,
    userId,
    userRole,
    warningCount,
  });

  // Halt analytics session recording immediately on SPA transitions into exam surfaces.
  useEffect(() => {
    posthog.stopSessionRecording?.();
  }, []);

  // Fetch tier policy from backend on mount / tier change so client enforces policy dynamically.
  useEffect(() => {
    let active = true;
    void authorizedApiFetch(`/v1/proctoring/policy/${encodeURIComponent(tier)}`)
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as ProctoringPolicyResponse;
      })
      .then((data) => {
        if (active && data) {
          setPolicy(data);
        }
      })
      .catch(() => {
        if (active) setPolicy(null);
      });
    return () => {
      active = false;
    };
  }, [tier]);

  const submitExamSession = useCallback(
    async (targetStatus: 'submitted' | 'terminated', reason?: string) => {
      if (isExamLocked || submittingExam) return;
      setSubmittingExam(true);
      try {
        if (isLiveWorkspace && workspaceSlug && session?.id) {
          const res = await submitProctoringSessionAction({
            workspaceSlug,
            sessionId: session.id,
            status: targetStatus,
          });
          if (res.error) {
            toast.error(res.error);
            return;
          }
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  status: res.status ?? targetStatus,
                  warningCount: res.warningCount ?? prev.warningCount,
                }
              : prev,
          );
        } else {
          setPreviewStatus(targetStatus);
        }
        transport.pushLog(
          targetStatus === 'terminated'
            ? `Session terminated (${reason ?? 'Policy violation limit reached'})`
            : 'Assessment submitted and locked cleanly.',
        );
        transport.disconnect();
        if (targetStatus === 'terminated') {
          toast.error(`Exam terminated: ${reason ?? 'Maximum proctoring warnings reached'}`);
        } else {
          toast.success('Exam submitted cleanly. Workspace is now locked.');
        }
      } finally {
        setSubmittingExam(false);
      }
    },
    [isExamLocked, isLiveWorkspace, session?.id, submittingExam, transport, workspaceSlug],
  );

  const submitExamRef = useRef(submitExamSession);
  submitExamRef.current = submitExamSession;

  const ingestSignal = useCallback(
    async (
      signalSource: 'SKILIQ_SDK' | 'CLIPBOARD_GUARD' | 'MEDIAPIPE_VISION' | 'SILERO_VAD' | 'SEB_JS_API',
      eventType: string,
      severity: 'info' | 'warning' | 'critical' = 'warning',
    ) => {
      if (isExamLocked) return;
      if (!allowedSources.has(signalSource)) {
        transport.pushLog(`Blocked by ${tier} policy: ${signalSource} disabled`);
        return;
      }

      const payload = {
        signalSource,
        eventType,
        severity,
        tier,
        senderRole: userRole,
        timestamp: new Date().toISOString(),
      };

      await transport.broadcastSignal(payload);

      try {
        const res = await authorizedApiFetch('/v1/proctoring/events', {
          method: 'POST',
          body: JSON.stringify({
            tier,
            skipPersist: Boolean(isLiveWorkspace && session?.id),
            event: {
              sessionId: activeSessionId,
              signalSource,
              eventType,
              severity,
              metadata: { origin: 'exam_console', transport: transport.activeEngine },
            },
          }),
        });
        if (res.ok) {
          const result = (await res.json()) as { accepted: boolean; reason?: string };
          transport.pushLog(`Policy (${tier}): accepted=${String(result.accepted)}`);
        }
      } catch {
        // Non-blocking when API is offline; Postgres RPC below handles persistent writes in live workspace
      }

      if (isLiveWorkspace && workspaceSlug && session?.id) {
        const dbRes = await recordPostgresProctoringEventAction({
          workspaceSlug,
          sessionId: session.id,
          signalSource,
          eventType,
          severity,
          metadata: { transport: transport.activeEngine, tier },
        });
        if (typeof dbRes.warningCount === 'number') {
          const nextCount = dbRes.warningCount;
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  warningCount: nextCount,
                  status: nextCount >= (prev.maxWarnings ?? 5) ? 'terminated' : prev.status,
                }
              : prev,
          );
          setAuditEvents((prev) => [
            {
              id: `evt-${Date.now()}`,
              signalSource,
              eventType,
              severity,
              createdAt: new Date().toISOString(),
            },
            ...prev.slice(0, 11),
          ]);
          if (nextCount >= maxWarnings) {
            await submitExamRef.current('terminated', 'Max warnings reached');
          }
        } else if (dbRes.error) {
          transport.pushLog(`DB audit skipped: ${dbRes.error}`);
        }
      }
    },
    [
      activeSessionId,
      allowedSources,
      isExamLocked,
      isLiveWorkspace,
      maxWarnings,
      session?.id,
      tier,
      transport,
      userRole,
      workspaceSlug,
    ],
  );

  // Enforce browser clipboard guard when Enforced Exam mode is active and tier allows CLIPBOARD_GUARD
  useEffect(() => {
    if (practiceMode || isExamLocked || !clipboardAllowed) return;
    const onCopy = () => void ingestSignal('CLIPBOARD_GUARD', 'COPY_ATTEMPTED', 'warning');
    const onPaste = () => void ingestSignal('CLIPBOARD_GUARD', 'PASTE_ATTEMPTED', 'warning');
    window.addEventListener('copy', onCopy);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('copy', onCopy);
      window.removeEventListener('paste', onPaste);
    };
  }, [clipboardAllowed, ingestSignal, isExamLocked, practiceMode]);

  const ingestSignalRef = useRef(ingestSignal);
  ingestSignalRef.current = ingestSignal;

  // Memoize sdkOptions strictly on practiceMode / isExamLocked / maxWarnings so SDK bindings stay stable.
  const sdkOptions = useMemo(
    () => ({
      isPractice: practiceMode || isExamLocked,
      maxWarnings,
      networkTimeoutMs: 10_000,
      onViolation: (source: unknown) => {
        toast.warning(`@skilliq/proctoring-sdk detected: ${String(source)}`);
        const normalized = String(source).toUpperCase().includes('FULLSCREEN') ? 'EXIT_FULLSCREEN' : 'TAB_SWITCH';
        void ingestSignalRef.current('SKILIQ_SDK', normalized, 'warning');
      },
      submitAssessment: async (_event: string, reason: string) => {
        await submitExamRef.current('terminated', reason);
      },
    }),
    [isExamLocked, maxWarnings, practiceMode],
  );

  const discipline = useScreenDisciplineSDK(sdkOptions);

  const startLiveSession = async () => {
    if (!isLiveWorkspace || !workspaceSlug) return;
    setStartingSession(true);
    const res = await startLiveProctoringSessionAction({
      workspaceSlug,
      title: 'Live Assessment Session',
      tier,
      codeProvider: provider,
    });
    setStartingSession(false);
    if (res.error || !res.sessionId || !res.assessmentId) {
      toast.error(res.error ?? 'Could not start session');
      return;
    }
    setSession({
      id: res.sessionId,
      assessmentId: res.assessmentId,
      status: res.status ?? 'active',
      warningCount: res.warningCount ?? 0,
      maxWarnings: res.maxWarnings ?? 5,
    });
    setAuditEvents(res.events ?? []);
    toast.success(
      (res.warningCount ?? 0) > 0 || (res.events?.length ?? 0) > 0
        ? 'Resumed existing Postgres proctoring session.'
        : 'Live Postgres proctoring session initialized.',
    );
  };

  const checkAvCapabilities = async () => {
    if (!avAllowed) {
      setMediaCheck(`Disabled by ${tier} policy`);
      toast.info(`${tier} does not enable MediaPipe Vision or Silero VAD.`);
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMediaCheck('Browser MediaDevices unavailable');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMediaCheck('Camera + Mic ready for Tier 2 Vision/VAD');
      toast.success('Camera & Microphone verified for MediaPipe + Silero VAD');
    } catch {
      setMediaCheck('Permission denied or no hardware camera detected');
    }
  };

  const handleLanguageChange = (nextLang: typeof language) => {
    setLanguage(nextLang);
    if (Object.values(DEFAULT_SNIPPETS).includes(code)) {
      setCode(DEFAULT_SNIPPETS[nextLang]);
    }
  };

  const runCode = async () => {
    if (isExamLocked) return;
    setRunning(true);
    try {
      const res = await authorizedApiFetch('/v1/code-execution/run', {
        method: 'POST',
        body: JSON.stringify({
          language,
          code,
          timeLimitSeconds: 10,
          providerOverride: provider,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as CodeExecutionResult;
      setOutput(json);
    } catch {
      toast.info('Start apps/api on :4000 to execute live via OnlineCompiler.io / Judge0.');
    } finally {
      setRunning(false);
    }
  };

  const runTestSuite = async () => {
    if (isExamLocked) return;
    setSuiteRunning(true);
    const suitePreset = language === 'python' ? 'pytest' : language === 'javascript' ? 'jest' : undefined;
    try {
      const res = await authorizedApiFetch('/v1/code-execution/run-tests', {
        method: 'POST',
        body: JSON.stringify({
          language,
          code,
          ...(suitePreset ? { suitePreset } : {}),
          timeLimitSeconds: 10,
          providerOverride: provider,
          testCases: [
            { name: 'Primary stdout match', stdin: '', expectedStdout: 'Zero-trust sandbox running cleanly', hidden: false, weight: 1 },
            { name: 'Deterministic second pass', stdin: 'ping', expectedStdout: 'Zero-trust sandbox running cleanly', hidden: false, weight: 1 },
            { name: 'Hidden grading invariant', stdin: 'secret', expectedStdout: 'Zero-trust sandbox running cleanly', hidden: true, weight: 2 },
          ],
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as CodeExecutionResult;
      setOutput(json);
      toast.success(`Suite finished (${json.passedCount ?? 0}/${json.totalCount ?? 0}) via ${json.provider}`);
    } catch {
      toast.info('Start apps/api on :4000 to run single-call batch test grading.');
    } finally {
      setSuiteRunning(false);
    }
  };

  const verifySebLockdown = async () => {
    if (!sebAllowed) {
      toast.info('SEB BrowserExamKey lockdown is enforced in RESERVED_LIVE_MONITORING (Tier 3).');
      return;
    }
    const sebApiKey =
      typeof window !== 'undefined' ? (window as SebWindow).SafeExamBrowser?.security?.browserExamKey?.trim() : undefined;
    const candidateHash = sebApiKey || sebKeyInput.trim();
    if (!/^[0-9a-f]{64}$/i.test(candidateHash)) {
      setSebStatus('Key required (64 hex chars)');
      toast.warning('Enter a 64-char SHA-256 SEB BrowserExamKey or open inside Safe Exam Browser.');
      return;
    }
    try {
      const res = await authorizedApiFetch('/v1/proctoring/verify-seb', {
        method: 'POST',
        body: JSON.stringify({
          requestUrl: window.location.href,
          providedHashHex: candidateHash,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { configured: boolean; verified: boolean };
      setSebStatus(data.configured ? (data.verified ? 'Verified' : 'Mismatch') : 'Unconfigured (dev mode)');
    } catch {
      toast.info('Start apps/api on :4000 to verify SEB BrowserExamKey SHA-256 hash.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-border bg-surface p-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => setActiveTab('exam')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition ${
              activeTab === 'exam' ? 'bg-primary text-primary-foreground' : 'text-muted-ink hover:text-foreground'
            }`}
          >
            <ShieldCheckIcon weight="duotone" className="size-4" />
            Candidate Exam Room
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition ${
              activeTab === 'audit' ? 'bg-primary text-primary-foreground' : 'text-muted-ink hover:text-foreground'
            }`}
          >
            <ClipboardTextIcon weight="duotone" className="size-4" />
            Invigilator Audit
          </button>
        </div>

        <span
          className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wider ${
            effectiveStatus === 'terminated'
              ? 'bg-rose-100 text-rose-800'
              : effectiveStatus === 'submitted'
                ? 'bg-accent-sage text-foreground'
                : 'bg-accent-lavender text-primary'
          }`}
        >
          Session Status: {effectiveStatus}
        </span>
      </div>

      {isExamLocked && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-accent-lavender/70 px-5 py-4 text-xs">
          <div className="flex items-center gap-3">
            <LockKeyIcon weight="duotone" className="size-5 shrink-0 text-primary" />
            <div>
              <p className="font-bold text-foreground">
                Exam workspace locked ({effectiveStatus.toUpperCase()})
              </p>
              <p className="text-muted-ink">
                Code editing, test execution, and signal ingestion are disabled after final submission or termination.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className="rounded-xl bg-primary px-3 py-1.5 font-bold text-primary-foreground"
          >
            Inspect Audit Trail
          </button>
        </div>
      )}

      {activeTab === 'audit' ? (
        <InvigilatorAuditPanel
          organizationId={organizationId}
          activeSessionId={activeSessionId}
          userRole={userRole}
        />
      ) : (
        <>
          <section className="glass-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="grid size-11 place-items-center rounded-xl bg-accent-lavender text-primary">
                  {discipline.state.warningsLeft <= 2 ? (
                    <ShieldWarningIcon weight="duotone" className="size-6" />
                  ) : (
                    <ShieldCheckIcon weight="duotone" className="size-6" />
                  )}
                </span>
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-muted-ink">
                    Hybrid Proctoring: Supabase Realtime Primary · Go WS Backup
                  </div>
                  <div className="text-sm font-bold">
                    SDK Warnings left: {discipline.state.warningsLeft} · DB Warnings: {warningCount}/{maxWarnings}
                    {organizationId ? '' : ' · Preview Mode'}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isLiveWorkspace && (
                  <button
                    type="button"
                    disabled={startingSession}
                    onClick={startLiveSession}
                    className="rounded-xl bg-emerald-700 px-3 py-2 text-[11px] font-bold text-white disabled:opacity-60"
                  >
                    {startingSession ? 'Starting...' : session ? 'Resume Live DB Session' : 'Start Live DB Session'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={isExamLocked || submittingExam}
                  onClick={() => void submitExamSession('submitted')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-[11px] font-bold text-primary-foreground disabled:opacity-50"
                >
                  <PaperPlaneRightIcon weight="fill" className="size-3.5" />
                  {submittingExam ? 'Submitting...' : isExamLocked ? 'Exam Locked' : 'Submit Exam'}
                </button>
                <button
                  type="button"
                  disabled={isExamLocked}
                  onClick={() => setPracticeMode((prev) => !prev)}
                  className={`rounded-xl px-3 py-2 text-[11px] font-semibold transition disabled:opacity-50 ${
                    practiceMode ? 'border border-border bg-background text-muted-ink' : 'bg-accent-warm text-white'
                  }`}
                >
                  {practiceMode ? 'Practice Mode' : 'Enforced Exam'}
                </button>
                <button
                  type="button"
                  disabled={isExamLocked}
                  onClick={() => {
                    void discipline.actions.enterFullscreen?.();
                  }}
                  className="rounded-xl border border-border bg-background px-3 py-2 text-[11px] font-semibold hover:bg-surface-muted disabled:opacity-50"
                >
                  Enter Fullscreen
                </button>
                {(['BASIC_EVENT_MONITORING', 'AI_PROCTORED', 'RESERVED_LIVE_MONITORING'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    disabled={isExamLocked}
                    onClick={() => setTier(t)}
                    className={`rounded-xl px-3 py-2 text-[11px] font-semibold transition disabled:opacity-50 ${
                      tier === t ? 'bg-primary text-primary-foreground' : 'border border-border bg-background'
                    }`}
                  >
                    {t.replaceAll('_', ' ')}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface-muted/60 px-3.5 py-2 text-[11px]">
              <span className="font-bold text-foreground">Active Policy ({tier}):</span>
              <span className="font-mono text-muted-ink">
                Sources: {Array.from(allowedSources).join(', ')}
              </span>
              {policy?.webcamStaggerMs && (
                <span className="rounded-full bg-surface px-2 py-0.5 font-mono text-[10px] text-primary">
                  Stagger: face={policy.webcamStaggerMs.face}ms · obj={policy.webcamStaggerMs.object}ms
                </span>
              )}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="mentori-pastel-card bg-accent-lavender/70 p-4 text-xs">
                <div className="flex items-center gap-2 font-bold">
                  <AppIcon icon="logos:supabase-icon" className="size-4 shrink-0" />
                  <span>Primary: Supabase Realtime Broadcast</span>
                </div>
                <p className="mt-1.5 text-muted-ink">
                  Topic-isolated <code className="font-mono">proctor:room:{activeSessionId.slice(0, 8)}</code> avoids N^2 fan-out
                  and streams Presence + events cleanly.
                </p>
              </div>
              <div className="mentori-pastel-card bg-accent-peach/75 p-4 text-xs">
                <div className="flex items-center gap-2 font-bold">
                  <AppIcon icon="skill-icons:golang" className="size-4 shrink-0" />
                  <span>Failover: Go WebSocket (:4100)</span>
                </div>
                <p className="mt-1.5 text-muted-ink">
                  Auto-switches to our 3k+ conn Go hub when Supabase caps/errors occur or during high-scale finals.
                </p>
              </div>
              <div className="mentori-pastel-card bg-accent-sage/80 p-4 text-xs">
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span>Tier 2 AV &amp; Tier 3 SEB</span>
                  <button
                    type="button"
                    disabled={!avAllowed || isExamLocked}
                    onClick={checkAvCapabilities}
                    className="inline-flex items-center gap-1 rounded-lg bg-white/80 px-2 py-0.5 text-[10px] hover:bg-white disabled:opacity-45"
                  >
                    <CameraIcon weight="duotone" className="size-3.5" /> Check AV
                  </button>
                </div>
                <p className="mt-1.5 text-muted-ink">
                  {avAllowed ? mediaCheck : `AV Vision/VAD disabled by ${tier} policy`}
                </p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background p-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                    transport.activeEngine === 'supabase_realtime'
                      ? 'bg-accent-sage text-foreground'
                      : transport.activeEngine === 'go_ws_backup'
                        ? 'bg-accent-lavender text-primary'
                        : transport.activeEngine === 'connecting'
                          ? 'bg-accent-peach text-accent-warm'
                          : 'bg-surface-muted text-muted-ink'
                  }`}
                >
                  Transport: {transport.activeEngine}
                </span>
                <select
                  aria-label="Proctoring transport preference"
                  value={transport.preference}
                  disabled={isExamLocked}
                  onChange={(e) => transport.setPreference(e.target.value as TransportPreference)}
                  className="rounded-lg border border-border bg-surface px-2 py-1 text-[11px] font-semibold"
                >
                  <option value="hybrid_auto">Hybrid Auto (Supabase -&gt; Go Backup)</option>
                  <option value="supabase_realtime">Supabase Realtime Primary</option>
                  <option value="go_ws">Go WebSocket Backup (:4100)</option>
                </select>
                {sebStatus && (
                  <span className="rounded-full bg-accent-lavender px-2.5 py-0.5 text-[10px] font-semibold text-primary">
                    SEB Key: {sebStatus}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  aria-label="SEB BrowserExamKey SHA-256 hash"
                  value={sebKeyInput}
                  disabled={!sebAllowed || isExamLocked}
                  onChange={(e) => setSebKeyInput(e.target.value)}
                  placeholder="64-hex SEB BrowserExamKey (Tier 3)"
                  className="w-56 rounded-lg border border-border bg-surface px-2.5 py-1 font-mono text-[11px] disabled:opacity-50"
                />
                <button
                  type="button"
                  disabled={!sebAllowed || isExamLocked}
                  onClick={verifySebLockdown}
                  className="rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-semibold hover:bg-surface-muted disabled:opacity-50"
                >
                  Verify SEB Hash
                </button>
                <button
                  type="button"
                  disabled={isExamLocked}
                  onClick={() => {
                    void transport.connect();
                  }}
                  className="rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-semibold hover:bg-surface-muted disabled:opacity-50"
                >
                  Connect Live Proctor
                </button>
                <button
                  type="button"
                  disabled={isExamLocked}
                  onClick={() => {
                    void ingestSignal('SKILIQ_SDK', 'TAB_SWITCH', 'warning');
                  }}
                  className="rounded-lg bg-accent-lavender px-2.5 py-1 text-[11px] font-bold text-primary hover:opacity-90 disabled:opacity-50"
                >
                  Send Signal Event
                </button>
              </div>
            </div>

            {transport.presenceList.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-accent-sage/35 px-3 py-2 text-xs">
                <span className="inline-flex items-center gap-1 font-bold text-foreground">
                  <UsersIcon weight="duotone" className="size-4 text-primary" /> Room Presence ({transport.presenceList.length}):
                </span>
                {transport.presenceList.map((p) => (
                  <span key={p.key} className="rounded-full bg-surface px-2.5 py-0.5 font-mono text-[10px]">
                    {p.role} ({p.key.slice(0, 6)}) · warnings={p.warningCount}
                  </span>
                ))}
              </div>
            )}

            {(transport.logs.length > 0 || auditEvents.length > 0) && (
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {transport.logs.length > 0 && (
                  <div className="rounded-xl border border-border bg-[#22192f] p-3 font-mono text-[11px] text-[#f6f1fc]">
                    <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[#cbbbe6]">Live Stream</div>
                    {transport.logs.map((line, idx) => (
                      <div key={`${idx}-${line}`}>{line}</div>
                    ))}
                  </div>
                )}
                {auditEvents.length > 0 && (
                  <div className="rounded-xl border border-border bg-surface-muted p-3 text-xs">
                    <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-muted-ink">
                      Persisted Postgres Audit ({auditEvents.length})
                    </div>
                    <div className="space-y-1">
                      {auditEvents.map((evt) => (
                        <div key={evt.id} className="flex items-center justify-between font-mono text-[11px]">
                          <span>{evt.signalSource} · {evt.eventType}</span>
                          <span className="rounded bg-accent-peach px-1.5 py-0.5 text-[10px] font-bold">{evt.severity}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Code Execution Sandbox */}
          <section className="glass-card p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-widest text-accent-warm">
                  Strategy Execution Engine
                </span>
                <h2 className="font-display text-2xl font-medium">OnlineCompiler.io + Judge0 Switchable Runner</h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={provider}
                  disabled={isExamLocked}
                  onChange={(e) => setProvider(e.target.value as CodeExecutionProviderName)}
                  className="rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  <option value="onlinecompiler">OnlineCompiler.io (Primary gVisor)</option>
                  <option value="judge0">Judge0 Strategy Toggle</option>
                  <option value="piston">Piston (Self-Hosted)</option>
                  <option value="fixture">Offline Dev Fixture</option>
                </select>
                <select
                  value={language}
                  disabled={isExamLocked}
                  onChange={(e) => handleLanguageChange(e.target.value as typeof language)}
                  className="rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  <option value="python">Python 3.14</option>
                  <option value="javascript">Node.js 24</option>
                  <option value="go">Go 1.26</option>
                  <option value="sql_postgres">SQL (SQLite / PostgreSQL syntax)</option>
                </select>
                <button
                  type="button"
                  onClick={runCode}
                  disabled={isExamLocked || running || suiteRunning}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-xs disabled:opacity-60"
                >
                  <PlayIcon weight="duotone" className="size-4" /> {running ? 'Running...' : 'Run Code'}
                </button>
                <button
                  type="button"
                  onClick={runTestSuite}
                  disabled={isExamLocked || running || suiteRunning}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-border bg-accent-lavender/75 px-3.5 text-xs font-bold text-primary transition hover:opacity-90 disabled:opacity-60"
                >
                  {suiteRunning ? 'Grading Suite...' : 'Run Test Suite (3 Cases)'}
                </button>
              </div>
            </div>

            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <textarea
                value={code}
                readOnly={isExamLocked}
                disabled={isExamLocked}
                onChange={(e) => setCode(e.target.value)}
                rows={10}
                className="w-full rounded-xl border border-border bg-[#22192f] p-4 font-mono text-xs leading-relaxed text-[#f6f1fc] outline-none focus:border-primary disabled:opacity-70"
              />

              <div className="flex flex-col rounded-xl border border-border bg-background p-4 font-mono text-xs">
                <div className="flex items-center justify-between border-b border-border pb-2 text-muted-ink">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <TerminalWindowIcon weight="duotone" className="size-4 text-primary" /> Output Console
                  </span>
                  {output && (
                    <span className="rounded bg-accent-sage px-2 py-0.5 text-[10px] font-bold text-foreground">
                      {output.provider} · {output.verdict}
                      {typeof output.passedCount === 'number' && typeof output.totalCount === 'number'
                        ? ` (${output.passedCount}/${output.totalCount})`
                        : ''}
                    </span>
                  )}
                </div>
                <pre className="mt-3 flex-1 whitespace-pre-wrap text-xs">
                  {output ? output.stdout || output.stderr : 'Run code to inspect OnlineCompiler.io / Judge0 / Piston output.'}
                </pre>
                {output?.tests && output.tests.length > 0 && (
                  <div className="mt-3 space-y-1.5 border-t border-border pt-3">
                    {output.tests.map((tc) => (
                      <div key={tc.name} className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold text-foreground">{tc.name}</span>
                        <span className="flex items-center gap-2">
                          <span className="text-muted-ink">
                            {tc.hidden ? 'Hidden case (output masked)' : (tc.actualStdout ?? '')}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              tc.passed ? 'bg-accent-sage text-foreground' : 'bg-accent-peach text-accent-warm'
                            }`}
                          >
                            {tc.passed ? 'PASS' : 'FAIL'}
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {discipline.state.fullscreenWarningOpen && (
                  <div className="mt-2 flex items-center gap-2 rounded-lg bg-accent-peach p-2 text-accent-warm">
                    <WarningIcon weight="duotone" className="size-4 shrink-0" />
                    <span>Return to fullscreen assessment mode.</span>
                  </div>
                )}
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
