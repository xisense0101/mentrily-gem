import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import {
  CourseRepositoryError,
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
} from './repository';
import { parseUnit } from './repository-parsers';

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

  it('assembles ordered modules and units via viewer RPC after scoping the course to its organization', async () => {
    const course = query(courseRow);
    const modules = query([{ id: MODULE_ID, title: 'Module 1', summary: '', position: 0 }]);
    const { client, from, rpc } = clientWith({ courses: course, course_modules: modules });
    rpc.mockResolvedValueOnce({
      data: [
        {
          id: UNIT_ID,
          module_id: MODULE_ID,
          title: 'Introduction',
          kind: 'TEXT',
          execution_provider: 'none',
          status: 'draft',
          content: {},
          draft_content: { blocks: [{ id: 'b-1', type: 'text', html: '<p>Draft</p>' }] },
          estimated_minutes: 10,
          position: 0,
        },
      ],
      error: null,
    } as never);

    const result = await getCreatorCourseStructure(client, ORG_ID, COURSE_ID);
    expect(course.eq).toHaveBeenCalledWith('id', COURSE_ID);
    expect(course.eq).toHaveBeenCalledWith('organization_id', ORG_ID);
    expect(from).not.toHaveBeenCalledWith('course_units');
    expect(rpc).toHaveBeenCalledWith('get_course_units_for_viewer', { p_course_id: COURSE_ID });
    expect(result?.modules[0]?.units[0]).toEqual(
      expect.objectContaining({
        id: UNIT_ID,
        moduleId: MODULE_ID,
        draftBlocks: [{ id: 'b-1', type: 'text', html: '<p>Draft</p>' }],
      }),
    );
  });

  it('returns null for an absent course and never fetches its modules or units', async () => {
    const { client, from, rpc } = clientWith({ courses: query(null) });
    expect(await getCreatorCourseStructure(client, ORG_ID, COURSE_ID)).toBeNull();
    expect(from).not.toHaveBeenCalledWith('course_modules');
    expect(from).not.toHaveBeenCalledWith('course_units');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('uses the viewer-safe unit RPC and scopes the course read to its workspace', async () => {
    const course = query(courseRow);
    const modules = query([{ id: MODULE_ID, title: 'Module 1', summary: '', position: 0 }]);
    const enrollment = query(null);
    const completions = query([]);
    const { client, rpc } = clientWith({
      courses: course,
      course_modules: modules,
      course_enrollments: enrollment,
      unit_completions: completions,
    });
    rpc.mockResolvedValueOnce({
      data: [{ id: UNIT_ID, module_id: MODULE_ID, title: 'Safe quiz', kind: 'QUIZ', execution_provider: 'none', status: 'published', content: { blocks: [{ type: 'quiz', question: 'Q', choices: ['A', 'B'] }] }, draft_content: null, estimated_minutes: 5, position: 0 }],
      error: null,
    } as never);

    const view = await getCourseWorkspaceView(client, ORG_ID, COURSE_ID);
    expect(course.eq).toHaveBeenCalledWith('organization_id', ORG_ID);
    expect(rpc).toHaveBeenCalledWith('get_course_units_for_viewer', { p_course_id: COURSE_ID });
    expect(view?.course.modules[0]?.units[0]?.content).not.toHaveProperty('correctChoiceIndex');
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

  it('strips correctIndex and correctIndexes for non-author learners in getCourseWorkspaceView', async () => {
    const course = query({ ...courseRow, thumbnail_path: `${ORG_ID}/${COURSE_ID}/cover.png` });
    const modules = query([{ id: MODULE_ID, title: 'Module 1', summary: '', position: 0 }]);
    const enrollment = query({ course_id: COURSE_ID });
    const completions = query([]);
    const { client, rpc } = clientWith(
      {
        courses: course,
        course_modules: modules,
        course_enrollments: enrollment,
        unit_completions: completions,
      },
      'member',
    );

    rpc.mockResolvedValueOnce({
      data: [
        {
          id: UNIT_ID,
          module_id: MODULE_ID,
          title: 'Security Quiz',
          kind: 'QUIZ',
          execution_provider: 'none',
          status: 'published',
          content: {
            blocks: [
              {
                id: 'quiz-1',
                type: 'quiz',
                question: 'Which port is HTTPS?',
                choices: ['80', '443', '22'],
                selectionMode: 'single',
                correctIndex: 1,
              },
              {
                id: 'quiz-2',
                type: 'quiz',
                question: 'Select private CIDRs',
                choices: ['10.0.0.0/8', '8.8.8.8/32', '192.168.0.0/16'],
                selectionMode: 'multiple',
                correctIndexes: [0, 2],
              },
            ],
          },
          draft_content: {
            blocks: [
              {
                id: 'draft-1',
                type: 'quiz',
                question: 'Unpublished draft',
                choices: ['A', 'B'],
                selectionMode: 'single',
                correctIndex: 0,
              },
            ],
          },
          estimated_minutes: 5,
          position: 0,
        },
      ],
      error: null,
    } as never);

    const view = await getCourseWorkspaceView(client, ORG_ID, COURSE_ID);
    expect(view?.course.thumbnailPath).toBe(`${ORG_ID}/${COURSE_ID}/cover.png`);
    const unit = view?.course.modules[0]?.units[0];
    expect(unit?.draftContent).toBeNull();
    expect(unit?.draftBlocks).toBeUndefined();
    expect(unit?.blocks).toHaveLength(2);
    expect(unit?.blocks?.[0]).not.toHaveProperty('correctIndex');
    expect(unit?.blocks?.[1]).not.toHaveProperty('correctIndexes');
    const contentBlocks = (unit?.content.blocks ?? []) as Array<Record<string, unknown>>;
    expect(contentBlocks[0]).not.toHaveProperty('correctIndex');
    expect(contentBlocks[1]).not.toHaveProperty('correctIndexes');
  });

  it('preserves draftBlocks and quiz answer keys for authors in getCourseWorkspaceView', async () => {
    const course = query(courseRow);
    const modules = query([{ id: MODULE_ID, title: 'Module 1', summary: '', position: 0 }]);
    const enrollment = query(null);
    const completions = query([]);
    const { client, rpc } = clientWith(
      {
        courses: course,
        course_modules: modules,
        course_enrollments: enrollment,
        unit_completions: completions,
      },
      'instructor',
    );

    rpc.mockResolvedValueOnce({
      data: [
        {
          id: UNIT_ID,
          module_id: MODULE_ID,
          title: 'Author Quiz',
          kind: 'QUIZ',
          execution_provider: 'none',
          status: 'draft',
          content: {
            blocks: [
              {
                id: 'quiz-live',
                type: 'quiz',
                question: 'Live Q',
                choices: ['A', 'B'],
                selectionMode: 'single',
                correctIndex: 1,
              },
            ],
          },
          draft_content: {
            blocks: [
              {
                id: 'quiz-draft',
                type: 'quiz',
                question: 'Draft Q',
                choices: ['X', 'Y', 'Z'],
                selectionMode: 'multiple',
                correctIndexes: [0, 2],
              },
            ],
          },
          estimated_minutes: 8,
          position: 0,
        },
      ],
      error: null,
    } as never);

    const view = await getCourseWorkspaceView(client, ORG_ID, COURSE_ID);
    const unit = view?.course.modules[0]?.units[0];
    expect(unit?.blocks?.[0]).toMatchObject({ id: 'quiz-live', correctIndex: 1 });
    expect(unit?.draftBlocks?.[0]).toMatchObject({ id: 'quiz-draft', correctIndexes: [0, 2] });
  });

  it('updates course overview and validates invalid inputs before RPC', async () => {
    const { client, rpc } = clientWith({ courses: query({ id: COURSE_ID }) });
    rpc.mockResolvedValueOnce({ data: null, error: null });

    await updateCourseOverview(client, ORG_ID, COURSE_ID, {
      title: '  Updated Cyber Defense  ',
      description: 'Updated description',
      thumbnailPath: `${ORG_ID}/${COURSE_ID}/cover.png`,
    });

    expect(rpc).toHaveBeenCalledWith('update_course_overview', {
      p_course_id: COURSE_ID,
      p_title: 'Updated Cyber Defense',
      p_description: 'Updated description',
      p_thumbnail_path: `${ORG_ID}/${COURSE_ID}/cover.png`,
      p_clear_thumbnail: false,
    });

    await expect(
      updateCourseOverview(client, ORG_ID, 'not-a-uuid', { title: 'Valid' }),
    ).rejects.toMatchObject({ code: 'invalid_input' });

    await expect(
      updateCourseOverview(client, ORG_ID, COURSE_ID, {
        title: 'Valid',
        thumbnailPath: `../${ORG_ID}/${COURSE_ID}/cover.png`,
      }),
    ).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('submits course units for server grading on pass and parses 22023 feedback without answer keys', async () => {
    const { client, rpc } = clientWith({});
    rpc.mockResolvedValueOnce({
      data: [
        {
          passed: true,
          score: 100,
          feedback: {
            quizzes: { 'q-1': { correct: true }, 'q-2': { correct: true } },
            correctCount: 2,
            totalQuizzes: 2,
            score: 100,
          },
        },
      ],
      error: null,
    } as never);

    const passResult = await submitCourseUnit(
      client,
      UNIT_ID,
      { 'q-1': 1, 'q-2': [0, 2] },
      { 'open-1': 'Use least privilege.' },
    );
    expect(rpc).toHaveBeenCalledWith('submit_course_unit', {
      p_unit_id: UNIT_ID,
      p_quiz_answers: { 'q-1': 1, 'q-2': [0, 2] },
      p_open_responses: { 'open-1': 'Use least privilege.' },
    });
    expect(passResult).toEqual({
      passed: true,
      score: 100,
      quizzes: { 'q-1': { correct: true }, 'q-2': { correct: true } },
      totalQuizzes: 2,
      correctCount: 2,
    });

    rpc.mockResolvedValueOnce({
      data: null,
      error: {
        code: '22023',
        message: 'quiz answers incorrect or incomplete',
        details: JSON.stringify({
          quizzes: {
            'q-1': { correct: true, correctIndex: 99 },
            'q-2': { correct: false, correctIndexes: [0, 2] },
          },
          correctCount: 1,
          totalQuizzes: 2,
          score: 50,
        }),
      },
    } as never);

    const failResult = await submitCourseUnit(client, UNIT_ID, { 'q-1': 1, 'q-2': [1] });
    expect(failResult).toEqual({
      passed: false,
      score: 50,
      quizzes: { 'q-1': { correct: true }, 'q-2': { correct: false } },
      totalQuizzes: 2,
      correctCount: 1,
      message: 'quiz answers incorrect or incomplete',
    });
    expect(failResult.quizzes['q-1']).not.toHaveProperty('correctIndex');
    expect(failResult.quizzes['q-2']).not.toHaveProperty('correctIndexes');

    await expect(submitCourseUnit(client, 'bad-unit-id', {})).rejects.toMatchObject({
      code: 'invalid_input',
    });
  });

  it('validates and invokes module and unit reorder, rename, move, and delete RPCs', async () => {
    const MODULE_2 = '55555555-5555-4555-8555-555555555555';
    const UNIT_2 = '66666666-6666-4666-8666-666666666666';
    const { client, rpc } = clientWith({ courses: query({ id: COURSE_ID }) });

    rpc.mockResolvedValue({ data: null, error: null });

    await reorderCourseModules(client, ORG_ID, COURSE_ID, [MODULE_2, MODULE_ID]);
    expect(rpc).toHaveBeenCalledWith('reorder_course_modules', {
      p_course_id: COURSE_ID,
      p_module_ids: [MODULE_2, MODULE_ID],
    });

    await renameCourseModule(client, ORG_ID, MODULE_ID, '  Module One  ', '  Updated summary  ');
    expect(rpc).toHaveBeenCalledWith('rename_course_module', {
      p_module_id: MODULE_ID,
      p_title: 'Module One',
      p_summary: 'Updated summary',
    });

    await deleteCourseModule(client, ORG_ID, MODULE_ID);
    expect(rpc).toHaveBeenCalledWith('delete_course_module', {
      p_module_id: MODULE_ID,
    });

    await reorderCourseUnits(client, ORG_ID, MODULE_ID, [UNIT_2, UNIT_ID]);
    expect(rpc).toHaveBeenCalledWith('reorder_course_units', {
      p_module_id: MODULE_ID,
      p_unit_ids: [UNIT_2, UNIT_ID],
    });

    await moveCourseUnit(client, ORG_ID, UNIT_ID, MODULE_2, 1);
    expect(rpc).toHaveBeenCalledWith('move_course_unit', {
      p_unit_id: UNIT_ID,
      p_target_module_id: MODULE_2,
      p_target_position: 1,
    });

    await deleteCourseUnit(client, ORG_ID, UNIT_ID);
    expect(rpc).toHaveBeenCalledWith('delete_course_unit', {
      p_unit_id: UNIT_ID,
    });

    rpc.mockClear();

    await expect(reorderCourseModules(client, ORG_ID, 'bad', [MODULE_ID])).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(reorderCourseModules(client, ORG_ID, COURSE_ID, [])).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(reorderCourseModules(client, ORG_ID, COURSE_ID, [MODULE_ID, MODULE_ID])).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(renameCourseModule(client, ORG_ID, 'bad', 'Title')).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(renameCourseModule(client, ORG_ID, MODULE_ID, '   ')).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(deleteCourseModule(client, ORG_ID, 'bad')).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(reorderCourseUnits(client, ORG_ID, 'bad', [UNIT_ID])).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(reorderCourseUnits(client, ORG_ID, MODULE_ID, [UNIT_ID, 'bad'])).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(moveCourseUnit(client, ORG_ID, UNIT_ID, 'bad', 0)).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(moveCourseUnit(client, ORG_ID, UNIT_ID, MODULE_2, -1)).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(deleteCourseUnit(client, ORG_ID, 'bad')).rejects.toMatchObject({ code: 'invalid_input' });

    expect(rpc).not.toHaveBeenCalled();
  });

  it('loads workspace dashboard stats and rejects invalid organization UUIDs', async () => {
    const { client, rpc } = clientWith({});
    rpc.mockResolvedValueOnce({
      data: {
        role: 'instructor',
        is_staff: true,
        seats_used: 4,
        max_seats: 25,
        total_courses: 3,
        published_courses: 2,
        total_enrollments: 18,
        completed_units_count: 42,
        avg_score: 91.5,
        activity_series: {
          weekly: [{ label: 'Mon', date: '2026-11-20', completions: 5, enrollments: 2 }],
          monthly: [{ label: 'Nov', month: '2026-11', completions: 42, enrollments: 18 }],
        },
        top_learners: [{ anonId: 'abc123def456', label: 'Learner #ABC123', xp: 592, completedUnits: 5, avgScore: 92 }],
        progress_breakdown: { passed: 4, inProgress: 8, enrolled: 6, notStarted: 2 },
      },
      error: null,
    } as never);

    const stats = await getWorkspaceDashboardStats(client, ORG_ID);
    expect(rpc).toHaveBeenCalledWith('get_workspace_dashboard_stats', {
      p_organization_id: ORG_ID,
    });
    expect(stats).toEqual({
      role: 'instructor',
      isStaff: true,
      seatsUsed: 4,
      maxSeats: 25,
      totalCourses: 3,
      publishedCourses: 2,
      totalEnrollments: 18,
      completedUnitsCount: 42,
      avgScore: 91.5,
      activitySeries: {
        weekly: [{ label: 'Mon', date: '2026-11-20', completions: 5, enrollments: 2 }],
        monthly: [{ label: 'Nov', month: '2026-11', completions: 42, enrollments: 18 }],
      },
      topLearners: [{ anonId: 'abc123def456', label: 'Learner #ABC123', xp: 592, completedUnits: 5, avgScore: 92 }],
      progressBreakdown: { passed: 4, inProgress: 8, enrolled: 6, notStarted: 2 },
    });

    await expect(getWorkspaceDashboardStats(client, 'invalid-org')).rejects.toMatchObject({
      code: 'invalid_input',
    });
  });

  it('fails closed in parseUnit when options are omitted', () => {
    const unit = parseUnit({
      id: UNIT_ID,
      module_id: MODULE_ID,
      title: 'Quiz Unit',
      kind: 'QUIZ',
      execution_provider: 'none',
      status: 'published',
      content: {
        blocks: [
          {
            id: 'q-1',
            type: 'quiz',
            question: 'Question',
            choices: ['A', 'B'],
            selectionMode: 'single',
            correctIndex: 1,
          },
        ],
      },
      draft_content: {
        blocks: [{ id: 'd-1', type: 'text', html: '<p>Secret draft</p>' }],
      },
      estimated_minutes: 5,
      position: 0,
    });

    expect(unit.draftContent).toBeNull();
    expect(unit.draftBlocks).toBeUndefined();
    expect(unit.blocks[0]).not.toHaveProperty('correctIndex');
    expect((unit.content.blocks as Array<Record<string, unknown>>)[0]).not.toHaveProperty('correctIndex');
  });

  it('validates and saves unit drafts via updateCourseUnitDraft and publishes via publishCourseUnit', async () => {
    const { client, rpc } = clientWith({});
    rpc.mockResolvedValue({ data: null, error: null });

    const validDraft = {
      blocks: [
        { id: 'b-1', type: 'text' as const, html: '<p>Lesson body</p>' },
        { id: 'b-2', type: 'video' as const, url: 'https://cdn.example.com/lesson.mp4', title: 'Intro' },
      ],
    };

    await updateCourseUnitDraft(client, ORG_ID, {
      unitId: UNIT_ID,
      title: '  Updated Lesson  ',
      estimatedMinutes: 20,
      draft: validDraft,
    });

    expect(rpc).toHaveBeenCalledWith('update_course_unit_draft', {
      p_unit_id: UNIT_ID,
      p_title: 'Updated Lesson',
      p_draft_content: validDraft,
      p_estimated_minutes: 20,
    });

    await publishCourseUnit(client, ORG_ID, UNIT_ID);
    expect(rpc).toHaveBeenCalledWith('publish_course_unit', { p_unit_id: UNIT_ID });

    rpc.mockClear();

    await expect(
      updateCourseUnitDraft(client, ORG_ID, {
        unitId: 'bad-unit-id',
        title: 'Lesson',
        estimatedMinutes: 10,
        draft: validDraft,
      }),
    ).rejects.toMatchObject({ code: 'invalid_input' });

    await expect(
      updateCourseUnitDraft(client, ORG_ID, {
        unitId: UNIT_ID,
        title: '   ',
        estimatedMinutes: 10,
        draft: validDraft,
      }),
    ).rejects.toMatchObject({ code: 'invalid_input' });

    await expect(
      updateCourseUnitDraft(client, ORG_ID, {
        unitId: UNIT_ID,
        title: 'Lesson',
        estimatedMinutes: 0,
        draft: validDraft,
      }),
    ).rejects.toMatchObject({ code: 'invalid_input' });

    await expect(
      updateCourseUnitDraft(client, ORG_ID, {
        unitId: UNIT_ID,
        title: 'Lesson',
        estimatedMinutes: 601,
        draft: validDraft,
      }),
    ).rejects.toMatchObject({ code: 'invalid_input' });

    await expect(
      updateCourseUnitDraft(client, ORG_ID, {
        unitId: UNIT_ID,
        title: 'Lesson',
        estimatedMinutes: 10,
        draft: {
          blocks: [{ id: 'b-bad', type: 'video', url: 'http://insecure.example.com/video.mp4', title: 'Bad' }],
        },
      }),
    ).rejects.toMatchObject({ code: 'invalid_input' });

    await expect(
      updateCourseUnitDraft(client, ORG_ID, {
        unitId: UNIT_ID,
        title: 'Lesson',
        estimatedMinutes: 10,
        draft: {
          blocks: Array.from({ length: 8 }, (_, idx) => ({
            id: `b-${idx}`,
            type: 'text' as const,
            html: 'x'.repeat(40_000),
          })),
        },
      }),
    ).rejects.toMatchObject({ code: 'invalid_input' });

    await expect(publishCourseUnit(client, ORG_ID, 'not-a-uuid')).rejects.toMatchObject({
      code: 'invalid_input',
    });

    expect(rpc).not.toHaveBeenCalled();
  });
});
