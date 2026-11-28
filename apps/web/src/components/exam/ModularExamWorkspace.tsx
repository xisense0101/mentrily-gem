'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import posthog from 'posthog-js';
import { useScreenDisciplineSDK } from '@skilliq/proctoring-sdk/adapters/react';
import { CaretLeftIcon } from '@phosphor-icons/react/dist/ssr/CaretLeft';
import { CaretRightIcon } from '@phosphor-icons/react/dist/ssr/CaretRight';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { FlagIcon } from '@phosphor-icons/react/dist/ssr/Flag';
import { LockKeyIcon } from '@phosphor-icons/react/dist/ssr/LockKey';
import { ShieldWarningIcon } from '@phosphor-icons/react/dist/ssr/ShieldWarning';
import { WarningIcon } from '@phosphor-icons/react/dist/ssr/Warning';
import { toast } from 'sonner';
import {
  recordPostgresProctoringEventAction,
  saveExamAnswersAction,
  startExamSessionAction,
  submitProctoringSessionAction,
} from '@/app/w/[slug]/exam/actions';
import { ResizableLearnerSplit } from '@/components/course-player/ResizableLearnerSplit';
import { useProctoringTransport } from '@/components/proctoring/useProctoringTransport';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import { ExamCameraPiP } from './ExamCameraPiP';
import { ExamCodingPane } from './ExamCodingPane';
import { ExamNavbar } from './ExamNavbar';
import { ExamPromptContent } from './ExamPromptContent';
import { ExamQuestionResponsePane } from './ExamQuestionResponsePane';
import { ExamSetupGate } from './ExamSetupGate';
import { ExamSidebar } from './ExamSidebar';
import { ExamSubmitView } from './ExamSubmitView';
import { ExamSuccessView } from './ExamSuccessView';
import {
  type AiMonitoringViolationSource,
  useExamAiMonitoring,
} from './useExamAiMonitoring';
import {
  computeExamStats,
  EXAM_STARTER_SNIPPETS,
  parseAnswersMap,
  parseReviewFlags,
} from './exam-helpers';
import type {
  CodingAnswerValue,
  ExamAnswerMap,
  ExamAnswerValue,
  ExamAssessment,
  ExamQuestion,
  ExamSessionSnapshot,
} from './types';

export interface ModularExamWorkspaceProps {
  workspaceSlug: string;
  organizationId?: string;
  userId?: string;
  userRole?: string;
  isLiveWorkspace?: boolean;
  assessment: ExamAssessment;
  initialSession?: ExamSessionSnapshot | null;
  onInspectAudit?: () => void;
}

function createDefaultAnswer(question: ExamQuestion): ExamAnswerValue {
  if (question.type === 'coding') {
    const lang = question.language ?? 'python';
    return {
      type: 'coding',
      language: lang,
      code: question.starterCode ?? EXAM_STARTER_SNIPPETS[lang] ?? '',
    };
  }
  if (question.type === 'mcq') {
    return { type: 'mcq', selectedIndex: null };
  }
  if (question.type === 'multi_select') {
    return { type: 'multi_select', selectedIndexes: [] };
  }
  return { type: 'open_ended', text: '' };
}

export function ModularExamWorkspace({
  workspaceSlug,
  organizationId,
  userId,
  userRole = 'member',
  isLiveWorkspace = false,
  assessment,
  initialSession = null,
  onInspectAudit,
}: ModularExamWorkspaceProps) {
  const questions = assessment.questions;

  const [sessionId, setSessionId] = useState<string>(
    initialSession?.sessionId ?? `preview-${assessment.id.slice(0, 8)}`,
  );
  const [hasLiveSessionRow, setHasLiveSessionRow] = useState<boolean>(
    Boolean(initialSession?.sessionId),
  );
  const [status, setStatus] = useState<'active' | 'submitted' | 'terminated'>(
    initialSession?.status ?? 'active',
  );
  const [warningCount, setWarningCount] = useState<number>(initialSession?.warningCount ?? 0);
  const [maxWarnings, setMaxWarnings] = useState<number>(
    initialSession?.maxWarnings ?? assessment.maxWarnings ?? 5,
  );
  const [deadlineAtMs, setDeadlineAtMs] = useState<number>(() =>
    initialSession?.deadlineAt
      ? new Date(initialSession.deadlineAt).getTime()
      : Date.now() + assessment.durationMinutes * 60_000,
  );
  const [secondsRemaining, setSecondsRemaining] = useState<number>(
    assessment.durationMinutes * 60,
  );

  const [examStarted, setExamStarted] = useState<boolean>(
    initialSession?.status === 'submitted' || initialSession?.status === 'terminated',
  );
  const [startingSession, setStartingSession] = useState(false);
  const [submittingExam, setSubmittingExam] = useState(false);
  const [submitModalOpen, setSubmitModalOpen] = useState(false);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [fontSize, setFontSize] = useState(14);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [answers, setAnswers] = useState<ExamAnswerMap>(() => {
    const seeded: ExamAnswerMap = {};
    for (const q of questions) {
      seeded[q.id] = initialSession?.answers[q.id] ?? createDefaultAnswer(q);
    }
    return seeded;
  });
  const [reviewFlags, setReviewFlags] = useState<Set<string>>(
    () => new Set(initialSession?.reviewFlags ?? []),
  );
  const [savingAnswers, setSavingAnswers] = useState(false);

  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [livekitState, setLivekitState] = useState<
    'disconnected' | 'connecting' | 'connected' | 'error'
  >('disconnected');

  const [switchedInCount, setSwitchedInCount] = useState(1);
  const [switchedOutCount, setSwitchedOutCount] = useState(0);
  const [isWindowFocused, setIsWindowFocused] = useState(true);
  const isFocusedRef = useRef(true);
  const autoSubmittedRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isLocked = status === 'submitted' || status === 'terminated';

  const transport = useProctoringTransport({
    sessionId,
    organizationId,
    tier: assessment.proctoringTier,
    userId,
    userRole,
    warningCount,
  });

  // Halt analytics session recording when entering exam workspace
  useEffect(() => {
    posthog.stopSessionRecording?.();
  }, []);

  // Track fullscreen status
  useEffect(() => {
    const syncFullscreen = () => setIsFullscreen(Boolean(document.fullscreenElement));
    syncFullscreen();
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  // Clean up handed-off camera/screen streams on unmount or lock
  useEffect(() => {
    return () => {
      cameraStream?.getTracks().forEach((t) => t.stop());
      screenStream?.getTracks().forEach((t) => t.stop());
    };
  }, [cameraStream, screenStream]);

  // Track window Switched In / Switched Out focus counters
  useEffect(() => {
    if (!examStarted || isLocked) return;

    const markOut = () => {
      if (!isFocusedRef.current) return;
      isFocusedRef.current = false;
      setIsWindowFocused(false);
      setSwitchedOutCount((c) => c + 1);
    };
    const markIn = () => {
      if (isFocusedRef.current) return;
      isFocusedRef.current = true;
      setIsWindowFocused(true);
      setSwitchedInCount((c) => c + 1);
    };

    const onVisibility = () => {
      if (document.hidden) markOut();
      else markIn();
    };
    const onBlur = () => markOut();
    const onFocus = () => {
      if (!document.hidden) markIn();
    };

    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [examStarted, isLocked]);

  const persistAnswersNow = useCallback(
    async (nextAnswers: ExamAnswerMap, nextFlags: Set<string>) => {
      if (!isLiveWorkspace || !hasLiveSessionRow || isLocked) return;
      setSavingAnswers(true);
      try {
        await saveExamAnswersAction({
          workspaceSlug,
          sessionId,
          answers: nextAnswers,
          reviewFlags: Array.from(nextFlags),
        });
      } finally {
        setSavingAnswers(false);
      }
    },
    [hasLiveSessionRow, isLiveWorkspace, isLocked, sessionId, workspaceSlug],
  );

  // Debounced auto-save when answers or review flags change
  useEffect(() => {
    if (!examStarted || !isLiveWorkspace || !hasLiveSessionRow || isLocked) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      void persistAnswersNow(answers, reviewFlags);
    }, 800);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [answers, examStarted, hasLiveSessionRow, isLiveWorkspace, isLocked, persistAnswersNow, reviewFlags]);

  const finalizeExam = useCallback(
    async (targetStatus: 'submitted' | 'terminated', reason?: string) => {
      if (isLocked || submittingExam) return;
      setSubmittingExam(true);
      try {
        if (isLiveWorkspace && hasLiveSessionRow) {
          await saveExamAnswersAction({
            workspaceSlug,
            sessionId,
            answers,
            reviewFlags: Array.from(reviewFlags),
          });
          const res = await submitProctoringSessionAction({
            workspaceSlug,
            sessionId,
            status: targetStatus,
          });
          if (res.error) {
            toast.error(res.error);
            return;
          }
          setStatus(res.status ?? targetStatus);
          if (typeof res.warningCount === 'number') setWarningCount(res.warningCount);
        } else {
          setStatus(targetStatus);
        }
        setSubmitModalOpen(false);
        transport.disconnect();
        cameraStream?.getTracks().forEach((t) => t.stop());
        screenStream?.getTracks().forEach((t) => t.stop());
        if (targetStatus === 'terminated') {
          toast.error(`Exam terminated: ${reason ?? 'Maximum proctoring warnings reached'}`);
        } else {
          toast.success('Assessment submitted and locked.');
        }
      } finally {
        setSubmittingExam(false);
      }
    },
    [
      answers,
      cameraStream,
      hasLiveSessionRow,
      isLiveWorkspace,
      isLocked,
      reviewFlags,
      screenStream,
      sessionId,
      submittingExam,
      transport,
      workspaceSlug,
    ],
  );

  const finalizeExamRef = useRef(finalizeExam);
  finalizeExamRef.current = finalizeExam;

  // Countdown tick + auto-submit at 00:00
  useEffect(() => {
    if (!examStarted || isLocked) return;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((deadlineAtMs - Date.now()) / 1000));
      setSecondsRemaining(remaining);
      if (remaining === 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        toast.warning('Time expired — auto-submitting your assessment.');
        void finalizeExamRef.current('submitted', 'Duration timer expired');
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [deadlineAtMs, examStarted, isLocked]);

  const ingestSignal = useCallback(
    async (
      signalSource: 'SKILIQ_SDK' | 'CLIPBOARD_GUARD' | 'MEDIAPIPE_VISION' | 'SILERO_VAD',
      eventType: string,
      severity: 'info' | 'warning' | 'critical' = 'warning',
      extraMetadata?: Record<string, string | number | boolean>,
    ) => {
      if (!examStarted || isLocked) return;
      await transport.broadcastSignal({
        signalSource,
        eventType,
        severity,
        tier: assessment.proctoringTier,
        senderRole: userRole,
        timestamp: new Date().toISOString(),
      });

      try {
        await authorizedApiFetch('/v1/proctoring/events', {
          method: 'POST',
          body: JSON.stringify({
            tier: assessment.proctoringTier,
            skipPersist: Boolean(isLiveWorkspace && hasLiveSessionRow),
            event: {
              sessionId,
              signalSource,
              eventType,
              severity,
              metadata: {
                origin: 'modular_exam',
                transport: transport.activeEngine,
                ...extraMetadata,
              },
            },
          }),
        });
      } catch {
        // Non-blocking in offline preview mode
      }

      if (isLiveWorkspace && hasLiveSessionRow) {
        const dbRes = await recordPostgresProctoringEventAction({
          workspaceSlug,
          sessionId,
          signalSource,
          eventType,
          severity,
          metadata: {
            transport: transport.activeEngine,
            tier: assessment.proctoringTier,
            ...extraMetadata,
          },
        });
        if (typeof dbRes.warningCount === 'number') {
          setWarningCount(dbRes.warningCount);
          if (dbRes.warningCount >= maxWarnings) {
            await finalizeExamRef.current('terminated', 'Max warnings reached');
          }
        }
      } else if (severity !== 'info') {
        setWarningCount((prev) => {
          const next = prev + 1;
          if (next >= maxWarnings) {
            void finalizeExamRef.current('terminated', 'Max warnings reached');
          }
          return next;
        });
      }
    },
    [
      assessment.proctoringTier,
      examStarted,
      hasLiveSessionRow,
      isLiveWorkspace,
      isLocked,
      maxWarnings,
      sessionId,
      transport,
      userRole,
      workspaceSlug,
    ],
  );

  const ingestSignalRef = useRef(ingestSignal);
  ingestSignalRef.current = ingestSignal;

  const emitProctoringSignal = useCallback(
    async (
      kind: AiMonitoringViolationSource | 'DEVTOOLS_SHORTCUT',
      detail?: string,
      severity: 'info' | 'warning' | 'critical' = 'warning',
    ) => {
      const mapping: Record<
        AiMonitoringViolationSource | 'DEVTOOLS_SHORTCUT',
        {
          signalSource: 'SKILIQ_SDK' | 'MEDIAPIPE_VISION' | 'SILERO_VAD';
          eventType: 'SPEECH_DETECTED' | 'NO_FACE' | 'MULTIPLE_FACES' | 'EXTERNAL_DEVICE';
        }
      > = {
        AUDIO_ACTIVITY: { signalSource: 'SILERO_VAD', eventType: 'SPEECH_DETECTED' },
        CAMERA_OCCLUDED: { signalSource: 'MEDIAPIPE_VISION', eventType: 'NO_FACE' },
        NO_FACE: { signalSource: 'MEDIAPIPE_VISION', eventType: 'NO_FACE' },
        MULTIPLE_FACES: { signalSource: 'MEDIAPIPE_VISION', eventType: 'MULTIPLE_FACES' },
        DEVTOOLS_SHORTCUT: { signalSource: 'SKILIQ_SDK', eventType: 'EXTERNAL_DEVICE' },
      };
      const target = mapping[kind];
      await ingestSignalRef.current(target.signalSource, target.eventType, severity, {
        signalKind: kind,
        ...(detail ? { detail } : {}),
      });
    },
    [],
  );

  const emitProctoringSignalRef = useRef(emitProctoringSignal);
  emitProctoringSignalRef.current = emitProctoringSignal;

  const lastDevtoolsSignalAtRef = useRef(0);

  // Clipboard guard during active exam
  useEffect(() => {
    if (!examStarted || isLocked) return;
    const onCopy = () => void ingestSignalRef.current('CLIPBOARD_GUARD', 'COPY_ATTEMPTED', 'warning');
    const onPaste = () => void ingestSignalRef.current('CLIPBOARD_GUARD', 'PASTE_ATTEMPTED', 'warning');
    window.addEventListener('copy', onCopy);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('copy', onCopy);
      window.removeEventListener('paste', onPaste);
    };
  }, [examStarted, isLocked]);

  // DevTools shortcuts and context menu lockdown deterrence during active exam
  useEffect(() => {
    if (!examStarted || isLocked) return;

    const reportBlockedShortcut = (detail: string) => {
      const now = Date.now();
      if (now - lastDevtoolsSignalAtRef.current < 2_500) return;
      lastDevtoolsSignalAtRef.current = now;
      toast.warning(`Lockdown alert: ${detail}`);
      void emitProctoringSignalRef.current('DEVTOOLS_SHORTCUT', detail, 'warning');
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const hasPrimaryModifier = event.ctrlKey || event.metaKey;
      const isF12 = event.key === 'F12';
      const isDevtoolsInspector =
        hasPrimaryModifier &&
        (event.shiftKey || (event.metaKey && event.altKey)) &&
        (key === 'i' || key === 'j' || key === 'c');
      const isViewSource =
        hasPrimaryModifier && !event.shiftKey && !event.altKey && key === 'u';

      if (!isF12 && !isDevtoolsInspector && !isViewSource) return;

      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;

      const label = isF12
        ? 'F12 DevTools shortcut blocked'
        : isViewSource
          ? 'View-source shortcut (Ctrl/Cmd+U) blocked'
          : `DevTools shortcut (Ctrl/Cmd+Shift+${key.toUpperCase()}) blocked`;
      reportBlockedShortcut(label);
    };

    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      reportBlockedShortcut('Context menu blocked during active exam');
    };

    window.addEventListener('keydown', onKeyDown, { capture: true });
    window.addEventListener('contextmenu', onContextMenu, { capture: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture: true });
      window.removeEventListener('contextmenu', onContextMenu, { capture: true });
    };
  }, [examStarted, isLocked]);

  const aiMonitoringEnabled =
    examStarted &&
    !isLocked &&
    (assessment.proctoringTier === 'AI_PROCTORED' ||
      assessment.proctoringTier === 'RESERVED_LIVE_MONITORING');

  const { monitoringActive: aiMonitoringActive } = useExamAiMonitoring({
    enabled: aiMonitoringEnabled,
    stream: cameraStream,
    onViolation: (violation) => {
      toast.warning(`AI Proctor: ${violation.detail}`);
      void emitProctoringSignalRef.current(violation.source, violation.detail, 'warning');
    },
  });

  const sdkOptions = useMemo(
    () => ({
      isPractice: !examStarted || isLocked,
      maxWarnings,
      networkTimeoutMs: 10_000,
      onViolation: (source: unknown) => {
        toast.warning(`Proctoring alert: ${String(source)}`);
        const normalized = String(source).toUpperCase().includes('FULLSCREEN')
          ? 'EXIT_FULLSCREEN'
          : 'TAB_SWITCH';
        void ingestSignalRef.current('SKILIQ_SDK', normalized, 'warning');
      },
      submitAssessment: async (_event: string, reason: string) => {
        await finalizeExamRef.current('terminated', reason);
      },
    }),
    [examStarted, isLocked, maxWarnings],
  );

  const discipline = useScreenDisciplineSDK(sdkOptions);

  const handleStartExam = async (streams: {
    cameraStream: MediaStream | null;
    screenStream: MediaStream | null;
  }) => {
    setStartingSession(true);
    setCameraStream(streams.cameraStream);
    setScreenStream(streams.screenStream);

    try {
      const isUuidAssessment = /^[0-9a-f-]{36}$/i.test(assessment.id);
      if (isLiveWorkspace && isUuidAssessment) {
        const res = await startExamSessionAction({
          workspaceSlug,
          assessmentId: assessment.id,
        });
        if (res.error || !res.sessionId) {
          toast.error(res.error ?? 'Could not initialize exam session');
          return;
        }
        setSessionId(res.sessionId);
        setHasLiveSessionRow(true);
        setMaxWarnings(res.maxWarnings ?? assessment.maxWarnings);
        setWarningCount(res.warningCount ?? 0);
        setDeadlineAtMs(
          res.deadlineAt
            ? new Date(res.deadlineAt).getTime()
            : Date.now() + assessment.durationMinutes * 60_000,
        );
        const restoredAnswers = parseAnswersMap(res.answers);
        if (Object.keys(restoredAnswers).length > 0) {
          setAnswers((prev) => ({ ...prev, ...restoredAnswers }));
        }
        const restoredFlags = parseReviewFlags(res.reviewFlags);
        if (restoredFlags.length > 0) {
          setReviewFlags(new Set(restoredFlags));
        }
      } else {
        setDeadlineAtMs(Date.now() + assessment.durationMinutes * 60_000);
      }
      setExamStarted(true);
      void transport.connect();
    } finally {
      setStartingSession(false);
    }
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      void discipline.actions.enterFullscreen?.();
    }
  };

  const currentQuestion = questions[currentIndex] ?? questions[0]!;
  const currentAnswer = answers[currentQuestion.id] ?? createDefaultAnswer(currentQuestion);
  const isMarkedForReview = reviewFlags.has(currentQuestion.id);

  const toggleReviewFlag = (questionId: string) => {
    if (isLocked) return;
    setReviewFlags((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) next.delete(questionId);
      else next.add(questionId);
      return next;
    });
  };

  const updateAnswer = (questionId: string, value: ExamAnswerValue) => {
    if (isLocked) return;
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
  };

  if (!examStarted && !isLocked) {
    return (
      <ExamSetupGate
        assessment={assessment}
        isResuming={hasLiveSessionRow}
        starting={startingSession}
        onStartExam={handleStartExam}
      />
    );
  }

  if (isLocked) {
    const finalStats = computeExamStats(questions, answers, reviewFlags);
    return (
      <ExamSuccessView
        workspaceSlug={workspaceSlug}
        title={assessment.title}
        status={status}
        stats={finalStats}
        warningCount={warningCount}
        maxWarnings={maxWarnings}
        onInspectAudit={onInspectAudit}
      />
    );
  }

  const promptPane = (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-accent-lavender px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase text-primary">
            {currentQuestion.type.replace('_', ' ')}
          </span>
          <span className="text-xs font-bold text-muted-ink">
            Question {currentIndex + 1} of {questions.length}
          </span>
          {typeof currentQuestion.points === 'number' && (
            <span className="rounded-full bg-surface-muted px-2 py-0.5 font-mono text-[10px] font-bold text-foreground">
              {currentQuestion.points} pts
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => toggleReviewFlag(currentQuestion.id)}
          className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition ${
            isMarkedForReview
              ? 'border-amber-400 bg-amber-100 text-amber-900'
              : 'border-border bg-surface text-muted-ink hover:text-foreground'
          }`}
        >
          <FlagIcon weight={isMarkedForReview ? 'fill' : 'regular'} className="size-3.5" />
          <span>{isMarkedForReview ? 'Marked for Review' : 'Mark for Review'}</span>
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5" style={{ fontSize: `${fontSize}px` }}>
        <h2 className="font-display text-xl font-bold leading-snug text-foreground">
          {currentQuestion.title}
        </h2>
        <div className="mt-2 h-1 w-12 rounded-full bg-primary" />
        <div className="mt-4">
          <ExamPromptContent prompt={currentQuestion.prompt} />
        </div>

        <div className="mt-6 rounded-xl border border-border bg-surface-muted/60 p-3 text-xs">
          <div className="flex items-center justify-between gap-2 font-bold text-foreground">
            <span>Proctoring Discipline</span>
            <span className="font-mono text-primary">
              Warnings: {warningCount}/{maxWarnings} · SDK left: {discipline.state.warningsLeft}
            </span>
          </div>
          {discipline.state.fullscreenWarningOpen && (
            <div className="mt-2 flex items-center gap-2 rounded-lg bg-amber-100 px-2.5 py-1.5 text-amber-900">
              <WarningIcon weight="duotone" className="size-4 shrink-0" />
              <span>Fullscreen exited. Return to fullscreen mode to avoid additional strikes.</span>
            </div>
          )}
        </div>
      </div>

      {/* Left-pane-only navigation footer (matching mentrily-test) */}
      <footer className="flex h-13 shrink-0 items-center justify-between border-t border-border bg-surface px-4">
        <button
          type="button"
          disabled={currentIndex === 0}
          onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-bold text-foreground hover:bg-surface-muted disabled:opacity-45"
        >
          <CaretLeftIcon weight="bold" className="size-3.5" />
          <span>Previous</span>
        </button>

        <div className="flex items-center gap-2 text-xs text-muted-ink">
          <span className="font-mono font-bold text-foreground">
            {currentIndex + 1} / {questions.length}
          </span>
          <span className="hidden xl:inline">
            {savingAnswers ? 'Saving…' : hasLiveSessionRow ? 'Synced' : 'Preview'}
          </span>
        </div>

        {currentIndex < questions.length - 1 ? (
          <button
            type="button"
            onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-xs hover:opacity-95"
          >
            <span>Next</span>
            <CaretRightIcon weight="bold" className="size-3.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setSubmitModalOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white shadow-xs hover:bg-emerald-700"
          >
            <span>Review &amp; Submit</span>
          </button>
        )}
      </footer>
    </div>
  );

  const workspacePane =
    currentQuestion.type === 'coding' ? (
      <ExamCodingPane
        question={currentQuestion}
        answer={currentAnswer as CodingAnswerValue}
        isLocked={isLocked}
        onChange={(next) => updateAnswer(currentQuestion.id, next)}
      />
    ) : (
      <ExamQuestionResponsePane
        question={currentQuestion}
        organizationId={organizationId}
        answer={
          currentAnswer as Exclude<ExamAnswerValue, CodingAnswerValue>
        }
        isLocked={isLocked}
        onChange={(next) => updateAnswer(currentQuestion.id, next)}
      />
    );

  return (
    <div
      className="fixed inset-0 z-50 flex h-dvh w-screen flex-col overflow-hidden bg-background text-foreground"
      data-testid="modular-exam-workspace"
    >
      <ExamNavbar
        title={assessment.title}
        examMode={assessment.examMode}
        switchedInCount={switchedInCount}
        switchedOutCount={switchedOutCount}
        isWindowFocused={isWindowFocused}
        transportEngine={transport.activeEngine}
        livekitState={assessment.examMode === 'hr_live_interview' ? livekitState : undefined}
        secondsRemaining={secondsRemaining}
        fontSize={fontSize}
        isFullscreen={isFullscreen}
        isLocked={isLocked}
        isReviewingSubmit={submitModalOpen}
        onReviewSubmit={() => setSubmitModalOpen((open) => !open)}
        onFontSizeChange={setFontSize}
        onToggleFullscreen={() => void toggleFullscreen()}
      />

      {submitModalOpen ? (
        <ExamSubmitView
          title={assessment.title}
          questions={questions}
          currentIndex={currentIndex}
          answers={answers}
          reviewFlags={reviewFlags}
          submitting={submittingExam}
          onReturnToExam={() => setSubmitModalOpen(false)}
          onSelectQuestion={(idx) => {
            setCurrentIndex(idx);
            setSubmitModalOpen(false);
          }}
          onConfirmSubmit={() => finalizeExam('submitted')}
        />
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <ExamSidebar
            questions={questions}
            currentIndex={currentIndex}
            answers={answers}
            reviewFlags={reviewFlags}
            collapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
            onSelectQuestion={(idx) => setCurrentIndex(idx)}
          />

          <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
            <div className="min-h-0 flex-1 overflow-hidden">
              <ResizableLearnerSplit
                prompt={promptPane}
                workspace={workspacePane}
                promptLabel="Question"
                workspaceLabel="Answer Workspace"
                initialPromptPercent={35}
              />
            </div>
          </main>
        </div>
      )}

      {(assessment.examMode === 'hr_live_interview' || assessment.requireCamera || Boolean(cameraStream)) && (
        <ExamCameraPiP
          examMode={assessment.examMode}
          organizationId={organizationId}
          roomId={assessment.livekitRoomId}
          requireCamera={assessment.requireCamera}
          requireScreenShare={assessment.requireScreenShare}
          cameraStream={cameraStream}
          screenStream={screenStream}
          isLocked={isLocked}
          aiMonitoringActive={aiMonitoringActive}
          onLivekitStateChange={setLivekitState}
        />
      )}
    </div>
  );
}
