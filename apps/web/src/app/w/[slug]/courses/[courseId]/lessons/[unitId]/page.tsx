import { notFound } from 'next/navigation';
import {
  UnitDraftPayloadSchema,
  normalizeUnitContentToBlocks,
  type LessonBlock,
} from '@mentrily/contracts';
import { LessonStudioWorkspace } from '@/components/course-studio/LessonStudioWorkspace';
import { AppShell } from '@/components/shell/AppShell';
import { getCreatorCourseStructureForRequest } from '@/lib/courses/server';
import { canAccessWorkspaceArea, findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';

export const dynamic = 'force-dynamic';

function blocksForUnit(unit: {
  kind: string;
  content: Record<string, unknown>;
  draftContent: Record<string, unknown> | null;
}): LessonBlock[] {
  const staged = UnitDraftPayloadSchema.safeParse(unit.draftContent);
  if (staged.success) return staged.data.blocks;
  const live = UnitDraftPayloadSchema.safeParse(unit.content);
  if (live.success) return live.data.blocks;
  return normalizeUnitContentToBlocks(unit.kind as never, unit.draftContent ?? unit.content);
}

export default async function LessonStudioPage({
  params,
}: {
  params: Promise<{ slug: string; courseId: string; unitId: string }>;
}) {
  const { slug, courseId, unitId } = await params;
  const directory = await getWorkspaceDirectory();
  const workspace = directory.mode === 'live' ? findAccessibleWorkspace(directory, slug) : null;
  if (!workspace?.organizationId || !canAccessWorkspaceArea(workspace, 'builder')) {
    notFound();
  }

  const course = await getCreatorCourseStructureForRequest(workspace.organizationId, courseId);
  const unit = course?.modules.flatMap((module) => module.units).find((item) => item.id === unitId);
  if (!course || !unit) {
    notFound();
  }

  return (
    <AppShell workspace={workspace} workspaces={directory.workspaces}>
      <LessonStudioWorkspace
        workspaceSlug={slug}
        courseId={courseId}
        courseTitle={course.title}
        unitId={unitId}
        initialTitle={unit.title}
        initialMinutes={unit.estimatedMinutes}
        initialBlocks={blocksForUnit(unit)}
        initialStatus={unit.status}
      />
    </AppShell>
  );
}
