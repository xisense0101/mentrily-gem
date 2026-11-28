'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BookOpenTextIcon } from '@phosphor-icons/react/dist/ssr/BookOpenText';
import { CreditCardIcon } from '@phosphor-icons/react/dist/ssr/CreditCard';
import { FileArrowDownIcon } from '@phosphor-icons/react/dist/ssr/FileArrowDown';
import { PlusCircleIcon } from '@phosphor-icons/react/dist/ssr/PlusCircle';
import { RocketLaunchIcon } from '@phosphor-icons/react/dist/ssr/RocketLaunch';
import { SignInIcon } from '@phosphor-icons/react/dist/ssr/SignIn';
import type { CourseStructure } from '@/lib/courses/repository';
import type { CourseStorageAsset } from '@/components/course-overview/CourseOverviewSidebar';
import { CurriculumOverviewEditor } from '@/components/course-overview/CurriculumOverviewEditor';
import {
  CoursePreviewPlayer,
  type CoursePreviewSection,
} from '@/components/course-player/CoursePreviewPlayer';
import type { UnitSubmissionPayload } from '@/components/course-player/BlockCanvasRenderer';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import { toast } from 'sonner';
import {
  completeUnitAction,
  enrollCourseAction,
  publishCourseAction,
  submitCourseUnitAction,
} from './actions';

export type { CourseStorageAsset };

const PREVIEW_STORAGE_PREFIX = 'mentrily_course_preview_';

export interface CourseStudioPlayerProps {
  workspaceSlug: string;
  course: CourseStructure;
  isAuthor: boolean;
  isEnrolled: boolean;
  completedUnitIds: string[];
  assets: CourseStorageAsset[];
  initialUnitId?: string;
  localPreview?: boolean;
  isAuthenticated?: boolean;
}

export function CourseStudioPlayer({
  workspaceSlug,
  course: initialCourse,
  isAuthor,
  isEnrolled,
  completedUnitIds: initialCompletedUnitIds,
  assets,
  initialUnitId,
  localPreview = false,
  isAuthenticated = true,
}: CourseStudioPlayerProps) {
  const router = useRouter();
  const [course, setCourse] = useState<CourseStructure>(initialCourse);
  const [completedUnitIds, setCompletedUnitIds] = useState<string[]>(initialCompletedUnitIds);
  const [tab, setTab] = useState<'studio' | 'player'>(
    isAuthor && initialCourse.status === 'draft' ? 'studio' : 'player',
  );
  const [busy, setBusy] = useState(false);
  const [previewHydrated, setPreviewHydrated] = useState(false);

  useEffect(() => {
    if (!localPreview) {
      setCourse(initialCourse);
    }
  }, [initialCourse, localPreview]);

  useEffect(() => {
    setCompletedUnitIds(initialCompletedUnitIds);
  }, [initialCompletedUnitIds]);

  useEffect(() => {
    if (!localPreview) {
      setPreviewHydrated(false);
      return;
    }
    const key = `${PREVIEW_STORAGE_PREFIX}${initialCourse.id}`;
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) {
        const saved = JSON.parse(raw) as {
          course?: CourseStructure;
          completedUnitIds?: string[];
        };
        if (saved.course && Array.isArray(saved.course.modules)) {
          setCourse(saved.course);
        }
        if (Array.isArray(saved.completedUnitIds)) {
          setCompletedUnitIds(saved.completedUnitIds);
        }
      }
    } catch {
      // Ignore malformed localStorage preview drafts
    } finally {
      setPreviewHydrated(true);
    }
  }, [initialCourse.id, localPreview]);

  useEffect(() => {
    if (!localPreview || !previewHydrated) return;
    const key = `${PREVIEW_STORAGE_PREFIX}${initialCourse.id}`;
    try {
      window.localStorage.setItem(key, JSON.stringify({ course, completedUnitIds }));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [course, completedUnitIds, initialCourse.id, localPreview, previewHydrated]);

  const learnerSections = useMemo<CoursePreviewSection[]>(
    () =>
      course.modules.map((mod) => ({
        id: mod.id,
        title: mod.title,
        units: mod.units.map((unit) => ({
          id: unit.id,
          title: unit.title,
          estimatedMinutes: unit.estimatedMinutes,
          blocks: isAuthor ? (unit.draftBlocks ?? unit.blocks) : unit.blocks,
          locked: Boolean(unit.content?.syllabusLocked),
          kind: unit.kind,
        })),
      })),
    [course.modules, isAuthor],
  );

  const totalUnits = useMemo(
    () => learnerSections.reduce((acc, sec) => acc + sec.units.length, 0),
    [learnerSections],
  );
  const completionPct =
    totalUnits > 0 ? Math.min(100, Math.round((completedUnitIds.length / totalUnits) * 100)) : 0;

  const handlePublish = async () => {
    if (localPreview) {
      if (totalUnits === 0) {
        toast.error('Add at least one lesson unit before publishing.');
        return;
      }
      setCourse((prev) => ({
        ...prev,
        status: 'published',
        currentRevision: prev.currentRevision + 1,
        modules: prev.modules.map((mod) => ({
          ...mod,
          units: mod.units.map((u) => ({ ...u, status: 'published' })),
        })),
      }));
      toast.success('Preview course published locally.');
      return;
    }

    setBusy(true);
    const res = await publishCourseAction({ workspaceSlug, courseId: course.id });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.success(res.success ?? 'Course published.');
    router.refresh();
  };

  const handleEnroll = async () => {
    setBusy(true);
    const res = await enrollCourseAction({ workspaceSlug, courseId: course.id });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.success(res.success ?? 'Enrolled in course.');
    router.refresh();
  };

  const handlePurchase = async () => {
    setBusy(true);
    try {
      const res = await authorizedApiFetch('/v1/commerce/marketplace/checkout', {
        method: 'POST',
        body: JSON.stringify({
          courseIds: [course.id],
          confirmSandbox: true,
          successUrl: window.location.href,
          cancelUrl: window.location.href,
        }),
      });
      if (res.status === 401) {
        toast.info('Sign in to purchase this course.');
        router.push('/sign-in');
        return;
      }
      const json = (await res.json().catch(() => ({}))) as {
        checkoutUrl?: string | null;
        status?: string;
        message?: string;
      };
      if (!res.ok) {
        toast.error(json.message ?? `Checkout failed (HTTP ${res.status}).`);
        return;
      }
      if (json.checkoutUrl) {
        window.location.assign(json.checkoutUrl);
        return;
      }
      toast.success('Course purchased and unlocked!');
      router.refresh();
    } catch {
      toast.error('Start apps/api on :4000 to complete course checkout.');
    } finally {
      setBusy(false);
    }
  };

  const isPaidLocked = course.priceCents > 0 && !isEnrolled && !isAuthor;
  const purchaseLabel = `Purchase Course ($${(course.priceCents / 100).toFixed(2)})`;

  const handleCompleteUnit = async (unitId: string) => {
    setCompletedUnitIds((prev) => (prev.includes(unitId) ? prev : [...prev, unitId]));
    if (localPreview) {
      toast.success('Progress saved locally.');
      return;
    }
    if (!isAuthenticated) {
      toast.info('Sign in to save course progress to your account.');
      return;
    }

    const res = await completeUnitAction({ workspaceSlug, courseId: course.id, unitId });
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(res.success ?? 'Progress saved.');
  };

  const handleSubmitUnit = async (unitId: string, payload: UnitSubmissionPayload) => {
    const res = await submitCourseUnitAction({
      workspaceSlug,
      courseId: course.id,
      unitId,
      quizAnswers: payload.quizAnswers,
      openResponses: payload.openResponses,
    });
    if (res.error || !res.result) {
      throw new Error(res.error ?? 'Could not submit lesson response.');
    }
    if (res.result.passed) {
      setCompletedUnitIds((prev) => (prev.includes(unitId) ? prev : [...prev, unitId]));
    }
    return res.result;
  };

  return (
    <div className="space-y-6">
      <div className="rounded-[1.45rem] border border-border bg-[linear-gradient(100deg,var(--surface)_0%,var(--accent-lavender)_140%)] p-4 shadow-[0_12px_30px_oklch(0.268_0.055_308_/_0.06)] sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-muted-ink">
          <div className="flex items-center gap-2">
            <span>Courses</span>
            <span aria-hidden="true">/</span>
            <span>Curriculum</span>
            <span aria-hidden="true">/</span>
            <span className="truncate text-foreground">{course.title}</span>
          </div>
          {localPreview && (
            <span className="rounded-full bg-accent-peach px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-accent-warm">
              Local Preview Mode
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {isAuthor && (
              <button
                type="button"
                onClick={() => setTab('studio')}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-bold ${
                  tab === 'studio' ? 'bg-primary text-primary-foreground' : 'border border-border bg-surface'
                }`}
              >
                <PlusCircleIcon weight="duotone" className="size-4" /> Author Studio
              </button>
            )}
            <button
              type="button"
              onClick={() => setTab('player')}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-bold ${
                tab === 'player' ? 'bg-primary text-primary-foreground' : 'border border-border bg-surface'
              }`}
            >
              <BookOpenTextIcon weight="duotone" className="size-4" /> Learner View ({completionPct}% done)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full bg-accent-lavender px-3 py-1 font-bold capitalize text-primary">
              {course.status} · rev {course.currentRevision}
            </span>
            <span className="rounded-full bg-accent-peach px-3 py-1 font-bold uppercase text-accent-warm">
              {course.visibility} · {course.priceCents === 0 ? 'Free' : `$${(course.priceCents / 100).toFixed(2)}`}
            </span>
            {!localPreview && !isAuthenticated && (
              <Link
                href="/sign-in"
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-700 px-4 font-bold text-white"
              >
                <SignInIcon weight="bold" className="size-4" />
                Sign in to Enroll
              </Link>
            )}
            {!localPreview && isAuthenticated && !isEnrolled && !isAuthor && course.status === 'published' && (
              isPaidLocked ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handlePurchase()}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-4 font-bold text-primary-foreground disabled:opacity-50"
                >
                  <CreditCardIcon weight="duotone" className="size-4" />
                  {busy ? 'Processing...' : purchaseLabel}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleEnroll()}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-700 px-4 font-bold text-white disabled:opacity-50"
                >
                  Enroll Now
                </button>
              )
            )}
            {isAuthor && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePublish()}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-accent-warm px-4 font-bold text-white disabled:opacity-50"
              >
                <RocketLaunchIcon weight="duotone" className="size-4" />
                {course.status === 'published' ? 'Republish Revision' : 'Publish Course'}
              </button>
            )}
          </div>
        </div>
      </div>

      {tab === 'studio' && isAuthor ? (
        <CurriculumOverviewEditor
          workspaceSlug={workspaceSlug}
          course={course}
          assets={assets}
          localPreview={localPreview}
          onLocalCourseChange={localPreview ? setCourse : undefined}
        />
      ) : (
        <div className="space-y-5">
          {course.status === 'published' && !isEnrolled && !isAuthor && !localPreview && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-accent-sage/55 px-5 py-3 text-xs font-semibold text-foreground">
              <span>
                {isAuthenticated
                  ? 'Previewing published Marketplace track. Enroll to save unit completions and graded scores.'
                  : 'Previewing published Marketplace track. Sign in and enroll to persist quiz scores and completions.'}
              </span>
              {isAuthenticated ? (
                isPaidLocked ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handlePurchase()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 font-bold text-primary-foreground disabled:opacity-50"
                  >
                    <CreditCardIcon weight="duotone" className="size-4" />
                    {busy ? 'Processing...' : purchaseLabel}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleEnroll()}
                    className="rounded-xl bg-emerald-700 px-4 py-2 font-bold text-white disabled:opacity-50"
                  >
                    Enroll Now
                  </button>
                )
              ) : (
                <Link href="/sign-in" className="rounded-xl bg-emerald-700 px-4 py-2 font-bold text-white">
                  Sign in
                </Link>
              )}
            </div>
          )}

          <CoursePreviewPlayer
            courseTitle={course.title}
            sections={learnerSections}
            initialUnitId={initialUnitId}
            syncUnitToUrl={true}
            completedUnitIds={completedUnitIds}
            onCompleteUnit={handleCompleteUnit}
            onSubmitUnit={!localPreview && isAuthenticated ? handleSubmitUnit : undefined}
            className="h-[max(520px,calc(100dvh-12rem))] max-h-[900px]"
          />

          {assets.length > 0 && (
            <section className="glass-card p-5">
              <div className="text-xs font-bold uppercase tracking-wider text-muted-ink">
                Course Files
              </div>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {assets.map((asset) => (
                  <a
                    key={asset.path}
                    href={asset.signedUrl ?? '#'}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-primary hover:border-primary"
                  >
                    <FileArrowDownIcon weight="duotone" className="size-4" />
                    {asset.name}
                  </a>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
