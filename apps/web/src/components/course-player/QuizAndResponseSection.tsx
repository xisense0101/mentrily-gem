'use client';

import { useState } from 'react';
import type { LessonBlock } from '@mentrily/contracts';
import type { SubmitCourseUnitResult } from '@/lib/courses/repository-parsers';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowCounterClockwise';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { XCircleIcon } from '@phosphor-icons/react/dist/ssr/XCircle';
import { AppIcon } from '@/components/icons/AppIcon';

export interface UnitSubmissionPayload {
  quizAnswers: Record<string, number | number[]>;
  openResponses: Record<string, string>;
}

function evaluateLocally(
  quizzes: Extract<LessonBlock, { type: 'quiz' }>[],
  quizAnswers: Record<string, number | number[]>,
): SubmitCourseUnitResult {
  const feedback: Record<string, { correct: boolean }> = {};
  let gradableCount = 0;
  let correctCount = 0;

  for (const quiz of quizzes) {
    const answer = quizAnswers[quiz.id];
    if (quiz.selectionMode === 'multiple' && Array.isArray(quiz.correctIndexes)) {
      gradableCount += 1;
      const expected = [...new Set(quiz.correctIndexes)].sort((a, b) => a - b);
      const actual = Array.isArray(answer) ? [...new Set(answer)].sort((a, b) => a - b) : [];
      const isCorrect =
        expected.length === actual.length && expected.every((val, idx) => val === actual[idx]);
      feedback[quiz.id] = { correct: isCorrect };
      if (isCorrect) correctCount += 1;
    } else if (quiz.selectionMode === 'single' && typeof quiz.correctIndex === 'number') {
      gradableCount += 1;
      const isCorrect = answer === quiz.correctIndex;
      feedback[quiz.id] = { correct: isCorrect };
      if (isCorrect) correctCount += 1;
    }
  }

  const totalQuizzes = gradableCount || quizzes.length;
  const score = totalQuizzes > 0 ? Math.round((correctCount / totalQuizzes) * 100) : 100;
  const passed = gradableCount > 0 ? correctCount === gradableCount : true;

  return {
    passed,
    score,
    quizzes: feedback,
    totalQuizzes,
    correctCount,
    message:
      gradableCount === 0
        ? 'Response recorded.'
        : passed
          ? `All ${totalQuizzes} check${totalQuizzes === 1 ? '' : 's'} passed!`
          : `${correctCount} of ${totalQuizzes} correct. Review highlighted choices and try again.`,
  };
}

export function QuizAndResponseSection({
  blocks,
  onSubmitUnit,
  onComplete,
  onAttemptRecorded,
  compact = false,
}: {
  blocks: LessonBlock[];
  onSubmitUnit?: (
    payload: UnitSubmissionPayload,
  ) => Promise<SubmitCourseUnitResult | null | void> | SubmitCourseUnitResult | null | void;
  onComplete?: () => void | Promise<void>;
  onAttemptRecorded?: (attempt: { summary: string; passed: boolean; timestamp: string }) => void;
  compact?: boolean;
}) {
  const interactiveBlocks = blocks.filter(
    (b): b is Extract<LessonBlock, { type: 'quiz' | 'open_ended' }> =>
      b.type === 'quiz' || b.type === 'open_ended',
  );
  const quizBlocks = interactiveBlocks.filter(
    (b): b is Extract<LessonBlock, { type: 'quiz' }> => b.type === 'quiz',
  );
  const openBlocks = interactiveBlocks.filter(
    (b): b is Extract<LessonBlock, { type: 'open_ended' }> => b.type === 'open_ended',
  );

  const [quizAnswers, setQuizAnswers] = useState<Record<string, number | number[]>>({});
  const [openResponses, setOpenResponses] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submissionResult, setSubmissionResult] = useState<SubmitCourseUnitResult | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  if (interactiveBlocks.length === 0) return null;

  const allAnswered =
    quizBlocks.every((q) => {
      const ans = quizAnswers[q.id];
      return q.selectionMode === 'multiple'
        ? Array.isArray(ans) && ans.length > 0
        : typeof ans === 'number';
    }) &&
    openBlocks.every((o) => (openResponses[o.id] ?? '').trim().length > 0);

  const handleReset = () => {
    setQuizAnswers({});
    setOpenResponses({});
    setSubmissionResult(null);
    setSubmitError(null);
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      const serverResult = onSubmitUnit
        ? await onSubmitUnit({ quizAnswers, openResponses })
        : null;
      const resolved = serverResult ?? evaluateLocally(quizBlocks, quizAnswers);
      setSubmissionResult(resolved);

      onAttemptRecorded?.({
        summary:
          resolved.totalQuizzes > 0
            ? `Quiz submission · ${resolved.correctCount}/${resolved.totalQuizzes} (${resolved.score}%)`
            : 'Written response submitted',
        passed: resolved.passed,
        timestamp: new Date().toLocaleTimeString(),
      });

      if (resolved.passed && !onSubmitUnit) {
        await onComplete?.();
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not submit answers.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={compact ? 'space-y-4' : 'mx-auto max-w-2xl space-y-5'}>
      {interactiveBlocks.map((block) => {
        if (block.type === 'quiz') {
          const isMultiple = block.selectionMode === 'multiple';
          const current = quizAnswers[block.id];
          const selectedIndexes = isMultiple
            ? Array.isArray(current)
              ? current
              : []
            : typeof current === 'number'
              ? [current]
              : [];
          const quizFeedback = submissionResult?.quizzes[block.id];

          return (
            <div
              key={block.id}
              className={`rounded-2xl border-2 bg-surface p-5 shadow-xs transition ${
                quizFeedback
                  ? quizFeedback.correct
                    ? 'border-emerald-400'
                    : 'border-rose-400'
                  : 'border-border'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <AppIcon icon="streamline-plump-color:empty-clipboard-flat" className="size-10 shrink-0" />
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-wider text-primary">
                      {isMultiple ? 'Multiple Select' : 'Single Choice'}
                    </span>
                    <h2 className="mt-0.5 text-base font-black text-foreground sm:text-lg">
                      {block.question || 'Select the best answer'}
                    </h2>
                  </div>
                </div>
                {quizFeedback && (
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-black uppercase ${
                      quizFeedback.correct
                        ? 'bg-emerald-500/15 text-emerald-700'
                        : 'bg-rose-500/15 text-rose-700'
                    }`}
                  >
                    {quizFeedback.correct ? (
                      <CheckCircleIcon weight="fill" className="size-3.5" />
                    ) : (
                      <XCircleIcon weight="fill" className="size-3.5" />
                    )}
                    {quizFeedback.correct ? 'Correct' : 'Incorrect'}
                  </span>
                )}
              </div>

              <div className="mt-4 space-y-2.5">
                {block.choices.map((choice, idx) => {
                  const active = selectedIndexes.includes(idx);
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setSubmissionResult(null);
                        setQuizAnswers((prev) => {
                          if (!isMultiple) {
                            return { ...prev, [block.id]: idx };
                          }
                          const prevList = Array.isArray(prev[block.id]) ? (prev[block.id] as number[]) : [];
                          const nextList = prevList.includes(idx)
                            ? prevList.filter((v) => v !== idx)
                            : [...prevList, idx];
                          return { ...prev, [block.id]: nextList };
                        });
                      }}
                      className={`flex min-h-12 w-full items-center gap-3 rounded-2xl border-2 px-4 py-2.5 text-left text-sm font-semibold transition ${
                        active
                          ? 'border-primary bg-accent-lavender/70 text-primary'
                          : 'border-border bg-background text-foreground hover:border-primary/40'
                      }`}
                    >
                      <span
                        className={`grid size-6 shrink-0 place-items-center text-xs font-black ${
                          isMultiple ? 'rounded-md' : 'rounded-full'
                        } border-2 ${active ? 'border-primary bg-primary text-white' : 'border-muted-ink/40'}`}
                      >
                        {String.fromCharCode(65 + idx)}
                      </span>
                      <span className="flex-1">{choice}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        }

        return (
          <div key={block.id} className="rounded-2xl border-2 border-border bg-surface p-5 shadow-xs">
            <div className="flex items-start gap-3">
              <AppIcon icon="streamline-plump-color:pencil-square-flat" className="size-10 shrink-0" />
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-primary">
                  Written Reflection
                </span>
                <h2 className="mt-0.5 text-base font-black text-foreground sm:text-lg">
                  {block.prompt || 'Write your response'}
                </h2>
              </div>
            </div>
            <textarea
              value={openResponses[block.id] ?? ''}
              onChange={(e) => {
                setSubmissionResult(null);
                setOpenResponses((prev) => ({ ...prev, [block.id]: e.target.value }));
              }}
              rows={compact ? 5 : 8}
              placeholder="Write your response…"
              className="mt-4 w-full rounded-2xl border border-border bg-background p-3.5 text-sm outline-none"
            />
          </div>
        );
      })}

      {submitError && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 p-3.5 text-xs font-bold text-rose-700">
          {submitError}
        </div>
      )}

      {submissionResult && (
        <div
          className={`rounded-2xl border-2 p-4 text-sm ${
            submissionResult.passed
              ? 'border-emerald-300 bg-emerald-50/70 text-emerald-900'
              : 'border-rose-300 bg-rose-50/70 text-rose-900'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-bold">
              {submissionResult.message ??
                (submissionResult.passed ? 'Submission passed!' : 'Some answers need review.')}
            </p>
            <span className="rounded-full bg-white px-3 py-0.5 text-xs font-black">
              Score: {submissionResult.score}%
            </span>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={handleReset}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-surface px-4 text-xs font-bold text-muted-ink hover:text-foreground"
        >
          <ArrowCounterClockwiseIcon className="size-4" />
          Reset
        </button>
        <button
          type="button"
          disabled={!allAnswered || submitting}
          onClick={handleSubmit}
          className="min-h-11 flex-1 rounded-xl bg-primary px-6 text-sm font-bold text-primary-foreground shadow-xs hover:opacity-95 disabled:opacity-40 sm:flex-none"
        >
          {submitting ? 'Submitting…' : 'Submit Answer'}
        </button>
      </div>
    </div>
  );
}
