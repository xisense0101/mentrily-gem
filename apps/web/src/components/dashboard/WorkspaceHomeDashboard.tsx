'use client';

import Link from 'next/link';
import { ArrowRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowRight';
import { PlusIcon } from '@phosphor-icons/react/dist/ssr/Plus';
import { SparkleIcon } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { StorefrontIcon } from '@phosphor-icons/react/dist/ssr/Storefront';
import { AppIcon } from '@/components/icons/AppIcon';
import {
  EditorialIllustration,
  type EditorialIllustrationName,
} from '@/components/illustrations/EditorialIllustration';
import type { WorkspaceDashboardStats } from '@/lib/courses/repository-parsers';
import type { WorkspaceNavContext } from '@/lib/workspace-context';
import { canAccessWorkspaceArea } from '@/lib/workspace-directory';
import {
  normalizeProgressSegments,
  type ProgressSegmentKey,
} from './dashboard-stats';
import { WorkspaceActivityChart } from './WorkspaceActivityChart';

export interface WorkspaceDashboardCourseItem {
  id: string;
  title: string;
  status: string;
  visibility: string;
  category?: string;
  thumbnailUrl?: string | null;
  moduleCount?: number;
  unitCount?: number;
}

interface WorkspaceHomeDashboardProps {
  workspace: WorkspaceNavContext;
  stats: WorkspaceDashboardStats;
  courses: WorkspaceDashboardCourseItem[];
  isPreviewData?: boolean;
}

const WORKSPACE_ILLUSTRATION: Record<string, EditorialIllustrationName> = {
  personal: 'learning',
  creator: 'educator',
  institution: 'education',
  partner: 'collaboration',
  enterprise: 'hire',
};

const SEGMENT_BAR_COLORS: Record<ProgressSegmentKey, string> = {
  passed: 'bg-primary',
  inProgress: 'bg-[#9b74f7]',
  enrolled: 'bg-accent-warm',
  notStarted: 'bg-border/85',
};

const SEGMENT_DOT_COLORS: Record<ProgressSegmentKey, string> = {
  passed: 'bg-primary',
  inProgress: 'bg-[#9b74f7]',
  enrolled: 'bg-accent-warm',
  notStarted: 'bg-muted-ink/35',
};

const RANK_BADGE_STYLES: Record<number, string> = {
  1: 'bg-amber-100 text-amber-800 border-amber-300/80',
  2: 'bg-slate-100 text-slate-700 border-slate-300/80',
  3: 'bg-orange-100 text-orange-800 border-orange-300/80',
};

export function WorkspaceHomeDashboard({
  workspace,
  stats,
  courses,
  isPreviewData = false,
}: WorkspaceHomeDashboardProps) {
  const canBuild = canAccessWorkspaceArea(workspace, 'builder');
  const canAdmin = canAccessWorkspaceArea(workspace, 'admin');
  const illustration = WORKSPACE_ILLUSTRATION[workspace.workspaceType] ?? 'learning';
  const progress = normalizeProgressSegments(stats.progressBreakdown);

  const quickCreatePills = [
    ...(canBuild
      ? [{ href: `/w/${workspace.slug}/builder`, label: 'Online Courses', icon: 'solar:book-bookmark-bold-duotone' }]
      : []),
    { href: `/w/${workspace.slug}/labs`, label: 'Cyber Lab', icon: 'solar:cpu-bolt-bold-duotone' },
    { href: `/w/${workspace.slug}/exam`, label: 'Proctored Exam', icon: 'solar:shield-check-bold-duotone' },
    { href: `/w/${workspace.slug}/live`, label: 'Live Webinar', icon: 'solar:video-frame-play-horizontal-bold-duotone' },
    ...(canAdmin
      ? [{ href: `/w/${workspace.slug}/admin`, label: 'Admin Portal', icon: 'solar:widget-5-bold-duotone' }]
      : []),
  ];

  const visibleLearners = stats.isStaff
    ? stats.topLearners
    : [
        {
          anonId: stats.topLearners[0]?.anonId ?? 'self',
          label: 'You',
          xp:
            stats.topLearners[0]?.xp ??
            stats.completedUnitsCount * 100 + Math.round(stats.avgScore),
          completedUnits: stats.topLearners[0]?.completedUnits ?? stats.completedUnitsCount,
          avgScore: stats.topLearners[0]?.avgScore ?? stats.avgScore,
        },
      ];

  const kpiCards = [
    {
      label: 'Total Courses',
      value: String(stats.totalCourses),
      subLabel: `${stats.publishedCourses} Published`,
      icon: 'solar:book-bookmark-bold-duotone',
      hint: stats.isStaff ? 'Drafts & published catalog' : 'Available published courses',
    },
    {
      label: 'Enrollments',
      value: String(stats.totalEnrollments),
      subLabel: `${stats.completedUnitsCount} Completions`,
      icon: 'solar:users-group-rounded-bold-duotone',
      hint: stats.isStaff ? 'Across active workspace learners' : 'Your enrolled tracks & units',
    },
    {
      label: 'Active Seats',
      value: `${stats.seatsUsed} / ${stats.maxSeats}`,
      subLabel: `${stats.avgScore}% Avg Score`,
      icon: 'solar:diploma-verified-bold-duotone',
      hint: workspace.customHostname ?? (workspace.isPreview ? `${workspace.slug}.mentrily.com` : `/w/${workspace.slug}`),
    },
  ];

  return (
    <div className="min-w-0 space-y-6">
      {/* Greeting Header */}
      <section className="glass-card p-5 sm:p-7">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-lavender px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-primary">
                {workspace.workspaceType} Workspace · {workspace.role.replace('_', ' ')}
              </span>
              {(isPreviewData || workspace.isPreview) && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-peach px-3 py-1 text-[11px] font-bold text-accent-warm">
                  Preview Metrics
                </span>
              )}
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-4xl">
              Welcome back, {workspace.name}
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-muted-ink">
              {isPreviewData || workspace.isPreview
                ? 'Sample workspace activity, learner leaderboard, and progress breakdown are shown to preview the studio.'
                : stats.isStaff
                  ? 'Monitor course enrollments, learner completions, seat utilization, and launch new modules in one place.'
                  : 'Track your completed units, quiz scores, and jump directly back into active courses and labs.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              href="/marketplace"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-surface px-4 text-xs font-bold text-foreground transition hover:bg-surface-muted"
            >
              <StorefrontIcon weight="duotone" className="size-4 text-primary" />
              View Marketplace
            </Link>
            <Link
              href={canBuild ? `/w/${workspace.slug}/builder` : `/w/${workspace.slug}/labs`}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary px-5 text-xs font-bold text-primary-foreground shadow-sm transition hover:opacity-95"
            >
              <SparkleIcon weight="duotone" className="size-4" />
              {canBuild ? 'Open Studio' : 'Open Cyber Labs'}
              <ArrowRightIcon weight="bold" className="size-3.5" />
            </Link>
          </div>
        </div>

        {/* Quick-Create Pill Bar */}
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border/70 pt-4">
          <span className="mr-1 text-[11px] font-bold uppercase tracking-wider text-muted-ink">
            Quick Launch
          </span>
          {quickCreatePills.map((pill) => (
            <Link
              key={pill.href}
              href={pill.href}
              className="inline-flex min-h-[38px] items-center gap-2 rounded-full border border-border bg-background px-3.5 py-1.5 text-xs font-bold text-foreground transition hover:border-primary/40 hover:bg-accent-lavender/45"
            >
              <AppIcon icon={pill.icon} className="size-4 text-primary" />
              <span>{pill.label}</span>
              <span className="grid size-4 place-items-center rounded-full bg-accent-lavender text-primary">
                <PlusIcon weight="bold" className="size-2.5" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* KPI Cards */}
      <section className="grid gap-4 md:grid-cols-3" aria-label="Workspace key metrics">
        {kpiCards.map((card) => (
          <div key={card.label} className="glass-card flex min-w-0 flex-col justify-between p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-muted-ink">{card.label}</div>
                <div className="mt-2 font-display text-3xl font-bold tracking-tight text-foreground">
                  {card.value}
                </div>
              </div>
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent-lavender text-primary">
                <AppIcon icon={card.icon} className="size-6 text-primary" />
              </span>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3 text-[11px]">
              <span className="rounded-full bg-accent-lavender/70 px-2.5 py-0.5 font-bold text-primary">
                {card.subLabel}
              </span>
              <span className="truncate font-medium text-muted-ink">{card.hint}</span>
            </div>
          </div>
        ))}
      </section>

      {/* Activity Chart + Top Learners Leaderboard */}
      <div className="grid min-w-0 gap-5 lg:grid-cols-[1.45fr_1fr]">
        <WorkspaceActivityChart
          weekly={stats.activitySeries.weekly}
          monthly={stats.activitySeries.monthly}
        />

        <section className="glass-card flex min-w-0 flex-col justify-between p-5 sm:p-6" aria-label="Top learners leaderboard">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-foreground sm:text-xl">
                {stats.isStaff ? 'Top Learners' : 'Your Progress'}
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-peach px-2.5 py-0.5 text-[11px] font-bold text-accent-warm">
                <AppIcon icon="solar:medal-ribbons-star-bold-duotone" className="size-3.5" />
                {stats.isStaff ? 'Anonymized XP' : 'Personal XP'}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-ink">
              {stats.isStaff
                ? 'Ranked by completed units and verified assessment scores.'
                : 'Your private completion score and earned workspace XP.'}
            </p>

            {visibleLearners.length === 0 ? (
              <div className="mt-5 flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-surface-muted/35 p-5 text-center">
                <EditorialIllustration name={illustration} className="h-24 w-auto" />
                <p className="mt-2 text-xs font-semibold text-foreground">No learner activity yet</p>
                <p className="mt-1 text-[11px] text-muted-ink">
                  Completions and XP rankings appear automatically as learners finish units.
                </p>
              </div>
            ) : (
              <ul className="mt-4 space-y-2.5">
                {visibleLearners.slice(0, 5).map((learner, index) => {
                  const rank = index + 1;
                  const rankStyle =
                    RANK_BADGE_STYLES[rank] ?? 'bg-surface-muted text-muted-ink border-border';
                  return (
                    <li
                      key={`${learner.anonId}-${rank}`}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-border/80 bg-background/70 px-3.5 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`grid size-8 shrink-0 place-items-center rounded-xl border text-xs font-bold ${rankStyle}`}
                        >
                          #{rank}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold text-foreground">
                            {learner.label}
                          </div>
                          <div className="text-[11px] text-muted-ink">
                            {learner.completedUnits} units · {learner.avgScore}% avg
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-accent-lavender px-2.5 py-1 font-mono text-[11px] font-bold text-primary">
                        {learner.xp.toLocaleString()} XP
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-border/70 pt-3 text-[11px] text-muted-ink">
            <span>{stats.isStaff ? 'Privacy-safe learner IDs' : 'Visible only to you'}</span>
            <Link href={`/w/${workspace.slug}/exam`} className="font-bold text-primary hover:underline">
              Assessments →
            </Link>
          </div>
        </section>
      </div>

      {/* Students Progress Segmented Pill Bar */}
      <section className="glass-card p-5 sm:p-6" aria-label="Students progress breakdown">
        <div className="grid gap-6 md:grid-cols-[1fr_auto] md:items-center">
          <div className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-foreground sm:text-xl">
                  {stats.isStaff ? 'Students Progress' : 'Course Completion Breakdown'}
                </h2>
                <p className="mt-0.5 text-xs text-muted-ink">
                  {progress.isEmpty
                    ? 'No enrollments tracked yet — pill bar updates automatically once learners start.'
                    : `${progress.totalCount} tracked ${stats.isStaff ? 'learner course statuses' : 'courses'} across 40 progress segments.`}
                </p>
              </div>
              <span className="rounded-full bg-accent-sage px-3 py-1 text-[11px] font-bold text-foreground">
                {progress.segments[0]?.percentage ?? 0}% Passed
              </span>
            </div>

            <div
              className="grid grid-cols-[repeat(20,minmax(0,1fr))] gap-1 sm:grid-cols-[repeat(40,minmax(0,1fr))] sm:gap-1.5"
              role="img"
              aria-label={`Progress breakdown: ${progress.segments.map((s) => `${s.label} ${s.percentage}%`).join(', ')}`}
            >
              {progress.pills.map((segmentKey, idx) => (
                <span
                  key={`${segmentKey}-${idx}`}
                  title={`${segmentKey}`}
                  className={`h-8 rounded-full transition-colors sm:h-10 ${SEGMENT_BAR_COLORS[segmentKey]}`}
                />
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {progress.segments.map((seg) => (
                <div
                  key={seg.key}
                  className="flex items-center justify-between rounded-xl border border-border/75 bg-background/70 px-3 py-2 text-xs"
                >
                  <span className="flex min-w-0 items-center gap-2 font-semibold text-foreground">
                    <span className={`size-2.5 shrink-0 rounded-full ${SEGMENT_DOT_COLORS[seg.key]}`} />
                    <span className="truncate">{seg.label}</span>
                  </span>
                  <span className="ml-2 shrink-0 font-mono text-[11px] font-bold text-muted-ink">
                    {seg.percentage}%
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="hidden justify-center md:flex">
            <EditorialIllustration
              name="business-analytics"
              accent={workspace.workspaceType === 'enterprise' ? 'warm' : 'primary'}
              className="h-32 w-auto shrink-0"
            />
          </div>
        </div>
      </section>

      {/* Recent Courses Quick-Jump Cards */}
      <section className="glass-card p-5 sm:p-6" aria-label="Recent workspace courses">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-foreground sm:text-xl">
              Recent Workspace Courses
            </h2>
            <p className="text-xs text-muted-ink">
              Jump directly into a course player or continue editing curriculum blocks.
            </p>
          </div>
          <Link
            href={canBuild ? `/w/${workspace.slug}/builder` : '/marketplace'}
            className="text-xs font-bold text-primary hover:underline"
          >
            {canBuild ? 'Manage all in Studio →' : 'Browse Marketplace →'}
          </Link>
        </div>

        {courses.length === 0 ? (
          <div className="flex flex-col items-center justify-between gap-4 rounded-2xl border border-dashed border-border bg-surface-muted/35 p-5 sm:flex-row">
            <div className="flex items-center gap-4">
              <EditorialIllustration name={illustration} className="h-20 w-auto shrink-0" />
              <div>
                <div className="font-display text-base font-bold text-foreground">
                  {workspace.isPreview ? 'Sample workspace ready to explore' : 'No courses created yet'}
                </div>
                <p className="mt-1 text-xs text-muted-ink">
                  {canBuild
                    ? 'Open AI Course Builder to generate modules and publish your first course.'
                    : 'Explore published courses in Marketplace or launch an interactive lab.'}
                </p>
              </div>
            </div>
            <Link
              href={canBuild ? `/w/${workspace.slug}/builder` : '/marketplace'}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground"
            >
              {canBuild ? 'Create First Course' : 'Explore Courses'}
              <ArrowRightIcon weight="bold" className="size-3.5" />
            </Link>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {courses.map((course) => (
              <Link
                key={course.id}
                href={`/w/${workspace.slug}/courses/${course.id}`}
                className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-background/85 transition hover:-translate-y-0.5 hover:border-primary/45 hover:bg-surface hover:shadow-md"
              >
                <div className="relative h-28 overflow-hidden border-b border-border/70 bg-gradient-to-br from-accent-lavender/70 via-surface to-accent-sage/50">
                  {course.thumbnailUrl ? (
                    <img
                      src={course.thumbnailUrl}
                      alt={course.title}
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center p-2">
                      <EditorialIllustration name={illustration} className="h-24 w-auto" />
                    </div>
                  )}
                  <span className="absolute left-2.5 top-2.5 rounded-full bg-surface/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary backdrop-blur-xs">
                    {course.status}
                  </span>
                  <span className="absolute right-2.5 top-2.5 rounded-full bg-surface/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-ink backdrop-blur-xs">
                    {course.visibility}
                  </span>
                </div>
                <div className="flex flex-1 flex-col justify-between p-4">
                  <div>
                    <div className="line-clamp-2 font-display text-base font-bold text-foreground group-hover:text-primary">
                      {course.title}
                    </div>
                    {(course.moduleCount !== undefined || course.unitCount !== undefined) && (
                      <div className="mt-1.5 text-[11px] font-semibold text-muted-ink">
                        {course.moduleCount ?? 0} Modules · {course.unitCount ?? 0} Units
                      </div>
                    )}
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-border/60 pt-2.5 text-xs font-bold text-primary">
                    <span>Open course</span>
                    <ArrowRightIcon weight="bold" className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
