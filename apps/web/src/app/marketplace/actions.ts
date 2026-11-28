'use server';

import { revalidatePath } from 'next/cache';
import { CourseRepositoryError } from '@/lib/courses/repository';
import { enrollInCourseForRequest } from '@/lib/courses/server';

export interface MarketplaceEnrollResult {
  ok: boolean;
  errorCode?: 'unauthorized' | 'unavailable' | 'invalid_input';
  error?: string;
  success?: string;
}

/** Enrolls the signed-in user in a free published marketplace course. */
export async function enrollMarketplaceCourseAction(courseId: string): Promise<MarketplaceEnrollResult> {
  try {
    await enrollInCourseForRequest(courseId);
    revalidatePath('/marketplace');
    return { ok: true, success: 'Enrolled in free marketplace course!' };
  } catch (err) {
    if (err instanceof CourseRepositoryError) {
      return { ok: false, errorCode: err.code, error: err.message };
    }
    return { ok: false, errorCode: 'unavailable', error: 'Unable to enroll in this course.' };
  }
}
