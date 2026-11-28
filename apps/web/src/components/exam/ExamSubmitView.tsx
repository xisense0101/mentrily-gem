'use client';

import { useEffect, useState } from 'react';
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/ssr/ArrowLeft';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { FlagIcon } from '@phosphor-icons/react/dist/ssr/Flag';
import { PaperPlaneRightIcon } from '@phosphor-icons/react/dist/ssr/PaperPlaneRight';
import { WarningIcon } from '@phosphor-icons/react/dist/ssr/Warning';
import {
  computeExamStats,
  generateConfirmationCode,
  isQuestionAnswered,
} from './exam-helpers';
import type { ExamAnswerMap, ExamQuestion } from './types';

export interface ExamSubmitViewProps {
  title: string;
  questions: ExamQuestion[];
  currentIndex: number;
  answers: ExamAnswerMap;
  reviewFlags: ReadonlySet<string>;
  submitting: boolean;
  onReturnToExam: () => void;
  onSelectQuestion: (index: number) => void;
  onConfirmSubmit: () => void | Promise<void>;
}

export function ExamSubmitView({
  title,
  questions,
  currentIndex,
  answers,
  reviewFlags,
  submitting,
  onReturnToExam,
  onSelectQuestion,
  onConfirmSubmit,
}: ExamSubmitViewProps) {
  const [confirmationCode, setConfirmationCode] = useState('');
  const [typedCode, setTypedCode] = useState('');

  useEffect(() => {
    setConfirmationCode(generateConfirmationCode());
    setTypedCode('');
  }, []);

  const stats = computeExamStats(questions, answers, reviewFlags);
  const codeMatches = typedCode.trim() === confirmationCode && confirmationCode.length === 4;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-background">
      <div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-10">
        {/* Top bar back link */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-[10px] font-black uppercase tracking-widest text-primary">
              Review &amp; Final Submission
            </span>
            <h1 className="mt-1 font-display text-2xl font-bold text-foreground">{title}</h1>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onReturnToExam}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-surface px-4 text-xs font-bold text-foreground shadow-xs hover:bg-surface-muted disabled:opacity-50"
          >
            <ArrowLeftIcon weight="bold" className="size-3.5" />
            Return to Questions
          </button>
        </div>

        {/* Section Card + Clickable Questions Breakdown (matching mentrily-test ExamSubmitView) */}
        <section className="overflow-hidden rounded-3xl border border-primary/25 bg-surface shadow-sm">
          <div className="flex flex-col justify-between gap-4 border-b border-border/80 px-5 py-5 sm:flex-row sm:items-center sm:px-8">
            <div className="flex items-center gap-4">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary text-lg font-black text-primary-foreground shadow-xs">
                A
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-xl font-bold text-foreground">
                    Assessment Breakdown
                  </h2>
                  <span className="rounded-lg border border-primary/20 bg-accent-lavender px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-primary">
                    Active
                  </span>
                </div>
                <p className="mt-1 text-xs font-semibold text-muted-ink">
                  {stats.answered} / {stats.total} Questions Attempted · Click any question card below to jump back and edit
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 text-center">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2">
                <div className="text-[10px] font-bold uppercase text-emerald-800">Answered</div>
                <div className="font-mono text-lg font-black text-emerald-900" data-testid="submit-answered-count">
                  {stats.answered}
                </div>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2">
                <div className="text-[10px] font-bold uppercase text-amber-800">Review</div>
                <div className="font-mono text-lg font-black text-amber-900" data-testid="submit-review-count">
                  {stats.markedForReview}
                </div>
              </div>
              <div className="rounded-xl border border-border bg-surface-muted px-3.5 py-2">
                <div className="text-[10px] font-bold uppercase text-muted-ink">Unanswered</div>
                <div className="font-mono text-lg font-black text-foreground" data-testid="submit-unanswered-count">
                  {stats.unanswered}
                </div>
              </div>
            </div>
          </div>

          <div className="px-5 py-6 sm:px-8">
            <h3 className="mb-4 text-[10px] font-black uppercase tracking-widest text-muted-ink">
              Questions Breakdown — Select a Question to Navigate
            </h3>

            <div className="flex flex-wrap gap-3">
              {questions.map((q, idx) => {
                const isCurrent = idx === currentIndex;
                const isReview = reviewFlags.has(q.id);
                const isAnswered = isQuestionAnswered(q, answers[q.id]);

                let cardStyle = 'border-border bg-surface-muted/50 text-muted-ink hover:border-primary/40';
                let statusLabel = 'Unanswered';
                if (isAnswered) {
                  cardStyle = 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:border-emerald-400';
                  statusLabel = 'Answered';
                }
                if (isReview) {
                  cardStyle = 'border-amber-200 bg-amber-50 text-amber-700 hover:border-amber-400';
                  statusLabel = 'Review';
                }
                if (isCurrent) {
                  cardStyle = 'border-primary/40 bg-accent-lavender/70 text-primary hover:border-primary';
                  statusLabel = isAnswered ? 'Active · Solved' : 'Active';
                }

                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => onSelectQuestion(idx)}
                    className={`flex min-w-[112px] cursor-pointer flex-col items-center gap-2 rounded-2xl border p-4 transition-all hover:scale-[1.02] active:scale-95 ${cardStyle}`}
                  >
                    <div className="flex size-10 items-center justify-center rounded-xl border border-black/5 bg-surface/80 font-mono text-sm font-black">
                      {idx + 1}
                    </div>
                    <span className="max-w-[110px] truncate text-[11px] font-bold text-foreground">
                      {q.title}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider">
                      {isReview && <FlagIcon weight="fill" className="size-3" />}
                      {isAnswered && !isReview && <CheckCircleIcon weight="fill" className="size-3" />}
                      {statusLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {(stats.unanswered > 0 || stats.markedForReview > 0) && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50/80 px-4 py-3 text-xs text-amber-900">
            <WarningIcon weight="duotone" className="mt-0.5 size-4 shrink-0 text-amber-700" />
            <span>
              You still have <strong>{stats.unanswered}</strong> unanswered and{' '}
              <strong>{stats.markedForReview}</strong> flagged question(s). Once you submit the final exam,
              answers are locked and cannot be edited.
            </span>
          </div>
        )}

        {/* Final Exam Submission Card (matching mentrily-test) */}
        <section className="rounded-3xl border border-border bg-surface p-6 shadow-sm sm:p-8">
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
            <div className="max-w-md">
              <h2 className="font-display text-2xl font-bold tracking-tight text-foreground">
                Final Exam Submission
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-muted-ink">
                Once you submit the final exam, you will not be able to return to any questions. Enter the 4-digit
                confirmation code to lock and record your responses.
              </p>
            </div>

            <div className="flex w-full flex-col gap-3 rounded-2xl border border-border bg-surface-muted/60 p-3 sm:flex-row sm:items-center md:w-auto">
              <div className="flex flex-col items-center px-3 sm:border-r sm:border-border">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-ink">
                  Final Code
                </span>
                <span
                  data-testid="exam-confirm-code-target"
                  className="font-mono text-lg font-black leading-none text-primary"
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
                placeholder="####"
                aria-label="Enter 4-digit final confirmation code"
                className="h-11 w-full rounded-xl border border-border bg-background text-center font-mono text-xl font-black text-foreground placeholder:text-muted-ink/40 focus:border-primary focus:outline-none sm:w-24"
              />
              <button
                type="button"
                disabled={!codeMatches || submitting}
                onClick={() => void onConfirmSubmit()}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 text-xs font-black uppercase tracking-wider text-primary-foreground shadow-sm transition hover:opacity-95 active:scale-95 disabled:opacity-45 sm:w-auto"
              >
                <PaperPlaneRightIcon weight="fill" className="size-4" />
                {submitting ? 'Submitting...' : 'Finish Now'}
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
