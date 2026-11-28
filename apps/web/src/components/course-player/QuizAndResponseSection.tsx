'use client';

import { useState } from 'react';
import type { LessonBlock } from '@mentrily/contracts';
import type { SubmitCourseUnitResult } from '@/lib/courses/repository-parsers';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowCounterClockwise';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { SparkleIcon } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { XCircleIcon } from '@phosphor-icons/react/dist/ssr/XCircle';
import { AppIcon } from '@/components/icons/AppIcon';

export interface OpenEndedAiGradingResult {
  score: number;
  feedback: string;
  passed: boolean;
  engine?: string;
}

export interface UnitSubmissionPayload {
  quizAnswers: Record<string, number | number[]>;
  openResponses: Record<string, string>;
  openResponse?: string;
  aiScore?: number;
  aiFeedback?: string;
}

function evaluateLocally(
  quizzes: Extract<LessonBlock, { type: 'quiz' }>[],
  quizAnswers: Record<string, number | number[]>,
  aiGrades: Record<string, OpenEndedAiGradingResult> = {},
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

  const aiGradeEntries = Object.values(aiGrades);
  const totalQuizzes = gradableCount || quizzes.length;
  let score = totalQuizzes > 0 ? Math.round((correctCount / totalQuizzes) * 100) : 100;
  let passed = gradableCount > 0 ? correctCount === gradableCount : true;
  let message =
    gradableCount === 0
      ? 'Response recorded.'
      : passed
        ? `All ${totalQuizzes} check${totalQuizzes === 1 ? '' : 's'} passed!`
        : `${correctCount} of ${totalQuizzes} correct. Review highlighted choices and try again.`;

  if (gradableCount === 0 && aiGradeEntries.length > 0) {
    score = Math.round(aiGradeEntries.reduce((sum, entry) => sum + entry.score, 0) / aiGradeEntries.length);
    passed = aiGradeEntries.every((entry) => entry.passed);
    message = passed ? 'AI rubric check passed!' : 'Review the AI rubric feedback below and refine your response.';
  }

  return {
    passed,
    score,
    quizzes: feedback,
    totalQuizzes,
    correctCount,
    message,
  };
}

export function QuizAndResponseSection({
  blocks,
  onSubmitUnit,
  onSubmit,
  onComplete,
  onAttemptRecorded,
  organizationId,
  compact = false,
  initialQuizAnswers,
  initialOpenResponses,
  onAnswersChange,
  hideSubmitControls = false,
  hideQuestionHeader = false,
  readOnly = false,
}: {
  blocks: LessonBlock[];
  onSubmitUnit?: (
    payload: UnitSubmissionPayload,
  ) => Promise<SubmitCourseUnitResult | null | void> | SubmitCourseUnitResult | null | void;
  onSubmit?: (
    payload: UnitSubmissionPayload,
  ) => Promise<SubmitCourseUnitResult | null | void> | SubmitCourseUnitResult | null | void;
  onComplete?: () => void | Promise<void>;
  onAttemptRecorded?: (attempt: { summary: string; passed: boolean; timestamp: string }) => void;
  organizationId?: string;
  compact?: boolean;
  initialQuizAnswers?: Record<string, number | number[]>;
  initialOpenResponses?: Record<string, string>;
  onAnswersChange?: (payload: {
    quizAnswers: Record<string, number | number[]>;
    openResponses: Record<string, string>;
  }) => void;
  hideSubmitControls?: boolean;
  hideQuestionHeader?: boolean;
  readOnly?: boolean;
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

  const [quizAnswers, setQuizAnswers] = useState<Record<string, number | number[]>>(
    () => initialQuizAnswers ?? {},
  );
  const [openResponses, setOpenResponses] = useState<Record<string, string>>(
    () => initialOpenResponses ?? {},
  );
  const [aiGrades, setAiGrades] = useState<Record<string, OpenEndedAiGradingResult>>({});
  const [aiGradingNotices, setAiGradingNotices] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submissionResult, setSubmissionResult] = useState<SubmitCourseUnitResult | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  if (interactiveBlocks.length === 0) return null;

  const submitHandler = onSubmitUnit ?? onSubmit;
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
    setAiGrades({});
    setAiGradingNotices({});
    setSubmissionResult(null);
    setSubmitError(null);
  };

  const gradeOpenEndedBlocks = async (): Promise<Record<string, OpenEndedAiGradingResult>> => {
    const gradedByBlock: Record<string, OpenEndedAiGradingResult> = {};
    const notices: Record<string, string> = {};

    for (const block of openBlocks) {
      const rawRubric = block.rubric.trim();
      const responseText = (openResponses[block.id] ?? '').trim();
      if (!rawRubric || !responseText) continue;

      const promptText =
        block.prompt.trim().length >= 3 ? block.prompt.trim() : 'Write a thorough explanation for this prompt.';
      const rubricText = rawRubric.length >= 3 ? rawRubric : `${rawRubric} rubric`;

      try {
        const res = await authorizedApiFetch('/v1/ai/grade-open-ended', {
          method: 'POST',
          body: JSON.stringify({
            ...(organizationId ? { organizationId } : {}),
            prompt: promptText,
            rubric: rubricText,
            responseText,
          }),
        });
        if (!res.ok) {
          notices[block.id] = `AI rubric grading unavailable (HTTP ${res.status}). Response recorded without AI score.`;
          continue;
        }
        const data = (await res.json()) as Partial<OpenEndedAiGradingResult>;
        if (
          typeof data.score === 'number' &&
          typeof data.feedback === 'string' &&
          typeof data.passed === 'boolean'
        ) {
          gradedByBlock[block.id] = {
            score: data.score,
            feedback: data.feedback,
            passed: data.passed,
            ...(typeof data.engine === 'string' ? { engine: data.engine } : {}),
          };
        }
      } catch {
        notices[block.id] = 'AI rubric grading service unreachable. Response recorded without AI score.';
      }
    }

    setAiGrades(gradedByBlock);
    setAiGradingNotices(notices);
    return gradedByBlock;
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      const gradedOpenBlocks = await gradeOpenEndedBlocks();
      const primaryOpen = openBlocks[0];
      const primaryGrade = primaryOpen ? gradedOpenBlocks[primaryOpen.id] : undefined;

      const payload: UnitSubmissionPayload = {
        quizAnswers,
        openResponses,
        ...(primaryOpen
          ? {
              openResponse: openResponses[primaryOpen.id] ?? '',
              ...(primaryGrade
                ? {
                    aiScore: primaryGrade.score,
                    aiFeedback: primaryGrade.feedback,
                  }
                : {}),
            }
          : {}),
      };

      const serverResult = submitHandler ? await submitHandler(payload) : null;
      const resolved = serverResult ?? evaluateLocally(quizBlocks, quizAnswers, gradedOpenBlocks);
      setSubmissionResult(resolved);

      onAttemptRecorded?.({
        summary:
          resolved.totalQuizzes > 0
            ? `Quiz submission · ${resolved.correctCount}/${resolved.totalQuizzes} (${resolved.score}%)`
            : primaryGrade
              ? `Written response · ${primaryGrade.score}% (${primaryGrade.passed ? 'Passed' : 'Needs review'})`
              : 'Written response submitted',
        passed: resolved.passed,
        timestamp: new Date().toLocaleTimeString(),
      });

      if (resolved.passed && !submitHandler) {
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
                {hideQuestionHeader ? (
                  <h3 className="text-xs font-black uppercase tracking-widest text-muted-ink">
                    {readOnly
                      ? 'Submitted Answer'
                      : isMultiple
                        ? 'Select all correct answers'
                        : 'Select the best answer'}
                  </h3>
                ) : (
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
                )}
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
                      disabled={readOnly}
                      onClick={() => {
                        setSubmissionResult(null);
                        setQuizAnswers((prev) => {
                          const next = !isMultiple
                            ? { ...prev, [block.id]: idx }
                            : {
                                ...prev,
                                [block.id]: (Array.isArray(prev[block.id])
                                  ? (prev[block.id] as number[])
                                  : []
                                ).includes(idx)
                                  ? (prev[block.id] as number[]).filter((v) => v !== idx)
                                  : [
                                      ...(Array.isArray(prev[block.id])
                                        ? (prev[block.id] as number[])
                                        : []),
                                      idx,
                                    ],
                              };
                          onAnswersChange?.({ quizAnswers: next, openResponses });
                          return next;
                        });
                      }}
                      className={`group flex min-h-14 w-full items-start gap-3.5 rounded-2xl border-2 px-4 py-4 text-left text-sm font-medium transition-all ${
                        active
                          ? 'border-primary bg-accent-lavender/70 text-foreground ring-1 ring-primary/30'
                          : 'border-border/80 bg-background text-foreground hover:border-primary/40 hover:bg-surface-muted/40'
                      }`}
                    >
                      <span
                        className={`mt-0.5 grid size-6 shrink-0 place-items-center border-2 transition-colors ${
                          isMultiple ? 'rounded-md' : 'rounded-full'
                        } ${active ? 'border-primary bg-primary text-white' : 'border-border group-hover:border-primary/40'}`}
                      >
                        {isMultiple ? (
                          active ? '✓' : ''
                        ) : (
                          <span className={`size-2.5 rounded-full bg-white transition-opacity ${active ? 'opacity-100' : 'opacity-0'}`} />
                        )}
                      </span>
                      <span className="flex-1 leading-relaxed">{choice}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        }

        const aiGrade = aiGrades[block.id];
        const aiNotice = aiGradingNotices[block.id];

        return (
          <div key={block.id} className="rounded-2xl border-2 border-border bg-surface p-5 shadow-xs">
            {hideQuestionHeader ? (
              <h3 className="text-xs font-black uppercase tracking-widest text-muted-ink">
                Written Response
              </h3>
            ) : (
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
            )}
            <textarea
              disabled={readOnly}
              value={openResponses[block.id] ?? ''}
              onChange={(e) => {
                const nextValue = e.target.value;
                setSubmissionResult(null);
                setAiGrades((prev) => {
                  if (!prev[block.id]) return prev;
                  const next = { ...prev };
                  delete next[block.id];
                  return next;
                });
                setAiGradingNotices((prev) => {
                  if (!prev[block.id]) return prev;
                  const next = { ...prev };
                  delete next[block.id];
                  return next;
                });
                setOpenResponses((prev) => {
                  const next = { ...prev, [block.id]: nextValue };
                  onAnswersChange?.({ quizAnswers, openResponses: next });
                  return next;
                });
              }}
              rows={compact ? 5 : 8}
              placeholder="Write your response…"
              className="mt-4 w-full rounded-2xl border border-border bg-background p-3.5 text-sm outline-none"
            />
            {aiGrade && (
              <div
                data-testid={`ai-rubric-feedback-${block.id}`}
                className={`mt-3 rounded-2xl border-2 p-4 text-sm ${
                  aiGrade.passed
                    ? 'border-emerald-300 bg-emerald-50/75 text-emerald-950'
                    : 'border-amber-300 bg-amber-50/80 text-amber-950'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider">
                    <SparkleIcon weight="fill" className="size-4 text-primary" />
                    AI Rubric Feedback
                  </span>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase ${
                        aiGrade.passed
                          ? 'bg-emerald-600/15 text-emerald-800'
                          : 'bg-amber-600/15 text-amber-800'
                      }`}
                    >
                      {aiGrade.passed ? 'Passed' : 'Needs Review'}
                    </span>
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-black">
                      Score: {aiGrade.score}/100
                    </span>
                  </div>
                </div>
                <p className="mt-2 leading-relaxed">{aiGrade.feedback}</p>
              </div>
            )}
            {!aiGrade && aiNotice && (
              <p className="mt-2.5 rounded-xl border border-border bg-background px-3 py-2 text-xs font-medium text-muted-ink">
                {aiNotice}
              </p>
            )}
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

      {!hideSubmitControls && (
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
      )}
    </div>
  );
}
