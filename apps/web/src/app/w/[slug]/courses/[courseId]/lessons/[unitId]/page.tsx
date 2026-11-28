import { notFound } from 'next/navigation';
import {
  UnitDraftPayloadSchema,
  canonicalizeUnitComposition,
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
  blocks?: LessonBlock[];
  draftBlocks?: LessonBlock[];
}): LessonBlock[] {
  if (unit.draftBlocks !== undefined) return canonicalizeUnitComposition(unit.draftBlocks, unit.kind);
  if (unit.draftContent !== null) {
    const staged = UnitDraftPayloadSchema.safeParse(unit.draftContent);
    return canonicalizeUnitComposition(staged.success
      ? staged.data.blocks
      : normalizeUnitContentToBlocks(unit.kind as never, unit.draftContent), unit.kind);
  }
  if (unit.blocks !== undefined) return canonicalizeUnitComposition(unit.blocks, unit.kind);
  const live = UnitDraftPayloadSchema.safeParse(unit.content);
  return canonicalizeUnitComposition(live.success
    ? live.data.blocks
    : normalizeUnitContentToBlocks(unit.kind as never, unit.content), unit.kind);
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
        curriculum={course.modules.map((module) => ({
          id: module.id,
          title: module.title,
          units: module.units.map((item) => ({
            id: item.id,
            title: item.title,
            status: item.status,
          })),
        }))}
      />
    </AppShell>
  );
}
