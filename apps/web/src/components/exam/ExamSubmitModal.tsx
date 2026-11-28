'use client';

import { useEffect, useState } from 'react';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { FlagIcon } from '@phosphor-icons/react/dist/ssr/Flag';
import { PaperPlaneRightIcon } from '@phosphor-icons/react/dist/ssr/PaperPlaneRight';
import { WarningIcon } from '@phosphor-icons/react/dist/ssr/Warning';
import { XIcon } from '@phosphor-icons/react/dist/ssr/X';
import { computeExamStats, generateConfirmationCode } from './exam-helpers';
import type { ExamAnswerMap, ExamQuestion } from './types';

export interface ExamSubmitModalProps {
  open: boolean;
  questions: ExamQuestion[];
  answers: ExamAnswerMap;
  reviewFlags: ReadonlySet<string>;
  submitting: boolean;
  onClose: () => void;
  onConfirmSubmit: () => void | Promise<void>;
}

export function ExamSubmitModal({
  open,
  questions,
  answers,
  reviewFlags,
  submitting,
  onClose,
  onConfirmSubmit,
}: ExamSubmitModalProps) {
  const [confirmationCode, setConfirmationCode] = useState('');
  const [typedCode, setTypedCode] = useState('');

  useEffect(() => {
    if (open) {
      setConfirmationCode(generateConfirmationCode());
      setTypedCode('');
    }
  }, [open]);

  if (!open) return null;

  const stats = computeExamStats(questions, answers, reviewFlags);
  const codeMatches = typedCode.trim() === confirmationCode && confirmationCode.length === 4;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-foreground/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="exam-submit-modal-title"
    >
      <div className="glass-card w-full max-w-lg p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-primary">
              Final Submission Gate
            </span>
            <h2 id="exam-submit-modal-title" className="mt-1 font-display text-xl font-bold text-foreground">
              Review &amp; Submit Assessment
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close submission modal"
            className="grid size-8 place-items-center rounded-lg border border-border text-muted-ink hover:text-foreground"
          >
            <XIcon weight="bold" className="size-4" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-3 gap-3 text-center">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
            <div className="flex items-center justify-center gap-1 text-[11px] font-bold text-emerald-800">
              <CheckCircleIcon weight="fill" className="size-3.5" />
              Answered
            </div>
            <div className="mt-1 font-mono text-2xl font-extrabold text-emerald-900" data-testid="submit-answered-count">
              {stats.answered}
            </div>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
            <div className="flex items-center justify-center gap-1 text-[11px] font-bold text-amber-800">
              <FlagIcon weight="fill" className="size-3.5" />
              Marked for Review
            </div>
            <div className="mt-1 font-mono text-2xl font-extrabold text-amber-900" data-testid="submit-review-count">
              {stats.markedForReview}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-100 p-3">
            <div className="flex items-center justify-center gap-1 text-[11px] font-bold text-slate-700">
              <WarningIcon weight="duotone" className="size-3.5" />
              Unanswered
            </div>
            <div className="mt-1 font-mono text-2xl font-extrabold text-slate-900" data-testid="submit-unanswered-count">
              {stats.unanswered}
            </div>
          </div>
        </div>

        {(stats.unanswered > 0 || stats.markedForReview > 0) && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
            <WarningIcon weight="duotone" className="mt-0.5 size-4 shrink-0 text-amber-700" />
            <span>
              You still have {stats.unanswered} unanswered and {stats.markedForReview} flagged question(s). Once
              submitted, answers cannot be edited.
            </span>
          </div>
        )}

        <div className="mt-5 rounded-xl border border-border bg-surface-muted/60 p-4">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="exam-confirm-code-input" className="text-xs font-bold text-foreground">
              Enter 4-digit confirmation code to lock &amp; submit:
            </label>
            <span
              data-testid="exam-confirm-code-target"
              className="rounded-lg bg-primary/10 px-2.5 py-1 font-mono text-sm font-extrabold tracking-widest text-primary"
            >
              {confirmationCode}
            </span>
          </div>
          <input
            id="exam-confirm-code-input"
            type="text"
            inputMode="numeric"
            maxLength={4}
            value={typedCode}
            onChange={(e) => setTypedCode(e.target.value.replace(/[^0-9]/g, ''))}
            placeholder="Type 4-digit code"
            className="mt-2.5 w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-center font-mono text-lg font-bold tracking-[0.4em]"
          />
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="inline-flex h-10 items-center rounded-xl border border-border bg-surface px-4 text-xs font-bold text-foreground hover:bg-surface-muted disabled:opacity-50"
          >
            Return to Exam
          </button>
          <button
            type="button"
            disabled={!codeMatches || submitting}
            onClick={() => void onConfirmSubmit()}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-5 text-xs font-bold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:opacity-45"
          >
            <PaperPlaneRightIcon weight="fill" className="size-3.5" />
            {submitting ? 'Submitting...' : 'Confirm & Submit Exam'}
          </button>
        </div>
      </div>
    </div>
  );
}
