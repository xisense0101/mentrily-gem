'use server';

import { revalidatePath } from 'next/cache';
import { CourseRepositoryError, type AddCourseUnitInput, type CourseSummary } from '@/lib/courses/repository';
import {
  addCourseModuleForRequest,
  addCourseUnitForRequest,
  completeCourseUnitForRequest,
  enrollInCourseForRequest,
  publishCourseDraftForRequest,
  updateCourseDistributionForRequest,
} from '@/lib/courses/server';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import { canAccessWorkspaceArea, findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';

export interface CourseStudioActionResult {
  error?: string;
  success?: string;
}

async function resolveAuthorContext(workspaceSlug: string) {
  const directory = await getWorkspaceDirectory();
  const workspace = directory.mode === 'live' ? findAccessibleWorkspace(directory, workspaceSlug) : null;
  if (!workspace?.organizationId || !canAccessWorkspaceArea(workspace, 'builder')) {
    return null;
  }
  return workspace;
}

export async function addModuleAction(input: {
  workspaceSlug: string;
  courseId: string;
  title: string;
  summary: string;
}): Promise<CourseStudioActionResult> {
  const workspace = await resolveAuthorContext(input.workspaceSlug);
  if (!workspace?.organizationId) return { error: 'Authoring permission required.' };

  try {
    await addCourseModuleForRequest(workspace.organizationId, input.courseId, input.title, input.summary);
    revalidatePath(`/w/${input.workspaceSlug}/courses/${input.courseId}`);
    return { success: 'Module added.' };
  } catch (err) {
    return { error: err instanceof CourseRepositoryError ? err.message : 'Unable to add module.' };
  }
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
  const workspace = await resolveAuthorContext(input.workspaceSlug);
  if (!workspace?.organizationId) return { error: 'Authoring permission required.' };

  try {
    await addCourseUnitForRequest(workspace.organizationId, {
      moduleId: input.moduleId,
      title: input.title,
      kind: input.kind,
      executionProvider: input.executionProvider,
      estimatedMinutes: input.estimatedMinutes,
      content: input.lessonText.trim()
        ? { summary: input.lessonText.trim() }
        : {},
    });
    revalidatePath(`/w/${input.workspaceSlug}/courses/${input.courseId}`);
    return { success: 'Lesson unit added.' };
  } catch (err) {
    return { error: err instanceof CourseRepositoryError ? err.message : 'Unable to add lesson unit.' };
  }
}

export async function updateDistributionAction(input: {
  workspaceSlug: string;
  courseId: string;
  visibility: CourseSummary['visibility'];
  priceCents: number;
}): Promise<CourseStudioActionResult> {
  const workspace = await resolveAuthorContext(input.workspaceSlug);
  if (!workspace?.organizationId) return { error: 'Authoring permission required.' };

  try {
    await updateCourseDistributionForRequest(
      workspace.organizationId,
      input.courseId,
      input.visibility,
      input.priceCents,
    );
    revalidatePath(`/w/${input.workspaceSlug}/courses/${input.courseId}`);
    revalidatePath('/marketplace');
    return { success: 'Distribution settings saved.' };
  } catch (err) {
    return { error: err instanceof CourseRepositoryError ? err.message : 'Unable to update distribution.' };
  }
}

export async function publishCourseAction(input: {
  workspaceSlug: string;
  courseId: string;
}): Promise<CourseStudioActionResult> {
  const workspace = await resolveAuthorContext(input.workspaceSlug);
  if (!workspace?.organizationId) return { error: 'Authoring permission required.' };

  try {
    await publishCourseDraftForRequest(workspace.organizationId, input.courseId);
    revalidatePath(`/w/${input.workspaceSlug}/courses/${input.courseId}`);
    revalidatePath(`/w/${input.workspaceSlug}/builder`);
    revalidatePath('/marketplace');
    return { success: 'Course published.' };
  } catch (err) {
    return { error: err instanceof CourseRepositoryError ? err.message : 'Add at least one lesson unit before publishing.' };
  }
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
