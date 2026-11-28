'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowsOutSimpleIcon } from '@phosphor-icons/react/dist/ssr/ArrowsOutSimple';
import { CameraIcon } from '@phosphor-icons/react/dist/ssr/Camera';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { ClockIcon } from '@phosphor-icons/react/dist/ssr/Clock';
import { MonitorIcon } from '@phosphor-icons/react/dist/ssr/Monitor';
import { PlayIcon } from '@phosphor-icons/react/dist/ssr/Play';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { VideoCameraIcon } from '@phosphor-icons/react/dist/ssr/VideoCamera';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/ssr/WarningCircle';
import { toast } from 'sonner';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import { getExamModeLabel } from './exam-helpers';
import type { ExamAssessment } from './types';

export interface ExamSetupGateProps {
  assessment: ExamAssessment;
  isResuming: boolean;
  starting: boolean;
  onStartExam: (streams: {
    cameraStream: MediaStream | null;
    screenStream: MediaStream | null;
  }) => void | Promise<void>;
}

export function ExamSetupGate({
  assessment,
  isResuming,
  starting,
  onStartExam,
}: ExamSetupGateProps) {
  const [cameraOptIn, setCameraOptIn] = useState(assessment.requireCamera);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [screenError, setScreenError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const handedOffRef = useRef(false);

  useEffect(() => {
    const syncFullscreen = () => setIsFullscreen(Boolean(document.fullscreenElement));
    syncFullscreen();
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  useEffect(() => {
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = cameraStream;
    }
  }, [cameraStream]);

  // Clean up un-handed-off streams if user navigates away before starting
  useEffect(() => {
    return () => {
      if (handedOffRef.current) return;
      cameraStream?.getTracks().forEach((t) => t.stop());
      screenStream?.getTracks().forEach((t) => t.stop());
    };
  }, [cameraStream, screenStream]);

  const checkCamera = async () => {
    setCameraError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('Browser MediaDevices API unavailable.');
      return;
    }
    try {
      cameraStream?.getTracks().forEach((t) => t.stop());
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: assessment.examMode === 'hr_live_interview',
      });
      setCameraStream(stream);
      setCameraOptIn(true);
      toast.success('Camera check passed.');
    } catch {
      setCameraError('Camera permission denied or no webcam detected.');
    }
  };

  const toggleCameraPreview = async (checked: boolean) => {
    setCameraOptIn(checked);
    if (!checked && !assessment.requireCamera) {
      cameraStream?.getTracks().forEach((t) => t.stop());
      setCameraStream(null);
      setCameraError(null);
      return;
    }
    if (checked && !cameraStream) {
      await checkCamera();
    }
  };

  const checkScreenShare = async () => {
    setScreenError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      setScreenError('Screen sharing API unavailable in this browser.');
      return;
    }
    try {
      screenStream?.getTracks().forEach((t) => t.stop());
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const videoTrack = stream.getVideoTracks()[0];
      videoTrack?.addEventListener('ended', () => {
        setScreenStream(null);
      });
      setScreenStream(stream);
      toast.success('Screen share capture ready.');
    } catch {
      setScreenError('Screen share permission was cancelled or denied.');
    }
  };

  const requestFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      }
      setIsFullscreen(true);
    } catch {
      toast.info('Fullscreen request blocked by browser — you can also press F11.');
    }
  };

  const cameraReady = !assessment.requireCamera || Boolean(cameraStream);
  const screenReady = !assessment.requireScreenShare || Boolean(screenStream);
  const canStart = cameraReady && screenReady;

  const handleLaunch = async () => {
    handedOffRef.current = true;
    await onStartExam({ cameraStream, screenStream });
  };

  return (
    <div className="flex min-h-dvh w-full items-center justify-center bg-background px-4 py-8 sm:py-12">
      <div className="glass-card w-full max-w-5xl overflow-hidden p-6 sm:p-8">
        <div className="grid gap-6 border-b border-border pb-6 md:grid-cols-[1fr_auto] md:items-center">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wider ${
                  assessment.examMode === 'hr_live_interview'
                    ? 'bg-accent-peach text-accent-warm'
                    : 'bg-accent-lavender text-primary'
                }`}
              >
                {assessment.examMode === 'hr_live_interview' ? (
                  <VideoCameraIcon weight="duotone" className="size-3.5" />
                ) : (
                  <ShieldCheckIcon weight="duotone" className="size-3.5" />
                )}
                {getExamModeLabel(assessment.examMode)}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-[11px] font-bold text-sky-800">
                <ClockIcon weight="duotone" className="size-3.5" />
                {assessment.durationMinutes} min · {assessment.questions.length} Questions
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-muted/70 px-3 py-1 font-mono text-[11px] font-bold text-foreground">
                Max {assessment.maxWarnings} strikes
              </span>
            </div>
            <h1 className="mt-3 font-display text-2xl font-bold text-foreground sm:text-3xl">
              {assessment.title}
            </h1>
            <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-muted-ink">
              Complete the pre-exam environment &amp; hardware check-in below. Once you click Start Exam &amp; Timer,
              your countdown begins and proctoring discipline is enforced.
            </p>
          </div>

          <div className="flex justify-center md:justify-end">
            <EditorialIllustration
              name={assessment.examMode === 'hr_live_interview' ? 'video-call' : 'secure-login'}
              accent={assessment.examMode === 'hr_live_interview' ? 'warm' : 'primary'}
              className="h-36 w-auto shrink-0 sm:h-40"
            />
          </div>
        </div>

        <div className="mt-6 grid gap-5 md:grid-cols-2">
          {/* Camera requirement & preview */}
          <div className="rounded-2xl border border-border bg-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                <CameraIcon weight="duotone" className="size-4 text-primary" />
                <span>Camera Check</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    assessment.requireCamera
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-surface-muted text-muted-ink'
                  }`}
                >
                  {assessment.requireCamera ? 'HR Required' : 'Optional'}
                </span>
              </div>

              {!assessment.requireCamera && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-muted-ink">
                  <input
                    type="checkbox"
                    checked={cameraOptIn}
                    onChange={(e) => void toggleCameraPreview(e.target.checked)}
                    className="rounded border-border"
                  />
                  Enable camera
                </label>
              )}
            </div>

            <div className="mt-3 aspect-video overflow-hidden rounded-xl border border-border bg-slate-950">
              <video
                ref={previewVideoRef}
                autoPlay
                muted
                playsInline
                className={`h-full w-full scale-x-[-1] object-cover ${cameraStream ? 'block' : 'hidden'}`}
              />
              {!cameraStream && (
                <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-xs text-slate-300">
                  <CameraIcon weight="duotone" className="size-7 text-slate-400" />
                  <span>{cameraError ?? 'Camera preview not started yet'}</span>
                </div>
              )}
            </div>

            <div className="mt-3 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void checkCamera()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground hover:bg-surface-muted"
              >
                <CameraIcon weight="duotone" className="size-3.5 text-primary" />
                {cameraStream ? 'Retest Camera' : 'Verify Camera'}
              </button>
              {cameraStream ? (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                  <CheckCircleIcon weight="fill" className="size-4" /> Ready
                </span>
              ) : assessment.requireCamera ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
                  <WarningCircleIcon weight="duotone" className="size-4" /> Required
                </span>
              ) : null}
            </div>
          </div>

          {/* Screen Share & Fullscreen Checks */}
          <div className="flex flex-col justify-between gap-4">
            <div className="rounded-2xl border border-border bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                  <MonitorIcon weight="duotone" className="size-4 text-primary" />
                  <span>Screen Share / Recording Check</span>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    assessment.requireScreenShare
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-surface-muted text-muted-ink'
                  }`}
                >
                  {assessment.requireScreenShare ? 'HR Required' : 'Optional'}
                </span>
              </div>
              <p className="mt-2 text-xs text-muted-ink">
                {assessment.requireScreenShare
                  ? 'HR requires live screen capture during this assessment. Share your entire screen when prompted.'
                  : 'Optional for this assessment. You may still share your screen to verify display capture.'}
              </p>
              {screenError && <p className="mt-2 text-xs font-semibold text-rose-600">{screenError}</p>}
              <div className="mt-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void checkScreenShare()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground hover:bg-surface-muted"
                >
                  <MonitorIcon weight="duotone" className="size-3.5 text-primary" />
                  {screenStream ? 'Screen Capture Active' : 'Verify Screen Share'}
                </button>
                {screenStream && (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                    <CheckCircleIcon weight="fill" className="size-4" /> Capturing
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                  <ArrowsOutSimpleIcon weight="duotone" className="size-4 text-primary" />
                  <span>Fullscreen Discipline Check</span>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    isFullscreen ? 'bg-emerald-100 text-emerald-800' : 'bg-surface-muted text-muted-ink'
                  }`}
                >
                  {isFullscreen ? 'Fullscreen Active' : 'Recommended'}
                </span>
              </div>
              <p className="mt-2 text-xs text-muted-ink">
                Exiting fullscreen or switching tabs during an active exam increments your proctoring warning count.
              </p>
              <div className="mt-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void requestFullscreen()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground hover:bg-surface-muted"
                >
                  <ArrowsOutSimpleIcon weight="bold" className="size-3.5 text-primary" />
                  {isFullscreen ? 'Fullscreen Verified' : 'Enter Fullscreen'}
                </button>
                {isFullscreen && (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                    <CheckCircleIcon weight="fill" className="size-4" /> Locked
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
          <p className="text-xs text-muted-ink">
            {!canStart
              ? 'Complete all HR-required camera / screen share checks above to unlock Start Exam.'
              : 'All required environment checks satisfied.'}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {!canStart && (
              <button
                type="button"
                onClick={() => void handleLaunch()}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-border bg-surface px-3.5 text-xs font-semibold text-muted-ink hover:text-foreground"
              >
                Continue without hardware
              </button>
            )}
            <button
              type="button"
              disabled={!canStart || starting}
              onClick={() => void handleLaunch()}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-6 text-xs font-bold text-primary-foreground shadow-sm transition hover:opacity-95 disabled:opacity-50"
            >
              <PlayIcon weight="fill" className="size-4" />
              {starting
                ? 'Starting Session...'
                : isResuming
                  ? 'Resume Exam & Timer'
                  : 'Start Exam & Timer'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
