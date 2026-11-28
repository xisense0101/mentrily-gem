'use server';

import { revalidatePath } from 'next/cache';
import {
  CourseRepositoryError,
  type AddCourseUnitInput,
} from '@/lib/courses/repository';
import {
  addCourseModuleForRequest,
  addCourseUnitForRequest,
  createCourseDraftForRequest,
  updateCourseUnitDraftForRequest,
} from '@/lib/courses/server';
import { canAccessWorkspaceArea, findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';
import { buildAiUnitBlocks, parseDraftForm } from './draft-input';

export type DraftActionState = {
  error?: string;
  success?: string;
  createdId?: string;
};

export async function createCourseDraftAction(
  _previous: DraftActionState,
  formData: FormData,
): Promise<DraftActionState> {
  const slug = formData.get('workspaceSlug');
  const input = parseDraftForm(formData);
  if (typeof slug !== 'string' || !/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(slug) || !input) {
    return { error: 'Check the course title, description and category.' };
  }

  try {
    const directory = await getWorkspaceDirectory();
    const workspace = directory.mode === 'live' ? findAccessibleWorkspace(directory, slug) : null;
    if (!workspace || !workspace.organizationId || !canAccessWorkspaceArea(workspace, 'builder')) {
      return { error: 'You do not have course authoring access to this workspace.' };
    }

    const createdId = await createCourseDraftForRequest({
      organizationId: workspace.organizationId,
      ...input,
    });
    revalidatePath(`/w/${slug}/builder`);
    return { createdId, success: 'Draft created. Open Studio to add modules and publish.' };
  } catch (error) {
    if (error instanceof CourseRepositoryError) {
      return {
        error: error.code === 'unauthorized'
          ? 'You do not have course authoring access to this workspace.'
          : error.code === 'invalid_input'
            ? 'Check the course title, description and category.'
            : 'The draft could not be created. Please try again.',
      };
    }
    return { error: 'The draft could not be created. Please try again.' };
  }
}

export interface SaveAiBlueprintPayload {
  workspaceSlug: string;
  title: string;
  category: string;
  modules: Array<{
    title: string;
    summary: string;
    lessonHtml?: string;
    quizQuestion?: string;
    quizChoices?: string[];
    correctChoiceIndex?: number;
    starterCode?: string;
    language?: string;
    units: Array<{
      title: string;
      kind: AddCourseUnitInput['kind'];
      objective: string;
      estimatedMinutes: number;
      recommendedRuntime: NonNullable<AddCourseUnitInput['executionProvider']>;
      lessonHtml?: string;
      quizQuestion?: string;
      quizChoices?: string[];
      correctChoiceIndex?: number;
      starterCode?: string;
      language?: string;
    }>;
  }>;
}

export async function saveAiBlueprintAction(
  payload: SaveAiBlueprintPayload,
): Promise<{ courseId?: string; error?: string }> {
  const directory = await getWorkspaceDirectory();
  const workspace = directory.mode === 'live' ? findAccessibleWorkspace(directory, payload.workspaceSlug) : null;
  if (!workspace?.organizationId || !canAccessWorkspaceArea(workspace, 'builder')) {
    return { error: 'Sign in with authoring permission in this workspace to persist AI blueprints.' };
  }

  try {
    const courseId = await createCourseDraftForRequest({
      organizationId: workspace.organizationId,
      title: payload.title.trim().slice(0, 160),
      description: `Synthesized AI blueprint (${payload.modules.length} modules).`,
      category: ['general', 'software', 'cybersecurity', 'ai_ml', 'data_science', 'cloud_devops'].includes(
        payload.category,
      )
        ? payload.category
        : 'general',
    });

    for (const mod of payload.modules.slice(0, 10)) {
      const moduleId = await addCourseModuleForRequest(
        workspace.organizationId,
        courseId,
        mod.title.trim().slice(0, 160) || 'Untitled Module',
        mod.summary.trim().slice(0, 2000),
      );
      for (const unit of mod.units.slice(0, 12)) {
        const unitTitle = unit.title.trim().slice(0, 160) || 'Interactive Lesson';
        const estimatedMinutes = Math.max(1, Math.min(600, Math.round(unit.estimatedMinutes || 10)));
        const blocks = buildAiUnitBlocks(mod, unit);
        const unitId = await addCourseUnitForRequest(workspace.organizationId, {
          moduleId,
          title: unitTitle,
          kind: unit.kind,
          executionProvider: unit.recommendedRuntime,
          estimatedMinutes,
          content: { blocks },
        });
        await updateCourseUnitDraftForRequest(workspace.organizationId, {
          unitId,
          title: unitTitle,
          estimatedMinutes,
          draft: { blocks },
        });
      }
    }

    revalidatePath(`/w/${payload.workspaceSlug}/builder`);
    return { courseId };
  } catch (error) {
    return {
      error: error instanceof CourseRepositoryError ? error.message : 'Unable to save AI blueprint right now.',
    };
  }
}
