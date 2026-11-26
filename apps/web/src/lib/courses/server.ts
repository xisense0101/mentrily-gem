import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { UnitDraftPayload } from '@mentrily/contracts';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import {
  addCourseModule,
  addCourseUnit,
  completeCourseUnit,
  createCourseDraft,
  deleteCourseModule,
  deleteCourseUnit,
  enrollInCourse,
  getCourseWorkspaceView,
  getCreatorCourseStructure,
  getWorkspaceDashboardStats,
  listCreatorCourses,
  moveCourseUnit,
  publishCourseDraft,
  publishCourseUnit,
  renameCourseModule,
  reorderCourseModules,
  reorderCourseUnits,
  submitCourseUnit,
  updateCourseDistribution,
  updateCourseOverview,
  updateCourseUnitDraft,
  type AddCourseUnitInput,
  type CourseStructure,
  type CourseSummary,
  type CourseUnit,
  type CreateCourseDraftInput,
  type UpdateCourseOverviewInput,
} from './repository';
import {
  isValidCourseThumbnailPath,
  requireUuid,
} from './repository-parsers';
import {
  deleteCourseAssetPaths,
  hydrateBlockAssetUrls,
  signCourseThumbnailUrl,
  signCourseThumbnailUrls,
} from './storage-urls.server';

async function hydrateUnitAssets(unit: CourseUnit, client: SupabaseClient): Promise<CourseUnit> {
  const [blocks, draftBlocks] = await Promise.all([
    hydrateBlockAssetUrls(unit.blocks, client),
    unit.draftBlocks ? hydrateBlockAssetUrls(unit.draftBlocks, client) : Promise.resolve(undefined),
  ]);

  const content =
    Array.isArray(unit.content.blocks) && blocks.length > 0
      ? { ...unit.content, blocks }
      : unit.content;
  const draftContent =
    unit.draftContent && Array.isArray(unit.draftContent.blocks) && draftBlocks && draftBlocks.length > 0
      ? { ...unit.draftContent, blocks: draftBlocks }
      : unit.draftContent;

  return {
    ...unit,
    content,
    draftContent,
    blocks,
    ...(draftBlocks !== undefined ? { draftBlocks } : {}),
  };
}

async function hydrateCourseStructureAssets(
  structure: CourseStructure,
  client: SupabaseClient,
): Promise<CourseStructure> {
  if (!getSupabaseConfig()) {
    return structure;
  }

  const [thumbnailUrl, modules] = await Promise.all([
    structure.thumbnailPath ? signCourseThumbnailUrl(structure.thumbnailPath, client) : Promise.resolve(null),
    Promise.all(
      structure.modules.map(async (module) => ({
        ...module,
        units: await Promise.all(module.units.map((unit) => hydrateUnitAssets(unit, client))),
      })),
    ),
  ]);

  return {
    ...structure,
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
    modules,
  };
}

export async function listCreatorCoursesForRequest(organizationId: string): Promise<CourseSummary[]> {
  const supabase = await createSupabaseServerClient();
  const courses = await listCreatorCourses(supabase, organizationId);
  if (!getSupabaseConfig() || courses.length === 0) return courses;

  const signedUrls = await signCourseThumbnailUrls(
    courses.map((course) => course.thumbnailPath),
    supabase,
  );
  return courses.map((course) => {
    const thumbnailUrl = course.thumbnailPath ? signedUrls[course.thumbnailPath] : undefined;
    return thumbnailUrl ? { ...course, thumbnailUrl } : course;
  });
}

export async function createCourseDraftForRequest(input: CreateCourseDraftInput) {
  return createCourseDraft(await createSupabaseServerClient(), input);
}

export async function getCreatorCourseStructureForRequest(organizationId: string, courseId: string) {
  const supabase = await createSupabaseServerClient();
  const structure = await getCreatorCourseStructure(supabase, organizationId, courseId);
  return structure ? hydrateCourseStructureAssets(structure, supabase) : null;
}

export async function addCourseModuleForRequest(
  organizationId: string,
  courseId: string,
  title: string,
  summary?: string,
) {
  return addCourseModule(await createSupabaseServerClient(), organizationId, courseId, title, summary);
}

export async function addCourseUnitForRequest(organizationId: string, input: AddCourseUnitInput) {
  return addCourseUnit(await createSupabaseServerClient(), organizationId, input);
}

export async function publishCourseDraftForRequest(organizationId: string, courseId: string) {
  return publishCourseDraft(await createSupabaseServerClient(), organizationId, courseId);
}

export async function updateCourseOverviewForRequest(
  organizationId: string,
  courseId: string,
  input: UpdateCourseOverviewInput,
) {
  requireUuid(organizationId);
  requireUuid(courseId);
  const supabase = await createSupabaseServerClient();
  let previousThumbnailPath: string | null = null;
  if (input.clearThumbnail || input.thumbnailPath !== undefined) {
    const { data: existing } = await supabase
      .from('courses')
      .select('thumbnail_path')
      .eq('id', courseId)
      .eq('organization_id', organizationId)
      .maybeSingle();
    if (existing && typeof existing.thumbnail_path === 'string') {
      const candidate = existing.thumbnail_path.trim();
      if (isValidCourseThumbnailPath(organizationId, courseId, candidate)) {
        previousThumbnailPath = candidate;
      }
    }
  }

  await updateCourseOverview(supabase, organizationId, courseId, input);

  if (
    previousThumbnailPath &&
    (input.clearThumbnail || (input.thumbnailPath && input.thumbnailPath.trim() !== previousThumbnailPath))
  ) {
    await deleteCourseAssetPaths([previousThumbnailPath], supabase);
  }
}

export async function updateCourseUnitDraftForRequest(
  organizationId: string,
  input: { unitId: string; title: string; estimatedMinutes: number; draft: UnitDraftPayload },
) {
  return updateCourseUnitDraft(await createSupabaseServerClient(), organizationId, input);
}

export async function publishCourseUnitForRequest(organizationId: string, unitId: string) {
  return publishCourseUnit(await createSupabaseServerClient(), organizationId, unitId);
}

export async function enrollInCourseForRequest(courseId: string) {
  return enrollInCourse(await createSupabaseServerClient(), courseId);
}

export async function completeCourseUnitForRequest(unitId: string) {
  return completeCourseUnit(await createSupabaseServerClient(), unitId);
}

export async function submitCourseUnitForRequest(
  unitId: string,
  quizAnswers: Record<string, number | number[]> = {},
  openResponses: Record<string, string> = {},
) {
  return submitCourseUnit(await createSupabaseServerClient(), unitId, quizAnswers, openResponses);
}

export async function updateCourseDistributionForRequest(
  organizationId: string,
  courseId: string,
  visibility: CourseSummary['visibility'],
  priceCents: number,
) {
  return updateCourseDistribution(await createSupabaseServerClient(), organizationId, courseId, visibility, priceCents);
}

export async function getCourseWorkspaceViewForRequest(organizationId: string, courseId: string) {
  const supabase = await createSupabaseServerClient();
  const view = await getCourseWorkspaceView(supabase, organizationId, courseId);
  if (!view) return null;
  return {
    ...view,
    course: await hydrateCourseStructureAssets(view.course, supabase),
  };
}

export async function reorderCourseModulesForRequest(
  organizationId: string,
  courseId: string,
  moduleIds: string[],
) {
  return reorderCourseModules(await createSupabaseServerClient(), organizationId, courseId, moduleIds);
}

export async function renameCourseModuleForRequest(
  organizationId: string,
  moduleId: string,
  title: string,
  summary?: string,
) {
  return renameCourseModule(await createSupabaseServerClient(), organizationId, moduleId, title, summary);
}

export async function deleteCourseModuleForRequest(organizationId: string, moduleId: string) {
  return deleteCourseModule(await createSupabaseServerClient(), organizationId, moduleId);
}

export async function reorderCourseUnitsForRequest(
  organizationId: string,
  moduleId: string,
  unitIds: string[],
) {
  return reorderCourseUnits(await createSupabaseServerClient(), organizationId, moduleId, unitIds);
}

export async function moveCourseUnitForRequest(
  organizationId: string,
  unitId: string,
  targetModuleId: string,
  targetPosition: number,
) {
  return moveCourseUnit(await createSupabaseServerClient(), organizationId, unitId, targetModuleId, targetPosition);
}

export async function deleteCourseUnitForRequest(organizationId: string, unitId: string) {
  return deleteCourseUnit(await createSupabaseServerClient(), organizationId, unitId);
}

export async function getWorkspaceDashboardStatsForRequest(organizationId: string) {
  return getWorkspaceDashboardStats(await createSupabaseServerClient(), organizationId);
}
