'use client';

import { useState } from 'react';
import { CaretLeftIcon } from '@phosphor-icons/react/dist/ssr/CaretLeft';
import { CaretRightIcon } from '@phosphor-icons/react/dist/ssr/CaretRight';
import { FlagIcon } from '@phosphor-icons/react/dist/ssr/Flag';
import { computeExamStats, isQuestionAnswered } from './exam-helpers';
import type { ExamAnswerMap, ExamQuestion } from './types';

export interface ExamSidebarProps {
  questions: ExamQuestion[];
  currentIndex: number;
  answers: ExamAnswerMap;
  reviewFlags: ReadonlySet<string>;
  collapsed: boolean;
  hidden?: boolean;
  onToggleCollapse: () => void;
  onToggleHidden?: () => void;
  onSelectQuestion: (index: number) => void;
}

export function ExamSidebar({
  questions,
  currentIndex,
  answers,
  reviewFlags,
  collapsed,
  hidden: controlledHidden,
  onToggleCollapse,
  onToggleHidden,
  onSelectQuestion,
}: ExamSidebarProps) {
  const [internalHidden, setInternalHidden] = useState(false);
  const hidden = controlledHidden ?? internalHidden;
  const toggleHidden = onToggleHidden ?? (() => setInternalHidden((h) => !h));
  const stats = computeExamStats(questions, answers, reviewFlags);

  return (
    <>
      <aside
        aria-label="Question palette"
        className={`relative z-40 flex h-full shrink-0 flex-col overflow-visible border-r border-border bg-surface transition-all duration-300 ease-in-out ${
          hidden ? 'w-0 border-none' : collapsed ? 'w-16' : 'w-[min(16.5rem,calc(100vw-24px))]'
        }`}
      >
        <div className={`flex h-full flex-col ${hidden ? 'hidden' : 'flex'}`}>
          {/* Floating Middle-Right Control Handles (matching mentrily-test) */}
          <div className="absolute -right-4 top-1/2 z-[100] flex -translate-y-1/2 flex-col items-center gap-3">
            <button
              type="button"
              onClick={onToggleCollapse}
              title={collapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
              aria-label={collapsed ? 'Expand question palette' : 'Collapse question palette'}
              className="flex size-8 cursor-pointer items-center justify-center rounded-full border border-border bg-surface text-muted-ink shadow-lg transition-all hover:scale-110 hover:text-primary active:scale-95"
            >
              <CaretLeftIcon
                weight="bold"
                className={`size-4 transition-transform duration-300 ${collapsed ? 'rotate-180' : ''}`}
              />
            </button>

            <button
              type="button"
              onClick={toggleHidden}
              title="Hide Sidebar"
              aria-label="Hide question palette"
              className="flex h-16 w-8 cursor-pointer items-center justify-center rounded-full border border-border bg-surface text-muted-ink shadow-lg transition-all hover:scale-105 hover:text-primary active:scale-95"
            >
              <CaretLeftIcon weight="bold" className="size-3.5" />
            </button>
          </div>

          {/* Scrollable Section Card + Question Grid */}
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-2">
            <div
              className={`rounded-2xl border border-border/80 bg-surface-muted/45 p-2 transition-all ${
                collapsed ? 'px-1' : 'px-2.5'
              }`}
            >
              <div className={`flex items-center ${collapsed ? 'mb-2 justify-center' : 'mb-3 gap-2'}`}>
                <div
                  className={`flex items-center justify-center rounded-lg border border-border bg-surface font-black text-primary shadow-xs ${
                    collapsed ? 'size-10 text-sm' : 'size-7 text-xs'
                  }`}
                >
                  A
                </div>
                {!collapsed && (
                  <div className="flex min-w-0 flex-1 items-center justify-between gap-1">
                    <h3 className="truncate text-[11px] font-black uppercase tracking-widest text-muted-ink">
                      Questions
                    </h3>
                    <span className="font-mono text-[10px] font-bold text-primary">
                      {stats.answered}/{stats.total}
                    </span>
                  </div>
                )}
              </div>

              <div className={`grid gap-1.5 ${collapsed ? 'grid-cols-1 justify-items-center' : 'grid-cols-5'}`}>
                {questions.map((q, idx) => {
                  const isCurrent = idx === currentIndex;
                  const isReview = reviewFlags.has(q.id);
                  const isAnswered = isQuestionAnswered(q, answers[q.id]);

                  let cellClasses = 'border-border bg-surface text-muted-ink hover:border-primary/40 hover:text-foreground';
                  if (isReview) {
                    cellClasses = 'border-amber-300 bg-amber-50 text-amber-700';
                  } else if (isAnswered) {
                    cellClasses = 'border-emerald-300 bg-emerald-50 text-emerald-700';
                  }
                  if (isCurrent) {
                    cellClasses = 'z-10 scale-110 border-primary bg-primary text-primary-foreground shadow-md shadow-primary/20';
                  }

                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => onSelectQuestion(idx)}
                      aria-label={`Question ${idx + 1}: ${q.title}`}
                      aria-current={isCurrent ? 'step' : undefined}
                      title={collapsed ? `Question ${idx + 1}: ${q.title}` : `Question ${idx + 1}`}
                      className={`relative flex size-8 cursor-pointer items-center justify-center rounded-lg border font-mono text-xs font-bold transition-all hover:scale-110 active:scale-95 ${cellClasses}`}
                    >
                      {idx + 1}
                      {isReview && (
                        <FlagIcon
                          weight="fill"
                          className={`absolute -right-1 -top-1 size-2.5 ${
                            isCurrent ? 'text-amber-300' : 'text-amber-600'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Footer / Legend */}
          {!collapsed && (
            <div className="border-t border-border bg-surface px-4 py-3.5">
              <div className="grid grid-cols-2 gap-2 text-[9px] font-black uppercase tracking-tight text-muted-ink">
                <div className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-emerald-500" />
                  <span>Solved ({stats.answered})</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-amber-500" />
                  <span>Review ({stats.markedForReview})</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-slate-300" />
                  <span>Skipped ({stats.unanswered})</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-primary" />
                  <span>Current</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Fixed Left Show Sidebar Pill (when hidden) */}
      {hidden && (
        <div className="fixed left-0 top-1/2 z-[100] -translate-y-1/2">
          <button
            type="button"
            onClick={toggleHidden}
            title="Show Sidebar"
            aria-label="Show question palette"
            className="flex h-16 w-8 cursor-pointer items-center justify-center rounded-r-full border border-border bg-surface text-muted-ink shadow-lg transition-[transform,color] duration-200 hover:scale-105 hover:text-primary active:scale-95"
          >
            <CaretRightIcon weight="bold" className="size-3.5" />
          </button>
        </div>
      )}
    </>
  );
}
