'use client';

import { useMemo, useState } from 'react';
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
  className?: string;
}

export function CoursePreviewPlayer({
  courseTitle,
  sections,
  initialUnitId,
  completedUnitIds = [],
  onCompleteUnit,
  onSubmitUnit,
  syncUnitToUrl = false,
  className = '',
}: CoursePreviewPlayerProps) {
  const units = useMemo(
    () =>
      sections.flatMap((section, sectionIdx) =>
        section.units.map((unit) => ({
          ...unit,
          sectionId: section.id,
          sectionTitle: section.title,
          sectionIdx,
        })),
      ),
    [sections],
  );

  const [currentId, setCurrentId] = useState(
    initialUnitId && units.some((unit) => unit.id === initialUnitId)
      ? initialUnitId
      : units[0]?.id ?? '',
  );
  // Slide-over drawer matching mentrily-test: starts collapsed so SplitPane uses full width.
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarSectionIdx, setSidebarSectionIdx] = useState<number | null>(null);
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

  if (!current) {
    return (
      <div className="grid min-h-80 place-items-center text-sm text-muted-ink">
        This course has no units yet.
      </div>
    );
  }

  const activeSectionIdx = sidebarSectionIdx ?? current.sectionIdx;
  const displayedSection = sections[Math.max(0, Math.min(sections.length - 1, activeSectionIdx))];

  const selectUnit = (unitId: string) => {
    setCurrentId(unitId);
    setSidebarSectionIdx(null);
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

  const leftHeader = (
    <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border bg-surface px-2.5 sm:px-3">
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          data-element-id="starter-unit-sidebar-toggle"
          onClick={() => setSidebarOpen((open) => !open)}
          className={`grid size-8 shrink-0 place-items-center rounded-lg transition hover:bg-surface-muted active:scale-95 ${
            sidebarOpen ? 'bg-accent-lavender text-primary' : 'text-muted-ink'
          }`}
          aria-label="Toggle course outline"
        >
          <ListIcon className="size-4.5" />
        </button>
        <span aria-hidden="true" className="h-5 w-px bg-border" />
        <div
          role="tablist"
          aria-label="Unit view mode"
          className="flex min-w-0 items-center gap-0.5 rounded-lg border border-border bg-surface-muted/70 p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'question'}
            onClick={() => setActiveTab('question')}
            className={`h-7 rounded-md px-2.5 text-[10px] font-black uppercase tracking-[.12em] transition ${
              activeTab === 'question'
                ? 'bg-surface text-primary shadow-xs ring-1 ring-black/5'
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
            className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[10px] font-black uppercase tracking-[.12em] transition ${
              activeTab === 'attempts'
                ? 'bg-surface text-primary shadow-xs ring-1 ring-black/5'
                : 'text-muted-ink hover:text-foreground'
            }`}
          >
            Attempts
            {currentAttempts.length > 0 && (
              <span className="rounded-full bg-primary px-1.5 py-0.5 text-[9px] leading-none text-white">
                {currentAttempts.length}
              </span>
            )}
          </button>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <span className="hidden text-[10px] font-bold text-muted-ink sm:inline">
          {currentIndex + 1}/{units.length}
        </span>
        <span className="rounded-full bg-accent-sage px-2.5 py-0.5 text-[10px] font-bold text-foreground">
          {current.estimatedMinutes}m
        </span>
      </div>
    </header>
  );

  const leftFooter = (
    <footer className="flex h-13 shrink-0 items-center justify-between gap-2 border-t border-border bg-surface px-3">
      <button
        type="button"
        disabled={currentIndex === 0}
        onClick={() => go(currentIndex - 1)}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-bold text-foreground transition hover:bg-surface-muted active:scale-95 disabled:pointer-events-none disabled:opacity-35"
      >
        <CaretLeftIcon className="size-3.5" />
        Previous
      </button>
      <span className="truncate text-[10px] font-bold text-muted-ink">
        {current.sectionTitle}
      </span>
      <button
        type="button"
        disabled={currentIndex === units.length - 1}
        onClick={() => go(currentIndex + 1)}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-bold text-primary-foreground shadow-xs transition hover:-translate-y-0.5 hover:opacity-95 active:scale-95 disabled:pointer-events-none disabled:opacity-35"
      >
        Next
        <CaretRightIcon className="size-3.5" />
      </button>
    </footer>
  );

  const attemptsPanel = (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <ClockCounterClockwiseIcon className="size-4 text-primary" />
        <h2 className="font-display text-base font-bold text-foreground">
          Attempts · {current.title}
        </h2>
      </div>
      {currentAttempts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface-muted/40 p-6 text-center text-xs text-muted-ink">
          No submissions or code runs recorded in this session yet. Switch back to Question to run or submit.
        </div>
      ) : (
        <ul className="space-y-2">
          {currentAttempts.map((attempt, index) => (
            <li
              key={`${attempt.timestamp}-${index}`}
              className="flex items-center justify-between gap-2.5 rounded-xl border border-border bg-background p-3"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                {attempt.passed ? (
                  <CheckCircleIcon weight="fill" className="size-4 shrink-0 text-emerald-600" />
                ) : (
                  <XCircleIcon weight="fill" className="size-4 shrink-0 text-rose-500" />
                )}
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-foreground">{attempt.summary}</p>
                  <p className="text-[10px] text-muted-ink">{attempt.timestamp}</p>
                </div>
              </div>
              <span
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-[9px] font-black uppercase ${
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
  );

  return (
    <div
      className={`relative flex h-[740px] min-h-0 overflow-hidden rounded-2xl border border-border bg-surface shadow-sm ${className}`}
    >
      {/* Slide-over UnitSidebar matching mentrily-test */}
      {sidebarOpen && (
        <>
          <button
            type="button"
            aria-label="Close course outline"
            onClick={() => setSidebarOpen(false)}
            className="absolute inset-0 z-40 bg-[#22192f]/20 backdrop-blur-[1px]"
          />
          <aside className="absolute inset-y-0 left-0 z-50 flex w-[min(300px,calc(100vw-24px))] flex-col border-r border-border bg-surface shadow-2xl">
            <div className="flex items-start justify-between border-b border-border p-4">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-wider text-primary">
                  Course outline
                </p>
                <h2 className="mt-0.5 truncate font-display text-base font-black text-foreground">
                  {courseTitle}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="Close course outline"
                className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-ink hover:bg-surface-muted hover:text-foreground"
              >
                <XIcon className="size-4" />
              </button>
            </div>

            {sections.length > 1 && displayedSection && (
              <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-muted/50 px-3 py-2">
                <button
                  type="button"
                  disabled={activeSectionIdx <= 0}
                  onClick={() => setSidebarSectionIdx(Math.max(0, activeSectionIdx - 1))}
                  aria-label="Previous section"
                  className="grid size-7 place-items-center rounded-lg border border-border bg-surface text-foreground disabled:opacity-35"
                >
                  <CaretLeftIcon className="size-3.5" />
                </button>
                <div className="min-w-0 text-center">
                  <p className="truncate text-[11px] font-black text-foreground">
                    {activeSectionIdx + 1}. {displayedSection.title}
                  </p>
                  <p className="text-[9px] font-bold uppercase tracking-wider text-muted-ink">
                    {displayedSection.units.length} Units
                  </p>
                </div>
                <button
                  type="button"
                  disabled={activeSectionIdx >= sections.length - 1}
                  onClick={() => setSidebarSectionIdx(Math.min(sections.length - 1, activeSectionIdx + 1))}
                  aria-label="Next section"
                  className="grid size-7 place-items-center rounded-lg border border-border bg-surface text-foreground disabled:opacity-35"
                >
                  <CaretRightIcon className="size-3.5" />
                </button>
              </div>
            )}

            <nav className="flex-1 overflow-y-auto p-2.5" aria-label="Course outline">
              {(displayedSection ? [displayedSection] : sections).map((section) => (
                <section key={section.id} className="space-y-1">
                  {sections.length === 1 && (
                    <h3 className="px-2 pb-1 text-[10px] font-black uppercase tracking-[.12em] text-muted-ink">
                      {section.title}
                    </h3>
                  )}
                  {section.units.map((unit) => {
                    const active = unit.id === current.id;
                    return (
                      <button
                        key={unit.id}
                        type="button"
                        onClick={() => {
                          selectUnit(unit.id);
                          setSidebarOpen(false);
                        }}
                        className={`flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs transition ${
                          active
                            ? 'border-l-4 border-l-primary bg-accent-lavender/70 font-bold text-foreground'
                            : 'text-muted-ink hover:bg-surface-muted'
                        }`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{unit.title}</span>
                          <span className="mt-0.5 block text-[9px] text-muted-ink">
                            {unit.estimatedMinutes} min
                          </span>
                        </span>
                        {completed.has(unit.id) && (
                          <CheckCircleIcon weight="fill" className="size-4 shrink-0 text-emerald-500" />
                        )}
                      </button>
                    );
                  })}
                </section>
              ))}
            </nav>

            <div className="border-t border-border p-3.5">
              <div className="mb-1.5 flex justify-between text-[10px] font-bold text-foreground">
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

      <div className="min-w-0 flex-1 overflow-hidden">
        <BlockCanvasRenderer
          key={current.id}
          title={current.title}
          blocks={current.blocks}
          leftHeader={leftHeader}
          leftFooter={leftFooter}
          activeTab={activeTab}
          attemptsPanel={attemptsPanel}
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
      </div>
    </div>
  );
}
