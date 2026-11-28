import Link from 'next/link';
import { CoursePreviewPlayer } from '@/components/course-player/CoursePreviewPlayer';
import { SEEDED_PREVIEW_SECTIONS } from '@/components/course-player/demo-course';

export const dynamic = 'force-dynamic';

export default async function SeededCoursePlayerPage({ searchParams }: { searchParams: Promise<{ unit?: string }> }) {
  const { unit } = await searchParams;

  return (
    <main className="h-dvh overflow-hidden bg-[radial-gradient(circle_at_12%_0%,#f0e6ff_0,transparent_28rem),linear-gradient(#faf9f6,#f5f3f8)] p-2 sm:p-4">
      <div className="mx-auto mb-2 flex h-12 max-w-[1500px] items-center justify-between gap-3 sm:mb-3 sm:h-14">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[.15em] text-primary">Seeded learner experience</p>
          <h1 className="truncate font-display text-lg font-black sm:text-xl">Defend the API · full course preview</h1>
        </div>
        <Link href="/demo/course-studio" className="rounded-xl border border-border bg-surface px-4 py-2 text-xs font-bold shadow-sm">Open author studio</Link>
      </div>
      <div className="mx-auto max-w-[1500px]">
        <CoursePreviewPlayer courseTitle="Defend the API" sections={SEEDED_PREVIEW_SECTIONS} initialUnitId={unit} syncUnitToUrl className="h-[calc(100dvh-5.25rem)] sm:h-[calc(100dvh-6.25rem)]" />
      </div>
    </main>
  );
}
