import Link from 'next/link';
import { ArrowRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowRight';
import type { CourseSummary } from '@/lib/courses/repository';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import { CreateCourseDraftForm } from './CreateCourseDraftForm';

export function CreatorCourseLibrary({
  workspaceSlug,
  courses,
  loadError,
}: {
  workspaceSlug: string;
  courses: CourseSummary[];
  loadError?: string;
}) {
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
      <section className="glass-card p-5 sm:p-6" aria-labelledby="course-library-heading">
        <div className="mb-5">
          <h2 id="course-library-heading" className="font-display text-2xl font-bold">Courses in this workspace</h2>
          <p className="mt-1 text-sm text-muted-ink">Drafts stay private until you add lessons and publish them.</p>
        </div>
        {loadError ? (
          <div role="alert" className="rounded-2xl border border-accent-warm/30 bg-accent-peach/60 p-5">
            <p className="text-sm font-semibold">{loadError}</p>
            <a href={`/w/${workspaceSlug}/builder`} className="mt-3 inline-flex min-h-11 items-center text-sm font-bold text-primary underline">Try again</a>
          </div>
        ) : courses.length === 0 ? (
          <div className="flex flex-col items-center rounded-2xl bg-accent-lavender/40 px-5 py-8 text-center">
            <EditorialIllustration name="bookshelves" className="h-32 w-auto" />
            <h3 className="mt-3 font-display text-lg font-bold">Your first course starts here</h3>
            <p className="mt-1 max-w-sm text-sm text-muted-ink">Name the outcome, create a private draft, and build one useful lesson at a time.</p>
          </div>
        ) : (
          <ul className="space-y-3">
            {courses.map((course) => (
              <li key={course.id} className="rounded-xl border border-border bg-surface px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-base font-bold">{course.title}</h3>
                      <span className="rounded-full bg-accent-lavender px-2.5 py-0.5 text-[11px] font-bold capitalize text-primary">
                        {course.status.replace('_', ' ')}
                      </span>
                      <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[10px] font-semibold uppercase text-muted-ink">
                        {course.visibility}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-sm text-muted-ink">{course.description || 'No description yet.'}</p>
                  </div>
                  <Link
                    href={`/w/${workspaceSlug}/courses/${course.id}`}
                    className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-bold text-primary-foreground shadow-xs"
                  >
                    Open Studio <ArrowRightIcon weight="bold" className="size-3.5" />
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="glass-card p-5 sm:p-6" aria-labelledby="create-course-heading">
        <h2 id="create-course-heading" className="font-display text-2xl font-bold">Create a course</h2>
        <p className="mb-5 mt-1 text-sm text-muted-ink">Start with a private draft. Publishing comes after your lessons are ready.</p>
        {loadError ? (
          <p className="rounded-xl bg-surface-muted p-3 text-sm text-muted-ink">Course creation is unavailable while this workspace cannot be loaded.</p>
        ) : (
          <CreateCourseDraftForm workspaceSlug={workspaceSlug} />
        )}
      </section>
    </div>
  );
}
