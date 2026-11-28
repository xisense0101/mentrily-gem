'use client';

import { ArrowsInSimpleIcon } from '@phosphor-icons/react/dist/ssr/ArrowsInSimple';
import { ArrowsOutSimpleIcon } from '@phosphor-icons/react/dist/ssr/ArrowsOutSimple';
import { ClockIcon } from '@phosphor-icons/react/dist/ssr/Clock';
import { EyeIcon } from '@phosphor-icons/react/dist/ssr/Eye';
import { MinusIcon } from '@phosphor-icons/react/dist/ssr/Minus';
import { PaperPlaneRightIcon } from '@phosphor-icons/react/dist/ssr/PaperPlaneRight';
import { PlusIcon } from '@phosphor-icons/react/dist/ssr/Plus';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { VideoCameraIcon } from '@phosphor-icons/react/dist/ssr/VideoCamera';
import { WifiHighIcon } from '@phosphor-icons/react/dist/ssr/WifiHigh';
import type { ActiveTransportEngine } from '@/components/proctoring/useProctoringTransport';
import { formatCountdown, getExamModeLabel, getTimerUrgencyTier } from './exam-helpers';
import type { ExamMode } from './types';

export interface ExamNavbarProps {
  title: string;
  examMode: ExamMode;
  switchedInCount: number;
  switchedOutCount: number;
  isWindowFocused: boolean;
  transportEngine: ActiveTransportEngine;
  livekitState?: 'disconnected' | 'connecting' | 'connected' | 'error';
  secondsRemaining: number;
  fontSize: number;
  minFontSize?: number;
  maxFontSize?: number;
  isFullscreen: boolean;
  isLocked: boolean;
  isReviewingSubmit?: boolean;
  onReviewSubmit: () => void;
  onFontSizeChange: (nextSize: number) => void;
  onToggleFullscreen: () => void;
}

const ENGINE_LABELS: Record<ActiveTransportEngine, { label: string; badgeClass: string }> = {
  supabase_realtime: {
    label: 'Realtime Connected',
    badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  },
  go_ws_backup: {
    label: 'Go WS Backup',
    badgeClass: 'border-indigo-300 bg-indigo-50 text-indigo-800',
  },
  connecting: {
    label: 'Connecting…',
    badgeClass: 'border-amber-300 bg-amber-50 text-amber-800',
  },
  disconnected: {
    label: 'Local Guard',
    badgeClass: 'border-slate-300 bg-slate-100 text-slate-700',
  },
};

export function ExamNavbar({
  title,
  examMode,
  switchedInCount,
  switchedOutCount,
  isWindowFocused,
  transportEngine,
  livekitState,
  secondsRemaining,
  fontSize,
  minFontSize = 12,
  maxFontSize = 20,
  isFullscreen,
  isLocked,
  isReviewingSubmit = false,
  onReviewSubmit,
  onFontSizeChange,
  onToggleFullscreen,
}: ExamNavbarProps) {
  const urgency = getTimerUrgencyTier(secondsRemaining);
  const timerClasses =
    urgency === 'rose'
      ? 'border-rose-400 bg-rose-50 text-rose-700 animate-pulse'
      : urgency === 'amber'
        ? 'border-amber-300 bg-amber-50 text-amber-800'
        : 'border-sky-300 bg-sky-50 text-sky-800';

  const engineMeta = ENGINE_LABELS[transportEngine];

  return (
    <header
      className="grid h-14 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-border bg-surface px-3 sm:px-5"
      aria-label="Exam navigation bar"
    >
      {/* Left: Focus counter, Mode badge, Connection pill */}
      <div className="flex min-w-0 items-center gap-2">
        <div
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
            isWindowFocused
              ? 'border-emerald-200 bg-emerald-50/80 text-emerald-800'
              : 'border-rose-300 bg-rose-50 text-rose-700'
          }`}
          title={`Assessment: ${title}`}
        >
          <EyeIcon weight="duotone" className="size-3.5 shrink-0" />
          <span className="hidden xl:inline">Switched In:</span>
          <span className="font-mono" data-testid="switched-in-count">
            {switchedInCount}
          </span>
          <span className="text-muted-ink">/</span>
          <span className="hidden xl:inline">Switched Out:</span>
          <span className="font-mono" data-testid="switched-out-count">
            {switchedOutCount}
          </span>
        </div>

        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
            examMode === 'hr_live_interview'
              ? 'bg-accent-peach text-accent-warm'
              : 'bg-accent-lavender text-primary'
          }`}
        >
          {examMode === 'hr_live_interview' ? (
            <VideoCameraIcon weight="duotone" className="size-3.5 shrink-0" />
          ) : (
            <ShieldCheckIcon weight="duotone" className="size-3.5 shrink-0" />
          )}
          <span className="hidden md:inline">{getExamModeLabel(examMode)}</span>
        </span>

        <span
          className={`hidden items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-bold lg:inline-flex ${engineMeta.badgeClass}`}
        >
          <WifiHighIcon weight="bold" className="size-3 shrink-0" />
          {engineMeta.label}
          {examMode === 'hr_live_interview' && livekitState && (
            <span className="ml-1 font-mono opacity-80">· LK:{livekitState}</span>
          )}
        </span>
      </div>

      {/* Center: Review & Submit CTA */}
      <div className="flex items-center justify-center">
        <button
          type="button"
          disabled={isLocked}
          onClick={onReviewSubmit}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:opacity-50"
        >
          <PaperPlaneRightIcon weight="fill" className="size-3.5" />
          <span>{isReviewingSubmit ? 'Return to Questions' : 'Review & Submit'}</span>
        </button>
      </div>

      {/* Right: Countdown Timer, Font-size stepper, Fullscreen toggle */}
      <div className="flex items-center justify-end gap-2">
        <div
          data-testid="exam-countdown-timer"
          data-urgency={urgency}
          className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 font-mono text-xs font-extrabold tabular-nums transition-colors ${timerClasses}`}
          aria-live="polite"
        >
          <ClockIcon weight="duotone" className="size-4 shrink-0" />
          <span>{formatCountdown(secondsRemaining)}</span>
        </div>

        <div
          className="hidden h-9 items-center rounded-xl border border-border bg-surface-muted/60 px-1 sm:inline-flex"
          aria-label="Prompt font size controls"
        >
          <button
            type="button"
            aria-label="Decrease font size"
            disabled={fontSize <= minFontSize}
            onClick={() => onFontSizeChange(Math.max(minFontSize, fontSize - 1))}
            className="grid size-7 place-items-center rounded-lg text-foreground hover:bg-surface disabled:opacity-40"
          >
            <MinusIcon weight="bold" className="size-3" />
          </button>
          <span className="px-1.5 font-mono text-[11px] font-bold text-muted-ink">{fontSize}px</span>
          <button
            type="button"
            aria-label="Increase font size"
            disabled={fontSize >= maxFontSize}
            onClick={() => onFontSizeChange(Math.min(maxFontSize, fontSize + 1))}
            className="grid size-7 place-items-center rounded-lg text-foreground hover:bg-surface disabled:opacity-40"
          >
            <PlusIcon weight="bold" className="size-3" />
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleFullscreen}
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          title={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-2.5 text-xs font-semibold text-foreground hover:bg-surface-muted"
        >
          {isFullscreen ? (
            <ArrowsInSimpleIcon weight="bold" className="size-4" />
          ) : (
            <ArrowsOutSimpleIcon weight="bold" className="size-4" />
          )}
          <span className="hidden xl:inline">{isFullscreen ? 'Exit FS' : 'Fullscreen'}</span>
        </button>
      </div>
    </header>
  );
}
