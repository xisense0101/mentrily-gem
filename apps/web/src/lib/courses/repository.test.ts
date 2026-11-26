import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import {
  CourseRepositoryError,
  addCourseModule,
  addCourseUnit,
  completeCourseUnit,
  createCourseDraft,
  enrollInCourse,
  getCreatorCourseStructure,
  listCreatorCourses,
  publishCourseDraft,
  updateCourseDistribution,
} from './repository';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const COURSE_ID = '22222222-2222-4222-8222-222222222222';
const MODULE_ID = '33333333-3333-4333-8333-333333333333';
const UNIT_ID = '44444444-4444-4444-8444-444444444444';
type Client = Pick<SupabaseClient, 'auth' | 'from' | 'rpc'>;

function query(data: unknown, error: unknown = null) {
  const result = { data, error };
  const q = {
    select: vi.fn(),
    eq: vi.fn(),
    order: vi.fn(),
    maybeSingle: vi.fn(async () => result),
    then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve),
  };
  q.select.mockReturnValue(q);
  q.eq.mockReturnValue(q);
  q.order.mockReturnValue(q);
  return q;
}

function clientWith(
  tables: Record<string, ReturnType<typeof query>>,
  role: string | null = 'instructor',
) {
  const membership = query(role ? { role } : null);
  const from = vi.fn((table: string) => table === 'organization_memberships' ? membership : tables[table]);
  const rpc = vi.fn(async (): Promise<{ data: string | null; error: unknown }> => ({ data: COURSE_ID, error: null }));
  const getUser = vi.fn(async () => ({ data: { user: { id: 'user-a' } }, error: null }));
  const client = { auth: { getUser }, from, rpc } as unknown as Client;
  return { client, from, rpc, getUser, membership };
}

const courseRow = {
  id: COURSE_ID,
  organization_id: ORG_ID,
  slug: 'cyber-defense-123456',
  title: 'Cyber Defense',
  description: 'Practical course',
  category: 'cybersecurity',
  status: 'draft',
  visibility: 'organization',
  price_cents: 0,
  currency: 'usd',
  current_revision: 1,
  updated_at: '2026-11-26T00:00:00Z',
};

describe('creator course repository', () => {
  it('rejects non-author memberships before reading courses or calling RPCs', async () => {
    const { client, from, rpc } = clientWith({ courses: query([courseRow]) }, 'member');
    await expect(listCreatorCourses(client, ORG_ID)).rejects.toMatchObject({
      code: 'unauthorized',
    } satisfies Partial<CourseRepositoryError>);
    expect(from).toHaveBeenCalledTimes(1);
    expect(from).not.toHaveBeenCalledWith('courses');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('lists only the requested organization after verifying the current user role', async () => {
    const courses = query([courseRow]);
    const { client, membership } = clientWith({ courses });
    const result = await listCreatorCourses(client, ORG_ID);
    expect(result).toEqual([expect.objectContaining({ id: COURSE_ID, organizationId: ORG_ID, status: 'draft' })]);
    expect(membership.eq).toHaveBeenCalledWith('organization_id', ORG_ID);
    expect(membership.eq).toHaveBeenCalledWith('user_id', 'user-a');
    expect(courses.eq).toHaveBeenCalledWith('organization_id', ORG_ID);
    expect(courses.order).toHaveBeenCalledWith('updated_at', { ascending: false });
  });

  it('creates only a free organization draft through the guarded database RPC', async () => {
    const { client, rpc } = clientWith({});
    const id = await createCourseDraft(client, {
      organizationId: ORG_ID,
      title: '  Cyber Defense  ',
      description: '  Practical course  ',
      category: 'cybersecurity',
    });
    expect(id).toBe(COURSE_ID);
    expect(rpc).toHaveBeenCalledWith('create_course', {
      p_organization_id: ORG_ID,
      p_title: 'Cyber Defense',
      p_description: 'Practical course',
      p_category: 'cybersecurity',
      p_visibility: 'organization',
      p_price_cents: 0,
    });
  });

  it('does not call creation RPC for invalid course input', async () => {
    const { client, rpc } = clientWith({});
    await expect(createCourseDraft(client, { organizationId: ORG_ID, title: '  ' }))
      .rejects.toMatchObject({ code: 'invalid_input' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('assembles ordered modules and units after scoping the course to its organization', async () => {
    const course = query(courseRow);
    const modules = query([{ id: MODULE_ID, title: 'Module 1', summary: '', position: 0 }]);
    const units = query([{ id: UNIT_ID, module_id: MODULE_ID, title: 'Introduction', kind: 'TEXT', execution_provider: 'none', content: {}, estimated_minutes: 10, position: 0 }]);
    const { client } = clientWith({ courses: course, course_modules: modules, course_units: units });
    const result = await getCreatorCourseStructure(client, ORG_ID, COURSE_ID);
    expect(course.eq).toHaveBeenCalledWith('id', COURSE_ID);
    expect(course.eq).toHaveBeenCalledWith('organization_id', ORG_ID);
    expect(result?.modules[0]?.units[0]).toEqual(expect.objectContaining({ id: UNIT_ID, moduleId: MODULE_ID }));
  });

  it('returns null for an absent course and never fetches its modules or units', async () => {
    const { client, from } = clientWith({ courses: query(null) });
    expect(await getCreatorCourseStructure(client, ORG_ID, COURSE_ID)).toBeNull();
    expect(from).not.toHaveBeenCalledWith('course_modules');
    expect(from).not.toHaveBeenCalledWith('course_units');
  });

  it('adds modules, units, publishes, enrolls, and completes units using verified RPCs', async () => {
    const { client, rpc } = clientWith({
      courses: query({ id: COURSE_ID }),
      course_modules: query({ course_id: COURSE_ID }),
    });
    rpc.mockResolvedValueOnce({ data: MODULE_ID, error: null });
    const modId = await addCourseModule(client, ORG_ID, COURSE_ID, '  Module 1  ', 'Summary');
    expect(modId).toBe(MODULE_ID);
    expect(rpc).toHaveBeenCalledWith('add_course_module', {
      p_course_id: COURSE_ID,
      p_title: 'Module 1',
      p_summary: 'Summary',
    });

    rpc.mockResolvedValueOnce({ data: UNIT_ID, error: null });
    const unitId = await addCourseUnit(client, ORG_ID, {
      moduleId: MODULE_ID,
      title: 'Packet Capture',
      kind: 'CYBER_LAB',
      executionProvider: 'e2b',
      estimatedMinutes: 25,
    });
    expect(unitId).toBe(UNIT_ID);
    expect(rpc).toHaveBeenCalledWith('add_course_unit', {
      p_module_id: MODULE_ID,
      p_title: 'Packet Capture',
      p_kind: 'CYBER_LAB',
      p_execution_provider: 'e2b',
      p_content: {},
      p_estimated_minutes: 25,
    });

    rpc.mockResolvedValueOnce({ data: null, error: null });
    await publishCourseDraft(client, ORG_ID, COURSE_ID);
    expect(rpc).toHaveBeenCalledWith('publish_course', { p_course_id: COURSE_ID });

    rpc.mockResolvedValueOnce({ data: null, error: null });
    await enrollInCourse(client, COURSE_ID);
    expect(rpc).toHaveBeenCalledWith('enroll_in_course', { p_course_id: COURSE_ID });

    rpc.mockResolvedValueOnce({ data: null, error: null });
    await completeCourseUnit(client, UNIT_ID);
    expect(rpc).toHaveBeenCalledWith('complete_course_unit', { p_unit_id: UNIT_ID });

    rpc.mockResolvedValueOnce({ data: null, error: null });
    await updateCourseDistribution(client, ORG_ID, COURSE_ID, 'marketplace', 4900);
    expect(rpc).toHaveBeenCalledWith('update_course_distribution', {
      p_course_id: COURSE_ID,
      p_visibility: 'marketplace',
      p_price_cents: 4900,
    });
  });
});
