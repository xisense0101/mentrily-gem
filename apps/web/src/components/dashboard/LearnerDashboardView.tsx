'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowRight';
import { AwardIcon } from 'lucide-react';
import { BookmarkSimpleIcon } from '@phosphor-icons/react/dist/ssr/BookmarkSimple';
import { CaretRightIcon } from '@phosphor-icons/react/dist/ssr/CaretRight';
import { ClockIcon } from '@phosphor-icons/react/dist/ssr/Clock';
import { CompassIcon } from '@phosphor-icons/react/dist/ssr/Compass';
import { EyeSlashIcon } from '@phosphor-icons/react/dist/ssr/EyeSlash';
import { FlameIcon } from '@phosphor-icons/react/dist/ssr/Flame';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/ssr/MagnifyingGlass';
import { MegaphoneIcon } from '@phosphor-icons/react/dist/ssr/Megaphone';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { SparkleIcon } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { TargetIcon } from '@phosphor-icons/react/dist/ssr/Target';
import { VideoCameraIcon } from '@phosphor-icons/react/dist/ssr/VideoCamera';
import { XIcon } from '@phosphor-icons/react/dist/ssr/X';
import { AppIcon } from '@/components/icons/AppIcon';
import {
  EditorialIllustration,
  type EditorialIllustrationName,
} from '@/components/illustrations/EditorialIllustration';
import { enrollMarketplaceCourseAction } from '@/app/marketplace/actions';
import { toast } from 'sonner';
import type { DashboardAnnouncementItem, DashboardCourseItem, RoleDashboardProps } from './types';

const CATEGORY_ILLUSTRATIONS: Record<string, EditorialIllustrationName> = {
  cybersecurity: 'online-test',
  ai_ml: 'pair-programming',
  software: 'code-review',
  data_science: 'business-analytics',
  cloud_devops: 'server-cluster',
  general: 'learning',
};

function getStreakMessage(streak: number): string {
  if (streak === 0) return 'Complete a unit today to ignite your streak!';
  if (streak < 5) return 'Great momentum — keep the daily rhythm alive.';
  if (streak < 14) return 'Strong consistency! Your mastery is compounding.';
  return 'Unstoppable pace — top learner discipline!';
}

export function LearnerDashboardView({
  workspace,
  stats,
  courses,
  exams,
  announcements,
}: RoleDashboardProps) {
  const [search, setSearch] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | 'enrolled' | 'completed' | 'catalog'>('all');
  const [hideWelcome, setHideWelcome] = useState(false);
  const [enrolledOverrides, setEnrolledOverrides] = useState<Record<string, boolean>>({});
  const [enrollingId, setEnrollingId] = useState<string | null>(null);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<DashboardAnnouncementItem | null>(null);
  const [readAnnouncements, setReadAnnouncements] = useState<Record<string, boolean>>({});

  const welcomeStorageKey = `mentrily_getting_started_hidden_${workspace.slug}`;

  useEffect(() => {
    try {
      if (window.localStorage.getItem(welcomeStorageKey) === '1') {
        setHideWelcome(true);
      }
    } catch {
      // Ignore storage errors
    }
  }, [welcomeStorageKey]);

  const dismissWelcome = () => {
    setHideWelcome(true);
    try {
      window.localStorage.setItem(welcomeStorageKey, '1');
    } catch {
      // Ignore storage errors
    }
  };

  const hydratedCourses = useMemo<DashboardCourseItem[]>(
    () =>
      courses.map((course) => ({
        ...course,
        enrolled: course.enrolled || Boolean(enrolledOverrides[course.id]),
      })),
    [courses, enrolledOverrides],
  );

  const filteredCourses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hydratedCourses.filter((course) => {
      if (filterTab === 'enrolled' && !course.enrolled) return false;
      if (filterTab === 'completed' && course.progressPercent < 100) return false;
      if (filterTab === 'catalog' && course.enrolled) return false;
      if (!q) return true;
      return (
        course.title.toLowerCase().includes(q) ||
        (course.description ?? '').toLowerCase().includes(q) ||
        (course.category ?? '').toLowerCase().includes(q)
      );
    });
  }, [filterTab, hydratedCourses, search]);

  const enrolledModules = filteredCourses.filter((c) => c.enrolled);
  const streakDays = Math.max(stats.completedUnitsCount > 0 ? Math.min(30, stats.completedUnitsCount + 2) : 0, 0);
  const learnerXp = stats.completedUnitsCount * 100 + Math.round(stats.avgScore * 2);

  const handleEnroll = async (courseId: string) => {
    setEnrollingId(courseId);
    try {
      const res = await enrollMarketplaceCourseAction(courseId);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      setEnrolledOverrides((prev) => ({ ...prev, [courseId]: true }));
      toast.success('Enrolled! Course added to your learning modules.');
    } finally {
      setEnrollingId(null);
    }
  };

  return (
    <div className="min-w-0 space-y-6">
      <div className="grid gap-6 lg:grid-cols-[1fr_336px] lg:gap-8">
        {/* Left Column: Course Modules + Workspace Catalog (mentrily-test layout) */}
        <div className="min-w-0 space-y-6">
          <section className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-tight text-foreground">
                  Course Modules
                </h2>
                <p className="mt-0.5 text-xs text-muted-ink">
                  Pick up where you left off or explore published tracks in {workspace.name}.
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <MagnifyingGlassIcon
                  weight="bold"
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-ink"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search modules..."
                  aria-label="Search modules"
                  className="h-10 w-full rounded-xl border border-border bg-surface pl-9 pr-3 text-xs font-medium text-foreground outline-none transition focus:border-primary"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${hydratedCourses.length})` },
                  { id: 'enrolled', label: `Enrolled (${hydratedCourses.filter((c) => c.enrolled).length})` },
                  { id: 'completed', label: `Completed (${hydratedCourses.filter((c) => c.progressPercent >= 100).length})` },
                  { id: 'catalog', label: 'Available Catalog' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                    filterTab === tab.id
                      ? 'bg-[#191423] text-white shadow-xs'
                      : 'border border-border bg-surface text-muted-ink hover:bg-surface-muted hover:text-foreground'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Hideable Welcome Onboarding Course Card (mentrily-test parity) */}
            {!hideWelcome && filterTab !== 'completed' && !search.trim() && (
              <div className="glass-card relative overflow-hidden border border-accent-warm/30 bg-gradient-to-r from-surface via-surface to-accent-peach/35 p-5 sm:p-6">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-4">
                    <div className="hidden size-16 shrink-0 items-center justify-center rounded-2xl bg-accent-peach/80 p-1.5 sm:flex">
                      <EditorialIllustration name="learning" accent="warm" className="h-full w-full" />
                    </div>
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-accent-peach px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent-warm">
                          <SparkleIcon weight="fill" className="size-3" />
                          Welcome Course
                        </span>
                        <button
                          type="button"
                          onClick={dismissWelcome}
                          className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] font-bold text-muted-ink hover:text-foreground"
                        >
                          <EyeSlashIcon weight="bold" className="size-3" />
                          Hide
                        </button>
                      </div>
                      <h3 className="font-display text-lg font-bold text-foreground">
                        Getting Started with Mentrily
                      </h3>
                      <p className="text-xs text-muted-ink">
                        Tour the split-pane coding workbench, interactive test cases, and proctored exam mode.
                      </p>
                    </div>
                  </div>
                  <Link
                    href="/demo/course-player"
                    className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-[#191423] px-4 text-xs font-bold text-white transition hover:opacity-90"
                  >
                    <span>Start Tour</span>
                    <ArrowRightIcon weight="bold" className="size-3.5" />
                  </Link>
                </div>
              </div>
            )}

            {/* Enrolled Course Module Rows (mentrily-test style) */}
            {enrolledModules.length > 0 && (
              <div className="space-y-3">
                {enrolledModules.map((course) => {
                  const illo = CATEGORY_ILLUSTRATIONS[course.category ?? 'general'] ?? 'learning';
                  const statusLabel =
                    course.progressPercent >= 100
                      ? 'Completed'
                      : course.progressPercent > 0
                        ? 'In Progress'
                        : 'Enrolled';
                  return (
                    <Link
                      key={course.id}
                      href={`/w/${workspace.slug}/courses/${course.id}`}
                      className="group glass-card flex flex-col gap-4 p-4 transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md sm:flex-row sm:items-center sm:justify-between sm:p-5"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-4">
                        <div className="relative h-16 w-24 shrink-0 overflow-hidden rounded-2xl border border-border/80 bg-accent-lavender/50">
                          {course.thumbnailUrl ? (
                            <img
                              src={course.thumbnailUrl}
                              alt={course.title}
                              className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center p-1.5">
                              <EditorialIllustration name={illo} className="h-full w-full" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full bg-accent-lavender px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
                              {(course.category ?? 'general').replace('_', ' ')}
                            </span>
                            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">
                              {course.moduleCount} Modules · {course.unitCount} Learning Units
                            </span>
                          </div>
                          <h3 className="mt-1 truncate font-display text-lg font-bold text-foreground group-hover:text-primary">
                            {course.title}
                          </h3>
                        </div>
                      </div>

                      <div className="flex w-full items-center gap-4 sm:w-64 sm:shrink-0">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between text-[11px] font-bold">
                            <span className="text-muted-ink">{statusLabel}</span>
                            <span className="font-mono text-primary">{course.progressPercent}%</span>
                          </div>
                          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-muted">
                            <div
                              className="h-full rounded-full bg-primary transition-all"
                              style={{ width: `${Math.min(100, Math.max(0, course.progressPercent))}%` }}
                            />
                          </div>
                        </div>
                        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-muted text-muted-ink transition group-hover:bg-primary group-hover:text-white">
                          <CaretRightIcon weight="bold" className="size-4" />
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}

            {/* 3-Column Course Catalog Grid (mentrily-test browse parity + illustrations) */}
            <div className="pt-2">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-foreground">
                  Workspace Course Catalog
                </h3>
                <Link
                  href="/marketplace"
                  className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
                >
                  Explore Marketplace <ArrowRightIcon weight="bold" className="size-3.5" />
                </Link>
              </div>

              {filteredCourses.length === 0 ? (
                <div className="glass-card flex flex-col items-center justify-center p-8 text-center">
                  <div className="grid size-12 place-items-center rounded-2xl bg-accent-lavender text-primary">
                    <CompassIcon weight="duotone" className="size-6" />
                  </div>
                  <h4 className="mt-3 font-display text-base font-bold text-foreground">
                    No matching courses found
                  </h4>
                  <p className="mt-1 max-w-sm text-xs text-muted-ink">
                    Try clearing your search filter or browse published tracks in the Mentrily Marketplace.
                  </p>
                  <Link
                    href="/marketplace"
                    className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground"
                  >
                    Browse Courses <ArrowRightIcon weight="bold" className="size-3.5" />
                  </Link>
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {filteredCourses.map((course) => {
                    const illo = CATEGORY_ILLUSTRATIONS[course.category ?? 'general'] ?? 'learning';
                    return (
                      <article
                        key={`grid-${course.id}`}
                        className="group glass-card flex flex-col overflow-hidden transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
                      >
                        <div className="relative h-36 overflow-hidden border-b border-border/70 bg-gradient-to-br from-accent-lavender via-surface to-accent-sage/55">
                          {course.thumbnailUrl ? (
                            <img
                              src={course.thumbnailUrl}
                              alt={course.title}
                              className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center p-3">
                              <EditorialIllustration name={illo} className="h-28 w-auto" />
                            </div>
                          )}
                          <span className="absolute left-3 top-3 rounded-full bg-surface/90 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-foreground backdrop-blur-xs">
                            {(course.category ?? 'general').replace('_', ' ')}
                          </span>
                        </div>

                        <div className="flex flex-1 flex-col p-4">
                          <h4 className="line-clamp-1 font-display text-base font-bold text-foreground">
                            {course.title}
                          </h4>
                          <p className="mt-1 line-clamp-2 text-xs text-muted-ink">
                            {course.description?.trim() ||
                              'Hands-on modular track with interactive coding, quizzes, and verified completion.'}
                          </p>
                          <div className="mt-3 text-[11px] font-bold uppercase tracking-wider text-muted-ink">
                            {course.moduleCount} Modules · {course.unitCount} Learning Units
                          </div>

                          <div className="mt-auto pt-4">
                            {course.enrolled ? (
                              <div className="space-y-2.5">
                                <div className="flex items-center justify-between text-[11px] font-bold">
                                  <span className="text-muted-ink">
                                    {course.progressPercent > 0 ? 'In Progress' : 'Enrolled'}
                                  </span>
                                  <span className="font-mono text-primary">{course.progressPercent}%</span>
                                </div>
                                <div className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
                                  <div
                                    className="h-full rounded-full bg-primary"
                                    style={{ width: `${course.progressPercent}%` }}
                                  />
                                </div>
                                <Link
                                  href={`/w/${workspace.slug}/courses/${course.id}`}
                                  className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-primary text-xs font-bold text-primary-foreground transition hover:opacity-95"
                                >
                                  <span>{course.progressPercent > 0 ? 'Continue Learning' : 'Start Learning'}</span>
                                  <CaretRightIcon weight="bold" className="size-3.5" />
                                </Link>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={enrollingId === course.id}
                                  onClick={() => void handleEnroll(course.id)}
                                  className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#191423] text-xs font-bold text-white transition hover:opacity-90 disabled:opacity-50"
                                >
                                  {enrollingId === course.id ? 'Enrolling…' : 'Enroll Now'}
                                </button>
                                <Link
                                  href={`/w/${workspace.slug}/courses/${course.id}`}
                                  className="inline-flex h-10 items-center justify-center rounded-xl border border-border bg-surface px-3 text-xs font-bold text-foreground hover:bg-surface-muted"
                                >
                                  Syllabus
                                </Link>
                              </div>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Right Sidebar: Daily Streak + Upcoming Exams + Announcements + Quick Access */}
        <aside className="space-y-5">
          {/* Daily Streak & XP Card */}
          <section className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-primary via-[#7033cf] to-[#3c1a7d] p-6 text-center text-white shadow-xl">
            <div className="pointer-events-none absolute -bottom-10 -right-10 size-36 rounded-full bg-white/10" />
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider">
              <FlameIcon weight="fill" className="size-3.5 text-amber-300" />
              Daily Streak
            </div>
            <div className="mt-3 font-display text-6xl font-black tracking-tight">
              {streakDays}
            </div>
            <p className="mt-2 text-xs text-white/85">{getStreakMessage(streakDays)}</p>
            <div className="mt-4 grid grid-cols-2 gap-2 rounded-2xl bg-black/20 p-3 text-left text-xs">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-white/65">Earned XP</div>
                <div className="mt-0.5 font-mono text-sm font-bold">{learnerXp.toLocaleString()} XP</div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-white/65">Completed</div>
                <div className="mt-0.5 font-mono text-sm font-bold">{stats.completedUnitsCount} Units</div>
              </div>
            </div>
          </section>

          {/* Upcoming Exams & Assessments */}
          <section className="glass-card p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="grid size-8 place-items-center rounded-xl bg-accent-lavender text-primary">
                  <ShieldCheckIcon weight="duotone" className="size-4" />
                </span>
                <h3 className="font-display text-base font-bold text-foreground">Upcoming Exams</h3>
              </div>
              <Link href={`/w/${workspace.slug}/exam`} className="text-[11px] font-bold text-primary hover:underline">
                Exam Room
              </Link>
            </div>
            {exams.length === 0 ? (
              <p className="mt-3 text-xs text-muted-ink">
                No scheduled exams yet — try the modular Practice Exam sandbox anytime.
              </p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {exams.slice(0, 3).map((exam) => (
                  <li key={exam.id} className="rounded-2xl border border-border/80 bg-background/70 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-foreground">{exam.title}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] font-semibold text-muted-ink">
                          <span className="inline-flex items-center gap-1">
                            <ClockIcon weight="bold" className="size-3" /> {exam.durationMinutes}m
                          </span>
                          <span>·</span>
                          <span>{exam.examMode === 'hr_live_interview' ? 'HR Interview' : 'AI Proctored'}</span>
                        </div>
                      </div>
                      <Link
                        href={`/w/${workspace.slug}/exam/run?assessmentId=${exam.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-primary-foreground"
                      >
                        Enter
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Announcements Card */}
          <section className="glass-card p-5">
            <div className="flex items-center gap-2">
              <span className="grid size-8 place-items-center rounded-xl bg-accent-peach text-accent-warm">
                <MegaphoneIcon weight="duotone" className="size-4" />
              </span>
              <h3 className="font-display text-base font-bold text-foreground">Announcements</h3>
            </div>
            <div className="mt-3 space-y-2">
              {announcements.slice(0, 3).map((ann) => {
                const isRead = Boolean(readAnnouncements[ann.id]);
                return (
                  <button
                    key={ann.id}
                    type="button"
                    onClick={() => {
                      setReadAnnouncements((prev) => ({ ...prev, [ann.id]: true }));
                      setSelectedAnnouncement(ann);
                    }}
                    className="flex w-full items-start justify-between gap-2 rounded-xl border border-border/70 bg-background/70 p-3 text-left transition hover:border-primary/40"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-bold text-foreground">{ann.title}</span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-muted-ink">
                        {ann.author} · {ann.dateLabel}
                      </div>
                    </div>
                    {!isRead && <span className="mt-1 size-2 shrink-0 rounded-full bg-primary" />}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Quick Access Card (mentrily-test parity) */}
          <section className="glass-card p-5">
            <div className="flex items-center gap-2">
              <AppIcon icon="solar:bolt-circle-bold-duotone" className="size-5 text-primary" />
              <h3 className="font-display text-base font-bold text-foreground">Quick Access</h3>
            </div>
            <div className="mt-3 space-y-2">
              {[
                {
                  href: `/w/${workspace.slug}/exam`,
                  label: 'Practice Exam',
                  desc: 'Learn the modular exam & proctoring flow',
                  icon: TargetIcon,
                },
                {
                  href: `/w/${workspace.slug}/live`,
                  label: 'Live Rooms',
                  desc: 'Join LiveKit cohorts & replays',
                  icon: VideoCameraIcon,
                },
                {
                  href: '/marketplace',
                  label: 'Course Marketplace',
                  desc: 'Browse public courses & orders',
                  icon: BookmarkSimpleIcon,
                },
                {
                  href: '/account',
                  label: 'Certificates & Spaces',
                  desc: 'View workspaces & credentials',
                  icon: AwardIcon,
                },
              ].map(({ href, label, desc, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border/75 bg-background/70 px-3 py-2.5 transition hover:border-primary/40 hover:bg-accent-lavender/35"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-lavender text-primary">
                      <Icon className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-foreground">{label}</div>
                      <div className="truncate text-[10px] text-muted-ink">{desc}</div>
                    </div>
                  </div>
                  <CaretRightIcon weight="bold" className="size-3.5 shrink-0 text-muted-ink" />
                </Link>
              ))}
            </div>
          </section>
        </aside>
      </div>

      {/* Announcement Detail Modal */}
      {selectedAnnouncement && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="glass-card w-full max-w-lg p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="rounded-full bg-accent-lavender px-2.5 py-0.5 text-[10px] font-bold uppercase text-primary">
                  {selectedAnnouncement.tag}
                </span>
                <h3 className="mt-2 font-display text-xl font-bold text-foreground">
                  {selectedAnnouncement.title}
                </h3>
                <p className="mt-0.5 text-xs text-muted-ink">
                  {selectedAnnouncement.author} · {selectedAnnouncement.dateLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAnnouncement(null)}
                className="grid size-8 place-items-center rounded-lg border border-border text-muted-ink hover:text-foreground"
              >
                <XIcon weight="bold" className="size-4" />
              </button>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-foreground/90">
              {selectedAnnouncement.body}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
