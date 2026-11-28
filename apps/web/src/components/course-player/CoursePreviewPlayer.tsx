'use client';

import { useEffect, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';
import type { LessonBlock } from '@mentrily/contracts';
import type { SubmitCourseUnitResult } from '@/lib/courses/repository-parsers';
import { getSupabaseBrowserClient } from '@/lib/supabase/browser';
import { CaretLeftIcon } from '@phosphor-icons/react/dist/ssr/CaretLeft';
import { CaretRightIcon } from '@phosphor-icons/react/dist/ssr/CaretRight';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { ClockCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ClockCounterClockwise';
import { ListIcon } from '@phosphor-icons/react/dist/ssr/List';
import { LockSimpleIcon } from '@phosphor-icons/react/dist/ssr/LockSimple';
import { XCircleIcon } from '@phosphor-icons/react/dist/ssr/XCircle';
import { XIcon } from '@phosphor-icons/react/dist/ssr/X';
import { PluginSlotRenderer, type PluginSlotSummary } from '@/components/plugins/PluginSlotRenderer';
import { BlockCanvasRenderer, type UnitSubmissionPayload } from './BlockCanvasRenderer';

export interface CoursePreviewUnit {
  id: string;
  title: string;
  estimatedMinutes: number;
  blocks: LessonBlock[];
  locked?: boolean;
  kind?: string;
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

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ATTEMPTS_STORAGE_PREFIX = 'mentrily_attempts_v1:';

function readLocalAttempts(unitId: string): SessionAttempt[] {
  if (typeof window === 'undefined' || !unitId) return [];
  try {
    const raw = window.localStorage.getItem(`${ATTEMPTS_STORAGE_PREFIX}${unitId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SessionAttempt =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as SessionAttempt).summary === 'string' &&
        typeof (item as SessionAttempt).passed === 'boolean' &&
        typeof (item as SessionAttempt).timestamp === 'string',
    );
  } catch {
    return [];
  }
}

function writeLocalAttempts(unitId: string, attempts: SessionAttempt[]): void {
  if (typeof window === 'undefined' || !unitId) return;
  try {
    window.localStorage.setItem(`${ATTEMPTS_STORAGE_PREFIX}${unitId}`, JSON.stringify(attempts.slice(0, 50)));
  } catch {
    // Ignore storage quota errors cleanly
  }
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
  demoMode?: boolean;
  workspaceSlug?: string;
  organizationId?: string;
  courseId?: string;
  plugins?: PluginSlotSummary[];
  userRole?: string;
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
  demoMode = false,
  workspaceSlug,
  organizationId,
  courseId,
  plugins,
  userRole = 'member',
  className = '',
}: CoursePreviewPlayerProps) {
  const pathname = usePathname();
  const routeMatch = pathname?.match(/^\/w\/([^/]+)\/courses\/([^/]+)/);
  const effectiveWorkspaceSlug = workspaceSlug ?? (routeMatch?.[1] ? decodeURIComponent(routeMatch[1]) : '');
  const effectiveCourseId = courseId ?? (routeMatch?.[2] ? decodeURIComponent(routeMatch[2]) : undefined);
  const isDemoMode =
    demoMode ||
    Boolean(pathname?.startsWith('/demo')) ||
    (typeof window !== 'undefined' && window.location.pathname.startsWith('/demo'));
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
  const currentUnitId = current?.id;

  useEffect(() => {
    if (!currentUnitId) return;
    const localAttempts = readLocalAttempts(currentUnitId);
    if (localAttempts.length > 0) {
      setAttemptsByUnit((prev) => ({
        ...prev,
        [currentUnitId]: localAttempts,
      }));
    }

    if (isDemoMode || !UUID_PATTERN.test(currentUnitId)) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    let active = true;
    void (async () => {
      try {
        const { data: userData } = await supabase.auth.getUser();
        const userId = userData.user?.id;
        if (!userId || !active) return;

        const { data } = await supabase
          .from('unit_completions')
          .select('score, responses, completed_at')
          .eq('unit_id', currentUnitId)
          .eq('user_id', userId)
          .maybeSingle();

        if (!data || !active) return;

        const responses =
          data.responses && typeof data.responses === 'object' && !Array.isArray(data.responses)
            ? (data.responses as Record<string, unknown>)
            : null;
        const lang = typeof responses?.language === 'string' ? responses.language : null;
        const passedCount = typeof responses?.passedCount === 'number' ? responses.passedCount : null;
        const totalCount = typeof responses?.totalCount === 'number' ? responses.totalCount : null;
        const scoreNum = typeof data.score === 'number' ? data.score : Number(data.score ?? 100);
        const passed =
          totalCount !== null && passedCount !== null && totalCount > 0
            ? passedCount === totalCount
            : scoreNum >= 100;
        const summary = lang
          ? `Submit (${lang}) · ${passedCount ?? 0}/${totalCount ?? 0} (${Math.round(scoreNum)}%)`
          : `Saved completion · ${Math.round(scoreNum)}%`;
        const timestamp = data.completed_at
          ? new Date(String(data.completed_at)).toLocaleString()
          : 'Saved';
        const serverAttempt: SessionAttempt = { summary, passed, timestamp };

        setAttemptsByUnit((prev) => {
          const existing = prev[currentUnitId] ?? readLocalAttempts(currentUnitId);
          if (
            existing.some(
              (a) =>
                (a.summary === serverAttempt.summary && a.timestamp === serverAttempt.timestamp) ||
                (lang !== null && a.summary.includes(`(${lang})`) && a.passed === serverAttempt.passed),
            )
          ) {
            return prev;
          }
          const merged = [...existing, serverAttempt];
          writeLocalAttempts(currentUnitId, merged);
          return { ...prev, [currentUnitId]: merged };
        });
      } catch {
        // Non-fatal completion hydration
      }
    })();

    return () => {
      active = false;
    };
  }, [currentUnitId, isDemoMode]);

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
    setAttemptsByUnit((prev) => {
      const existing = prev[unitId] ?? readLocalAttempts(unitId);
      const next = [attempt, ...existing].slice(0, 50);
      writeLocalAttempts(unitId, next);
      return {
        ...prev,
        [unitId]: next,
      };
    });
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
                        {unit.locked ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent-peach px-2 py-0.5 text-[9px] font-bold uppercase text-accent-warm">
                            <LockSimpleIcon weight="bold" className="size-2.5" />
                            Locked
                          </span>
                        ) : completed.has(unit.id) ? (
                          <CheckCircleIcon weight="fill" className="size-4 shrink-0 text-emerald-500" />
                        ) : null}
                      </button>
                    );
                  })}
                </section>
              ))}
              {(effectiveWorkspaceSlug || (plugins && plugins.length > 0)) && (
                <div className="mt-3">
                  <PluginSlotRenderer
                    slot="learner.course.drawer"
                    plugins={plugins}
                    workspaceSlug={effectiveWorkspaceSlug}
                    organizationId={organizationId}
                    courseId={effectiveCourseId}
                    unitId={current.id}
                    userRole={userRole}
                    skipFetch={isDemoMode}
                  />
                </div>
              )}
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
        {current.locked ? (
          <div className="flex h-full min-h-0 flex-col bg-surface">
            {leftHeader}
            <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-8">
              <div className="mx-auto max-w-3xl space-y-5">
                <div className="rounded-2xl border border-accent-warm/30 bg-accent-peach/55 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-1 text-[10px] font-black uppercase tracking-wider text-accent-warm">
                      <LockSimpleIcon weight="bold" className="size-3.5" />
                      Syllabus Preview · Locked
                    </span>
                    <span className="text-xs font-bold text-muted-ink">
                      {sections.length} {sections.length === 1 ? 'Module' : 'Modules'} · {units.length}{' '}
                      {units.length === 1 ? 'Unit' : 'Units'}
                    </span>
                  </div>
                  <h2 className="mt-3 font-display text-2xl font-bold text-foreground">{current.title}</h2>
                  <p className="mt-1 text-xs leading-relaxed text-muted-ink">
                    Enroll or purchase this course above to unlock full lesson blocks, interactive labs, code runners,
                    and graded checkpoints.
                  </p>
                </div>

                <div className="space-y-4">
                  {sections.map((section, sIdx) => (
                    <section key={section.id} className="rounded-2xl border border-border bg-background/60 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-sm font-bold text-foreground">
                          {sIdx + 1}. {section.title}
                        </h3>
                        <span className="text-[11px] font-semibold text-muted-ink">
                          {section.units.reduce((sum, u) => sum + u.estimatedMinutes, 0)} min total
                        </span>
                      </div>
                      <ul className="mt-3 space-y-2">
                        {section.units.map((unit) => {
                          const isSelected = unit.id === current.id;
                          return (
                            <li key={unit.id}>
                              <button
                                type="button"
                                onClick={() => selectUnit(unit.id)}
                                className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left text-xs transition ${
                                  isSelected
                                    ? 'border-primary bg-accent-lavender/50 font-bold text-foreground'
                                    : 'border-border bg-surface hover:bg-surface-muted'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="truncate font-semibold text-foreground">{unit.title}</div>
                                  <div className="mt-0.5 flex items-center gap-2 text-[10px] text-muted-ink">
                                    <span>{unit.estimatedMinutes} min</span>
                                    {unit.kind && (
                                      <span className="rounded bg-surface-muted px-1.5 py-0.5 font-mono uppercase">
                                        {unit.kind.replaceAll('_', ' ')}
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent-peach px-2.5 py-0.5 text-[10px] font-bold uppercase text-accent-warm">
                                  <LockSimpleIcon weight="bold" className="size-3" />
                                  Locked
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  ))}
                </div>
              </div>
            </div>
            {leftFooter}
          </div>
        ) : (
          <BlockCanvasRenderer
            key={current.id}
            title={current.title}
            unitId={current.id}
            demoMode={isDemoMode}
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
        )}
      </div>
    </div>
  );
}
