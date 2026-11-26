import 'server-only';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  addCourseModule,
  addCourseUnit,
  completeCourseUnit,
  createCourseDraft,
  enrollInCourse,
  getCourseWorkspaceView,
  getCreatorCourseStructure,
  listCreatorCourses,
  publishCourseDraft,
  updateCourseDistribution,
  type AddCourseUnitInput,
  type CourseSummary,
  type CreateCourseDraftInput,
} from './repository';

export async function listCreatorCoursesForRequest(organizationId: string) {
  return listCreatorCourses(await createSupabaseServerClient(), organizationId);
}

export async function createCourseDraftForRequest(input: CreateCourseDraftInput) {
  return createCourseDraft(await createSupabaseServerClient(), input);
}

export async function getCreatorCourseStructureForRequest(organizationId: string, courseId: string) {
  return getCreatorCourseStructure(await createSupabaseServerClient(), organizationId, courseId);
}

export async function addCourseModuleForRequest(organizationId: string, courseId: string, title: string, summary?: string) {
  return addCourseModule(await createSupabaseServerClient(), organizationId, courseId, title, summary);
}

export async function addCourseUnitForRequest(organizationId: string, input: AddCourseUnitInput) {
  return addCourseUnit(await createSupabaseServerClient(), organizationId, input);
}

export async function publishCourseDraftForRequest(organizationId: string, courseId: string) {
  return publishCourseDraft(await createSupabaseServerClient(), organizationId, courseId);
}

export async function enrollInCourseForRequest(courseId: string) {
  return enrollInCourse(await createSupabaseServerClient(), courseId);
}

export async function completeCourseUnitForRequest(unitId: string) {
  return completeCourseUnit(await createSupabaseServerClient(), unitId);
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
  return getCourseWorkspaceView(await createSupabaseServerClient(), organizationId, courseId);
}
