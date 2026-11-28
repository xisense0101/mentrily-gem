'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { SlidersHorizontalIcon } from '@phosphor-icons/react/dist/ssr/SlidersHorizontal';
import { SparkleIcon } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { WorkspaceHomeDashboard } from './WorkspaceHomeDashboard';
import { LearnerDashboardView } from './LearnerDashboardView';
import { HrHiringDashboardView } from './HrHiringDashboardView';
import { AdminPartnerDashboardView } from './AdminPartnerDashboardView';
import {
  getHighlightedSections,
  getOrderedSections,
  ONBOARDING_STORAGE_KEY,
  type DashboardSectionKey,
  type OnboardingPreferences,
} from '@/lib/onboarding';
import type { RoleDashboardProps } from './types';

const SECTION_META: Record<
  DashboardSectionKey,
  { title: string; subtitle: string }
> = {
  learning: {
    title: 'Learning, Courses & Exams',
    subtitle: 'Enrolled modules, progress bars, daily streak, and upcoming proctored exams.',
  },
  creator: {
    title: 'Creator Studio & Analytics',
    subtitle: 'Course catalog metrics, learner activity chart, and quick authoring tools.',
  },
  hiring: {
    title: 'Hiring & Voice Interviews',
    subtitle: 'AI voice screening, LiveKit interview rooms, and candidate rubrics.',
  },
  admin: {
    title: 'Workspace Operations & Admin',
    subtitle: 'Seat utilization, custom domains, API keys, and connected integrations.',
  },
};

export function UnifiedWorkspaceDashboard(
  props: RoleDashboardProps & { initialOnboardingPrefs?: OnboardingPreferences | null },
) {
  const { workspace, stats, courses, isPreviewData, initialOnboardingPrefs } = props;
  const [prefs, setPrefs] = useState<OnboardingPreferences | null>(initialOnboardingPrefs ?? null);

  useEffect(() => {
    if (initialOnboardingPrefs) return;
    try {
      const raw = window.localStorage.getItem(ONBOARDING_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as OnboardingPreferences;
      if (parsed && Array.isArray(parsed.goals)) {
        setPrefs(parsed);
      }
    } catch {
      // Ignore storage errors
    }
  }, [initialOnboardingPrefs]);

  const highlighted = useMemo(
    () => getHighlightedSections(prefs, workspace.role),
    [prefs, workspace.role],
  );
  const orderedKeys = useMemo(() => getOrderedSections(highlighted), [highlighted]);

  const legacyCourses = useMemo(
    () =>
      courses.map((c) => ({
        id: c.id,
        title: c.title,
        status: c.status,
        visibility: c.visibility,
        ...(c.category ? { category: c.category } : {}),
        thumbnailUrl: c.thumbnailUrl ?? null,
        moduleCount: c.moduleCount,
        unitCount: c.unitCount,
      })),
    [courses],
  );

  return (
    <div className="min-w-0 space-y-6">
      {/* Unified Q&A Personalization Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/80 bg-surface px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 rounded-full bg-accent-lavender px-2.5 py-0.5 font-bold text-primary">
            <SparkleIcon weight="fill" className="size-3" />
            Tailored Workspace
          </span>
          <span className="text-muted-ink">
            Highlighted:{' '}
            <strong className="text-foreground">
              {Array.from(highlighted)
                .map((k) => SECTION_META[k].title.split('&')[0]?.trim())
                .join(' · ')}
            </strong>
            {' '}— other tools stay visible below.
          </span>
        </div>
        <Link
          href="/onboarding"
          className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground transition hover:border-primary/40 hover:bg-surface-muted"
        >
          <SlidersHorizontalIcon weight="duotone" className="size-3.5 text-primary" />
          Customize Focus (Q&amp;A)
        </Link>
      </div>

      {/* Unified Ordered & Adaptively Highlighted Sections */}
      <div className="space-y-6">
        {orderedKeys.map((key) => {
          const isHighlighted = highlighted.has(key);
          const meta = SECTION_META[key];
          return (
            <section
              key={key}
              data-section-key={key}
              data-highlighted={isHighlighted ? 'true' : 'false'}
              className={`rounded-3xl transition ${
                isHighlighted
                  ? 'ring-1 ring-primary/25'
                  : 'opacity-85 hover:opacity-100'
              }`}
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-lg font-bold text-foreground">
                      {meta.title}
                    </h2>
                    {isHighlighted ? (
                      <span className="rounded-full bg-primary/12 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
                        Prioritized for you
                      </span>
                    ) : (
                      <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-ink">
                        Additional tools
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-ink">{meta.subtitle}</p>
                </div>
              </div>

              {key === 'learning' && <LearnerDashboardView {...props} />}
              {key === 'creator' && (
                <WorkspaceHomeDashboard
                  workspace={workspace}
                  stats={stats}
                  courses={legacyCourses}
                  isPreviewData={Boolean(isPreviewData)}
                />
              )}
              {key === 'hiring' && <HrHiringDashboardView {...props} />}
              {key === 'admin' && <AdminPartnerDashboardView {...props} />}
            </section>
          );
        })}
      </div>
    </div>
  );
}
