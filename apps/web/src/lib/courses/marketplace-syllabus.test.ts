import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { getCourseSyllabusPreview, getCourseWorkspaceView } from './repository';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const COURSE_ID = '22222222-2222-4222-8222-222222222222';
const MODULE_ID = '33333333-3333-4333-8333-333333333333';
const UNIT_ID = '44444444-4444-4444-8444-444444444444';

function query(data: unknown, error: unknown = null) {
  const result = { data, error };
  const q = {
    select: vi.fn(),
    eq: vi.fn(),
    in: vi.fn(),
    order: vi.fn(),
    maybeSingle: vi.fn(async () => result),
    then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve),
  };
  q.select.mockReturnValue(q);
  q.eq.mockReturnValue(q);
  q.in.mockReturnValue(q);
  q.order.mockReturnValue(q);
  return q;
}

describe('marketplace syllabus preview', () => {
  it('loads locked syllabus modules and units for un-enrolled viewers of published marketplace courses', async () => {
    const course = query({
      id: COURSE_ID,
      organization_id: ORG_ID,
      slug: 'zero-trust-101',
      title: 'Zero Trust Architecture',
      description: 'Published track',
      category: 'cybersecurity',
      status: 'published',
      visibility: 'marketplace',
      price_cents: 14900,
      currency: 'usd',
      current_revision: 2,
      updated_at: '2026-11-26T00:00:00Z',
    });
    const modules = query([{ id: MODULE_ID, title: 'Module 1: Foundations', summary: '', position: 0 }]);
    const enrollment = query(null);
    const membership = query(null);

    const from = vi.fn((table: string) => {
      if (table === 'courses') return course;
      if (table === 'course_modules') return modules;
      if (table === 'course_enrollments') return enrollment;
      if (table === 'organization_memberships') return membership;
      return query([]);
    });

    const rpc = vi.fn(async (fnName: string) => {
      if (fnName === 'get_course_units_for_viewer') {
        return { data: [], error: null };
      }
      if (fnName === 'get_course_syllabus_preview') {
        return {
          data: [
            {
              module_id: MODULE_ID,
              module_title: 'Module 1: Foundations',
              module_position: 0,
              unit_id: UNIT_ID,
              unit_title: 'Zero Trust Threat Model',
              unit_kind: 'CYBER_LAB',
              unit_position: 0,
              estimated_minutes: 25,
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    });

    const client = {
      auth: { getUser: vi.fn(async () => ({ data: { user: { id: 'learner-1' } }, error: null })) },
      from,
      rpc,
    } as unknown as Pick<SupabaseClient, 'auth' | 'from' | 'rpc'>;

    const view = await getCourseWorkspaceView(client, ORG_ID, COURSE_ID);
    expect(rpc).toHaveBeenCalledWith('get_course_syllabus_preview', { p_course_id: COURSE_ID });
    expect(view?.isEnrolled).toBe(false);
    expect(view?.course.modules[0]?.units[0]).toMatchObject({
      id: UNIT_ID,
      title: 'Zero Trust Threat Model',
      kind: 'CYBER_LAB',
      estimatedMinutes: 25,
      content: { syllabusLocked: true },
      blocks: [],
    });

    const publicModules = await getCourseSyllabusPreview(client, COURSE_ID);
    expect(publicModules).toHaveLength(1);
    expect(publicModules[0]?.units[0]?.title).toBe('Zero Trust Threat Model');
  });
});
