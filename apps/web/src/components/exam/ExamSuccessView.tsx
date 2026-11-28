'use client';

import Link from 'next/link';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { ShieldWarningIcon } from '@phosphor-icons/react/dist/ssr/ShieldWarning';

export interface ExamSuccessViewProps {
  workspaceSlug: string;
  title: string;
  status: 'submitted' | 'terminated';
  stats: {
    answered: number;
    markedForReview: number;
    unanswered: number;
    total: number;
  };
  warningCount: number;
  maxWarnings: number;
  onInspectAudit?: () => void;
}

export function ExamSuccessView({
  workspaceSlug,
  title,
  status,
  stats,
  warningCount,
  maxWarnings,
  onInspectAudit,
}: ExamSuccessViewProps) {
  const isTerminated = status === 'terminated';

  return (
    <div className="relative flex min-h-dvh w-full flex-col overflow-hidden bg-surface font-sans">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-24 -right-16 size-96 rounded-full bg-emerald-100/60 blur-3xl" />
        <div className="absolute -bottom-24 -left-16 size-96 rounded-full bg-accent-lavender/70 blur-3xl" />
      </div>

      <div className="relative z-10 flex flex-1 items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-2xl text-center">
          <div
            className={`mx-auto mb-6 flex size-20 items-center justify-center rounded-full shadow-xl ${
              isTerminated ? 'bg-rose-600 shadow-rose-500/20' : 'bg-emerald-500 shadow-emerald-500/20'
            }`}
          >
            {isTerminated ? (
              <ShieldWarningIcon weight="fill" className="size-10 text-white" />
            ) : (
              <CheckCircleIcon weight="fill" className="size-10 text-white" />
            )}
          </div>

          <h1 className="font-display text-3xl font-black tracking-tight text-foreground sm:text-4xl">
            {isTerminated ? 'Exam Session Terminated' : 'Exam Submitted Successfully!'}
          </h1>
          <p className="mx-auto mt-3 max-w-lg text-sm font-medium text-muted-ink">
            {isTerminated
              ? 'Proctoring warning limits were exceeded. Your latest saved answers and audit log have been recorded.'
              : 'You have completed your assessment. Your responses and telemetry have been securely recorded and locked.'}
          </p>

          <div className="mt-8 rounded-3xl border border-border bg-background/85 p-6 text-left shadow-sm backdrop-blur-xs sm:p-8">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-muted-ink">
                  Exam Title
                </p>
                <p className="mt-1 font-bold text-foreground">{title}</p>
              </div>
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-muted-ink">
                  Status
                </p>
                <span
                  className={`mt-1 inline-block rounded-lg px-3 py-1 text-[10px] font-black uppercase tracking-wider ${
                    isTerminated ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  {isTerminated ? 'Terminated' : 'Verified & Saved'}
                </span>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-3 gap-3 text-center">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3">
                <div className="text-[10px] font-bold uppercase text-emerald-800">Answered</div>
                <div className="mt-1 font-mono text-2xl font-black text-emerald-900">{stats.answered}</div>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3">
                <div className="text-[10px] font-bold uppercase text-amber-800">Reviewed</div>
                <div className="mt-1 font-mono text-2xl font-black text-amber-900">{stats.markedForReview}</div>
              </div>
              <div className="rounded-2xl border border-border bg-surface-muted p-3">
                <div className="text-[10px] font-bold uppercase text-muted-ink">Warnings</div>
                <div className="mt-1 font-mono text-2xl font-black text-foreground">
                  {warningCount}/{maxWarnings}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            {onInspectAudit && (
              <button
                type="button"
                onClick={onInspectAudit}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-xs font-bold text-primary-foreground shadow-xs"
              >
                Inspect Invigilator Audit
              </button>
            )}
            <Link
              href={`/w/${workspaceSlug}`}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-surface px-5 text-xs font-bold text-foreground hover:bg-surface-muted"
            >
              Return to Workspace Hub
            </Link>
          </div>
        </div>
      </div>

      <footer className="flex flex-col items-center justify-between gap-2 border-t border-border px-6 py-4 text-[10px] font-black uppercase tracking-widest text-muted-ink sm:flex-row">
        <span>&copy; {new Date().getFullYear()} Mentrily</span>
        <span>Proctorship &amp; Assessment Engine</span>
      </footer>
    </div>
  );
}
