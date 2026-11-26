'use server';

import { revalidatePath } from 'next/cache';
import { createDefaultBlock, type LessonBlockType } from '@mentrily/contracts';
import {
  CourseRepositoryError,
  type AddCourseUnitInput,
  type CourseSummary,
  type SubmitCourseUnitResult,
} from '@/lib/courses/repository';
import {
  addCourseModuleForRequest,
  addCourseUnitForRequest,
  completeCourseUnitForRequest,
  deleteCourseModuleForRequest,
  deleteCourseUnitForRequest,
  enrollInCourseForRequest,
  moveCourseUnitForRequest,
  publishCourseDraftForRequest,
  renameCourseModuleForRequest,
  reorderCourseModulesForRequest,
  reorderCourseUnitsForRequest,
  submitCourseUnitForRequest,
  updateCourseDistributionForRequest,
  updateCourseOverviewForRequest,
} from '@/lib/courses/server';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import { canAccessWorkspaceArea, findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';

export interface CourseStudioActionResult {
  id?: string;
  error?: string;
  success?: string;
}

const DEFAULT_BLOCK_TYPE_BY_KIND: Record<AddCourseUnitInput['kind'], LessonBlockType> = {
  TEXT: 'text',
  VIDEO: 'video',
  WHITEBOARD: 'whiteboard',
  QUIZ: 'quiz',
  LIVE_SESSION: 'text',
  CODE: 'code',
  NOTEBOOK: 'notebook',
  CYBER_LAB: 'cyber_lab',
  AI_LAB: 'ai_lab',
};

async function resolveAuthorContext(workspaceSlug: string) {
  const directory = await getWorkspaceDirectory();
  const workspace = directory.mode === 'live' ? findAccessibleWorkspace(directory, workspaceSlug) : null;
  if (!workspace?.organizationId || !canAccessWorkspaceArea(workspace, 'builder')) {
    return null;
  }
  return workspace;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

async function runAuthorAction(
  workspaceSlug: string,
  courseId: string,
  fallbackError: string,
  work: (organizationId: string) => Promise<CourseStudioActionResult>,
  options?: { revalidateMarketplace?: boolean; revalidateBuilder?: boolean },
): Promise<CourseStudioActionResult> {
  const workspace = await resolveAuthorContext(workspaceSlug);
  if (!workspace?.organizationId) {
    return { error: 'Authoring permission required.' };
  }

  try {
    const result = await work(workspace.organizationId);
    revalidatePath(`/w/${workspaceSlug}/courses/${courseId}`);
    if (options?.revalidateBuilder) {
      revalidatePath(`/w/${workspaceSlug}/builder`);
    }
    if (options?.revalidateMarketplace) {
      revalidatePath('/marketplace');
    }
    return result;
  } catch (err) {
    return { error: err instanceof CourseRepositoryError ? err.message : fallbackError };
  }
}

export async function addModuleAction(input: {
  workspaceSlug: string;
  courseId: string;
  title: string;
  summary: string;
}): Promise<CourseStudioActionResult> {
  return runAuthorAction(
    input.workspaceSlug,
    input.courseId,
    'Unable to add module.',
    async (organizationId) => {
      const id = await addCourseModuleForRequest(organizationId, input.courseId, input.title, input.summary);
      return { id, success: 'Module added.' };
    },
  );
}

export async function renameModuleAction(input: {
  workspaceSlug: string;
  courseId: string;
  moduleId: string;
  title: string;
  summary?: string;
}): Promise<CourseStudioActionResult> {
  return runAuthorAction(
    input.workspaceSlug,
    input.courseId,
    'Unable to rename module.',
    async (organizationId) => {
      await renameCourseModuleForRequest(organizationId, input.moduleId, input.title, input.summary);
      return { success: 'Module updated.' };
    },
  );
}

export async function deleteModuleAction(input: {
  workspaceSlug: string;
  courseId: string;
  moduleId: string;
}): Promise<CourseStudioActionResult> {
  return runAuthorAction(
    input.workspaceSlug,
    input.courseId,
    'Unable to delete module.',
    async (organizationId) => {
      await deleteCourseModuleForRequest(organizationId, input.moduleId);
      return { success: 'Module removed.' };
    },
  );
}

export async function reorderModulesAction(input: {
  workspaceSlug: string;
  courseId: string;
  moduleIds: string[];
}): Promise<CourseStudioActionResult> {
  return runAuthorAction(
    input.workspaceSlug,
    input.courseId,
    'Unable to reorder modules.',
    async (organizationId) => {
      await reorderCourseModulesForRequest(organizationId, input.courseId, input.moduleIds);
      return { success: 'Module order saved.' };
    },
  );
}

export async function addUnitAction(input: {
  workspaceSlug: string;
  courseId: string;
  moduleId: string;
  title: string;
  kind: AddCourseUnitInput['kind'];
  executionProvider: NonNullable<AddCourseUnitInput['executionProvider']>;
  estimatedMinutes: number;
  lessonText: string;
}): Promise<CourseStudioActionResult> {
  return runAuthorAction(
    input.workspaceSlug,
    input.courseId,
    'Unable to add lesson unit.',
    async (organizationId) => {
      const trimmedText = input.lessonText.trim();
      const blocks = [];
      if (trimmedText) {
        blocks.push({
          ...createDefaultBlock('text'),
          type: 'text' as const,
          html: `<p>${escapeHtml(trimmedText)}</p>`,
        });
      }
      const primaryType = DEFAULT_BLOCK_TYPE_BY_KIND[input.kind];
      if (primaryType !== 'text' || blocks.length === 0) {
        blocks.push(createDefaultBlock(primaryType));
      }

      const id = await addCourseUnitForRequest(organizationId, {
        moduleId: input.moduleId,
        title: input.title,
        kind: input.kind,
        executionProvider: input.executionProvider,
        estimatedMinutes: input.estimatedMinutes,
        content: { blocks },
      });
      return { id, success: 'Lesson unit added.' };
    },
  );
}

export async function reorderUnitsAction(input: {
  workspaceSlug: string;
  courseId: string;
  moduleId: string;
  unitIds: string[];
}): Promise<CourseStudioActionResult> {
  return runAuthorAction(
    input.workspaceSlug,
    input.courseId,
    'Unable to reorder lessons.',
    async (organizationId) => {
      await reorderCourseUnitsForRequest(organizationId, input.moduleId, input.unitIds);
      return { success: 'Lesson order saved.' };
    },
  );
}

export async function moveUnitAction(input: {
  workspaceSlug: string;
  courseId: string;
  unitId: string;
  targetModuleId: string;
  targetPosition: number;
}): Promise<CourseStudioActionResult> {
  return runAuthorAction(
    input.workspaceSlug,
    input.courseId,
    'Unable to move lesson.',
    async (organizationId) => {
      await moveCourseUnitForRequest(
        organizationId,
        input.unitId,
        input.targetModuleId,
        input.targetPosition,
      );
      return { success: 'Lesson moved.' };
    },
  );
}

export async function deleteUnitAction(input: {
  workspaceSlug: string;
  courseId: string;
  unitId: string;
}): Promise<CourseStudioActionResult> {
  return runAuthorAction(
    input.workspaceSlug,
    input.courseId,
    'Unable to delete lesson.',
    async (organizationId) => {
      await deleteCourseUnitForRequest(organizationId, input.unitId);
      return { success: 'Lesson deleted.' };
    },
  );
}

export async function updateCourseOverviewAction(input: {
  workspaceSlug: string;
  courseId: string;
  title: string;
  description?: string;
  thumbnailPath?: string;
  clearThumbnail?: boolean;
}): Promise<CourseStudioActionResult> {
  return runAuthorAction(
    input.workspaceSlug,
    input.courseId,
    'Unable to update course overview.',
    async (organizationId) => {
      await updateCourseOverviewForRequest(organizationId, input.courseId, {
        title: input.title,
        description: input.description,
        thumbnailPath: input.thumbnailPath,
        clearThumbnail: input.clearThumbnail,
      });
      return { success: input.clearThumbnail ? 'Thumbnail reset.' : 'Course overview updated.' };
    },
    { revalidateBuilder: true, revalidateMarketplace: true },
  );
}

export async function updateDistributionAction(input: {
  workspaceSlug: string;
  courseId: string;
  visibility: CourseSummary['visibility'];
  priceCents: number;
}): Promise<CourseStudioActionResult> {
  return runAuthorAction(
    input.workspaceSlug,
    input.courseId,
    'Unable to update distribution.',
    async (organizationId) => {
      await updateCourseDistributionForRequest(
        organizationId,
        input.courseId,
        input.visibility,
        input.priceCents,
      );
      return { success: 'Distribution settings saved.' };
    },
    { revalidateMarketplace: true },
  );
}

export async function publishCourseAction(input: {
  workspaceSlug: string;
  courseId: string;
}): Promise<CourseStudioActionResult> {
  return runAuthorAction(
    input.workspaceSlug,
    input.courseId,
    'Add at least one lesson unit before publishing.',
    async (organizationId) => {
      await publishCourseDraftForRequest(organizationId, input.courseId);
      return { success: 'Course published.' };
    },
    { revalidateBuilder: true, revalidateMarketplace: true },
  );
}

export async function enrollCourseAction(input: {
  workspaceSlug: string;
  courseId: string;
}): Promise<CourseStudioActionResult> {
  try {
    await enrollInCourseForRequest(input.courseId);
    revalidatePath(`/w/${input.workspaceSlug}/courses/${input.courseId}`);
    return { success: 'Enrolled in course.' };
  } catch (err) {
    return { error: err instanceof CourseRepositoryError ? err.message : 'Unable to enroll.' };
  }
}

export async function completeUnitAction(input: {
  workspaceSlug: string;
  courseId: string;
  unitId: string;
}): Promise<CourseStudioActionResult> {
  try {
    await completeCourseUnitForRequest(input.unitId);
    revalidatePath(`/w/${input.workspaceSlug}/courses/${input.courseId}`);
    return { success: 'Progress saved.' };
  } catch (err) {
    return { error: err instanceof CourseRepositoryError ? err.message : 'Could not save progress.' };
  }
}

export async function submitCourseUnitAction(input: {
  workspaceSlug: string;
  courseId: string;
  unitId: string;
  quizAnswers?: Record<string, number | number[]>;
  openResponses?: Record<string, string>;
}): Promise<{ result?: SubmitCourseUnitResult; error?: string }> {
  try {
    const result = await submitCourseUnitForRequest(
      input.unitId,
      input.quizAnswers ?? {},
      input.openResponses ?? {},
    );
    revalidatePath(`/w/${input.workspaceSlug}/courses/${input.courseId}`);
    return { result };
  } catch (err) {
    return {
      error: err instanceof CourseRepositoryError ? err.message : 'Could not submit lesson response.',
    };
  }
}

export async function createSignedAssetUploadAction(input: {
  workspaceSlug: string;
  courseId: string;
  fileName: string;
}): Promise<{ path?: string; token?: string; error?: string }> {
  if (!getSupabaseConfig()) return { error: 'Supabase Storage not configured.' };
  const workspace = await resolveAuthorContext(input.workspaceSlug);
  if (!workspace?.organizationId) return { error: 'Authoring permission required to upload course files.' };
  if (!/^[0-9a-f-]{36}$/i.test(input.courseId)) return { error: 'Invalid course ID.' };

  const cleanName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 80) || 'resource.bin';
  const objectPath = `${workspace.organizationId}/${input.courseId}/${Date.now()}-${cleanName}`;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.storage.from('mentrily-assets').createSignedUploadUrl(objectPath);
  if (error || !data) {
    return { error: 'Could not generate Storage signed upload URL.' };
  }
  return { path: data.path, token: data.token };
}
