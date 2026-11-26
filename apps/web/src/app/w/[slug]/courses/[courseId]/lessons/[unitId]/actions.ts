'use server';

import { revalidatePath } from 'next/cache';
import { UnitDraftPayloadSchema, type LessonBlock } from '@mentrily/contracts';
import { CourseRepositoryError, type SubmitCourseUnitResult } from '@/lib/courses/repository';
import {
  publishCourseUnitForRequest,
  submitCourseUnitForRequest,
  updateCourseUnitDraftForRequest,
} from '@/lib/courses/server';
import { canAccessWorkspaceArea, findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';

async function authorWorkspace(slug: string) {
  const directory = await getWorkspaceDirectory();
  const workspace = directory.mode === 'live' ? findAccessibleWorkspace(directory, slug) : null;
  return workspace?.organizationId && canAccessWorkspaceArea(workspace, 'builder')
    ? workspace
    : null;
}

export async function saveLessonDraftAction(input: {
  workspaceSlug: string;
  courseId: string;
  unitId: string;
  title: string;
  estimatedMinutes: number;
  blocks: LessonBlock[];
}): Promise<{ success?: string; error?: string }> {
  const workspace = await authorWorkspace(input.workspaceSlug);
  if (!workspace?.organizationId) {
    return { error: 'Authoring permission required.' };
  }

  const draft = UnitDraftPayloadSchema.safeParse({ blocks: input.blocks });
  if (!draft.success) {
    return { error: 'One or more lesson blocks are invalid.' };
  }

  try {
    await updateCourseUnitDraftForRequest(workspace.organizationId, {
      unitId: input.unitId,
      title: input.title,
      estimatedMinutes: input.estimatedMinutes,
      draft: draft.data,
    });
    revalidatePath(`/w/${input.workspaceSlug}/courses/${input.courseId}`);
    return { success: 'Saved' };
  } catch (error) {
    return {
      error: error instanceof CourseRepositoryError ? error.message : 'Could not save lesson draft.',
    };
  }
}

export async function publishLessonAction(input: {
  workspaceSlug: string;
  courseId: string;
  unitId: string;
}): Promise<{ success?: string; error?: string }> {
  const workspace = await authorWorkspace(input.workspaceSlug);
  if (!workspace?.organizationId) {
    return { error: 'Authoring permission required.' };
  }

  try {
    await publishCourseUnitForRequest(workspace.organizationId, input.unitId);
    revalidatePath(`/w/${input.workspaceSlug}/courses/${input.courseId}`);
    return { success: 'Published' };
  } catch (error) {
    return {
      error: error instanceof CourseRepositoryError ? error.message : 'Could not publish lesson.',
    };
  }
}

export async function submitLessonUnitAction(input: {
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
  } catch (error) {
    return {
      error:
        error instanceof CourseRepositoryError ? error.message : 'Could not submit lesson unit.',
    };
  }
}
