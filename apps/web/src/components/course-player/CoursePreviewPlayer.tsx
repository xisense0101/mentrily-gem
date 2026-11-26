'use client';

import { useEffect, useMemo, useState } from 'react';
import type { LessonBlock } from '@mentrily/contracts';
import type { SubmitCourseUnitResult } from '@/lib/courses/repository-parsers';
import { CaretLeftIcon } from '@phosphor-icons/react/dist/ssr/CaretLeft';
import { CaretRightIcon } from '@phosphor-icons/react/dist/ssr/CaretRight';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { ClockCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ClockCounterClockwise';
import { ListIcon } from '@phosphor-icons/react/dist/ssr/List';
import { XCircleIcon } from '@phosphor-icons/react/dist/ssr/XCircle';
import { XIcon } from '@phosphor-icons/react/dist/ssr/X';
import { BlockCanvasRenderer, type UnitSubmissionPayload } from './BlockCanvasRenderer';

export interface CoursePreviewUnit {
  id: string;
  title: string;
  estimatedMinutes: number;
  blocks: LessonBlock[];
}

export interface CoursePreviewSection {
  id: string;
  title: string;
  units: CoursePreviewUnit[];
}

interface SessionAttempt {
  summary: string;
  passed: boolean;
  timestamp: string;
}

interface CoursePreviewPlayerProps {
  courseTitle: string;
  sections: CoursePreviewSection[];
  initialUnitId?: string;
  completedUnitIds?: string[];
  onCompleteUnit?: (unitId: string) => void | Promise<void>;
  onSubmitUnit?: (
    unitId: string,
    payload: UnitSubmissionPayload,
  ) => Promise<SubmitCourseUnitResult | null | void> | SubmitCourseUnitResult | null | void;
  syncUnitToUrl?: boolean;
}

export function CoursePreviewPlayer({
  courseTitle,
  sections,
  initialUnitId,
  completedUnitIds = [],
  onCompleteUnit,
  onSubmitUnit,
  syncUnitToUrl = false,
}: CoursePreviewPlayerProps) {
  const units = useMemo(
    () =>
      sections.flatMap((section) =>
        section.units.map((unit) => ({
          ...unit,
          sectionId: section.id,
          sectionTitle: section.title,
        })),
      ),
    [sections],
  );

  const [currentId, setCurrentId] = useState(
    initialUnitId && units.some((unit) => unit.id === initialUnitId)
      ? initialUnitId
      : units[0]?.id ?? '',
  );
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<'question' | 'attempts'>('question');
  const [attemptsByUnit, setAttemptsByUnit] = useState<Record<string, SessionAttempt[]>>({});
  const [sessionCompletedIds, setSessionCompletedIds] = useState<string[]>([]);

  const currentIndex = Math.max(
    0,
    units.findIndex((unit) => unit.id === currentId),
  );
  const current = units[currentIndex];

  const completed = useMemo(
    () => new Set([...completedUnitIds, ...sessionCompletedIds]),
    [completedUnitIds, sessionCompletedIds],
  );

  useEffect(() => {
    if (window.innerWidth < 1024) setSidebarOpen(false);
  }, []);

  if (!current) {
    return (
      <div className="grid min-h-96 place-items-center text-sm text-muted-ink">
        This course has no units yet.
      </div>
    );
  }

  const selectUnit = (unitId: string) => {
    setCurrentId(unitId);
    setActiveTab('question');
    if (syncUnitToUrl) {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('unit', unitId);
      window.history.replaceState(window.history.state, '', nextUrl);
    }
  };

  const go = (index: number) => {
    const unit = units[index];
    if (unit) selectUnit(unit.id);
  };

  const markUnitCompleted = async (unitId: string) => {
    setSessionCompletedIds((prev) => (prev.includes(unitId) ? prev : [...prev, unitId]));
    await onCompleteUnit?.(unitId);
  };

  const recordAttempt = (unitId: string, attempt: SessionAttempt) => {
    setAttemptsByUnit((prev) => ({
      ...prev,
      [unitId]: [attempt, ...(prev[unitId] ?? [])],
    }));
  };

  const currentAttempts = attemptsByUnit[current.id] ?? [];
  const progressCount = Math.max(completed.size, currentIndex + 1);
  const progressPercent = Math.min(100, Math.round((progressCount / units.length) * 100));

  return (
    <div className="relative flex min-h-[760px] overflow-hidden rounded-[1.5rem] border border-border bg-surface shadow-[0_24px_70px_-45px_oklch(0.268_0.055_308_/_0.5)]">
      {sidebarOpen && (
        <>
          <button
            type="button"
            aria-label="Close course outline"
            onClick={() => setSidebarOpen(false)}
            className="absolute inset-0 z-10 bg-[#22192f]/25 backdrop-blur-[2px] lg:hidden"
          />
          <aside className="absolute inset-y-0 left-0 z-20 flex w-[290px] shrink-0 flex-col border-r border-border bg-surface shadow-xl lg:static lg:shadow-none">
            <div className="flex items-start justify-between border-b border-border p-5">
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-primary">
                  Course outline
                </p>
                <h2 className="mt-1 font-display text-lg font-black text-foreground">{courseTitle}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="Close course outline"
                className="grid size-9 place-items-center rounded-xl hover:bg-surface-muted lg:hidden"
              >
                <XIcon className="size-4" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto p-3" aria-label="Course outline">
              {sections.map((section, sectionIndex) => (
                <section key={section.id} className="mb-5">
                  <h3 className="px-2 text-[10px] font-black uppercase tracking-[.13em] text-muted-ink">
                    {sectionIndex + 1}. {section.title}
                  </h3>
                  <div className="mt-2 space-y-1">
                    {section.units.map((unit) => (
                      <button
                        key={unit.id}
                        type="button"
                        onClick={() => {
                          selectUnit(unit.id);
                          if (window.innerWidth < 1024) setSidebarOpen(false);
                        }}
                        className={`flex w-full items-center gap-2 rounded-xl px-3 py-3 text-left text-xs transition ${
                          unit.id === current.id
                            ? 'bg-[#22192f] font-bold text-white'
                            : 'text-muted-ink hover:bg-surface-muted'
                        }`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{unit.title}</span>
                          <span
                            className={`mt-1 block text-[9px] ${
                              unit.id === current.id ? 'text-white/60' : 'text-muted-ink'
                            }`}
                          >
                            {unit.estimatedMinutes} min
                          </span>
                        </span>
                        {completed.has(unit.id) && (
                          <CheckCircleIcon weight="fill" className="size-4 shrink-0 text-emerald-500" />
                        )}
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </nav>

            <div className="border-t border-border p-4">
              <div className="mb-2 flex justify-between text-[10px] font-bold text-foreground">
                <span>Course progress</span>
                <span>
                  {completed.size}/{units.length}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          </aside>
        </>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-14 flex-wrap items-center justify-between gap-3 border-b border-border px-3 py-2 sm:px-5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen((open) => !open)}
              className="grid size-10 place-items-center rounded-xl hover:bg-surface-muted"
              aria-label="Toggle course outline"
            >
              <ListIcon className="size-5" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-foreground">{current.sectionTitle}</p>
              <p className="text-[10px] text-muted-ink">
                Unit {currentIndex + 1} of {units.length}
              </p>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Unit view mode"
            className="inline-flex rounded-full border border-border bg-surface-muted p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'question'}
              onClick={() => setActiveTab('question')}
              className={`rounded-full px-3.5 py-1 text-xs font-bold transition ${
                activeTab === 'question'
                  ? 'bg-[#22192f] text-white shadow-xs'
                  : 'text-muted-ink hover:text-foreground'
              }`}
            >
              Question
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'attempts'}
              onClick={() => setActiveTab('attempts')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-bold transition ${
                activeTab === 'attempts'
                  ? 'bg-[#22192f] text-white shadow-xs'
                  : 'text-muted-ink hover:text-foreground'
              }`}
            >
              Attempts
              {currentAttempts.length > 0 && (
                <span className="rounded-full bg-primary px-1.5 py-0.2 text-[10px] text-white">
                  {currentAttempts.length}
                </span>
              )}
            </button>
          </div>

          <span className="rounded-full bg-accent-sage px-3 py-1 text-[10px] font-bold text-foreground">
            {current.estimatedMinutes} min
          </span>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {activeTab === 'question' ? (
            <BlockCanvasRenderer
              key={current.id}
              title={current.title}
              blocks={current.blocks}
              onComplete={() => markUnitCompleted(current.id)}
              onSubmitUnit={
                onSubmitUnit
                  ? async (payload) => {
                      const res = await onSubmitUnit(current.id, payload);
                      if (res?.passed) {
                        setSessionCompletedIds((prev) =>
                          prev.includes(current.id) ? prev : [...prev, current.id],
                        );
                      }
                      return res;
                    }
                  : undefined
              }
              onAttemptRecorded={(attempt) => recordAttempt(current.id, attempt)}
            />
          ) : (
            <div className="mx-auto max-w-3xl space-y-4 px-5 py-8 sm:px-8">
              <div className="flex items-center gap-2.5">
                <ClockCounterClockwiseIcon className="size-5 text-primary" />
                <h2 className="font-display text-xl font-bold text-foreground">
                  Session Attempts · {current.title}
                </h2>
              </div>
              {currentAttempts.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border bg-surface-muted/40 p-8 text-center text-sm text-muted-ink">
                  No submissions or code runs recorded in this session yet. Switch to Question to try this unit.
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {currentAttempts.map((attempt, index) => (
                    <li
                      key={`${attempt.timestamp}-${index}`}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4"
                    >
                      <div className="flex items-center gap-3">
                        {attempt.passed ? (
                          <CheckCircleIcon weight="fill" className="size-5 shrink-0 text-emerald-600" />
                        ) : (
                          <XCircleIcon weight="fill" className="size-5 shrink-0 text-rose-500" />
                        )}
                        <div>
                          <p className="text-sm font-bold text-foreground">{attempt.summary}</p>
                          <p className="text-xs text-muted-ink">{attempt.timestamp}</p>
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-3 py-1 text-[10px] font-black uppercase ${
                          attempt.passed
                            ? 'bg-emerald-500/15 text-emerald-700'
                            : 'bg-rose-500/15 text-rose-700'
                        }`}
                      >
                        {attempt.passed ? 'Passed' : 'Needs review'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <footer className="flex items-center justify-between border-t border-border bg-surface px-4 py-3">
          <button
            type="button"
            disabled={currentIndex === 0}
            onClick={() => go(currentIndex - 1)}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border px-4 text-xs font-bold text-foreground disabled:opacity-35"
          >
            <CaretLeftIcon className="size-4" />
            Previous
          </button>
          <button
            type="button"
            disabled={currentIndex === units.length - 1}
            onClick={() => go(currentIndex + 1)}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-35"
          >
            Next unit
            <CaretRightIcon className="size-4" />
          </button>
        </footer>
      </div>
    </div>
  );
}
