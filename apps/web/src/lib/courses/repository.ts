import type { SupabaseClient } from '@supabase/supabase-js';
import { UnitDraftPayloadSchema, type UnitDraftPayload } from '@mentrily/contracts';
import {
  CourseRepositoryError,
  UUID_PATTERN,
  isPlainRecord,
  isValidCourseThumbnailPath,
  parseCourse,
  parseDashboardStats,
  parseModule,
  parseSubmitFeedbackPayload,
  parseUnit,
  requireDistinctUuidList,
  requireUuid,
  validateUnitSubmissionInput,
  type AddCourseUnitInput,
  type CourseModule,
  type CourseStructure,
  type CourseSummary,
  type CourseUnit,
  type CourseWorkspaceView,
  type CreateCourseDraftInput,
  type SubmitCourseUnitResult,
  type UpdateCourseOverviewInput,
  type WorkspaceDashboardStats,
  type WorkspaceMonthlyActivityPoint,
  type WorkspaceProgressBreakdown,
  type WorkspaceTopLearner,
  type WorkspaceWeeklyActivityPoint,
} from './repository-parsers';

export {
  CourseRepositoryError,
  type AddCourseUnitInput,
  type CourseModule,
  type CourseStructure,
  type CourseSummary,
  type CourseUnit,
  type CourseWorkspaceView,
  type CreateCourseDraftInput,
  type SubmitCourseUnitResult,
  type UpdateCourseOverviewInput,
  type WorkspaceDashboardStats,
  type WorkspaceMonthlyActivityPoint,
  type WorkspaceProgressBreakdown,
  type WorkspaceTopLearner,
  type WorkspaceWeeklyActivityPoint,
};

type CourseClient = Pick<SupabaseClient, 'auth' | 'from' | 'rpc'>;

const AUTHOR_ROLES = new Set(['owner', 'partner_admin', 'admin', 'instructor']);
const CATEGORIES = new Set(['general', 'software', 'cybersecurity', 'ai_ml', 'data_science', 'cloud_devops']);
const COURSE_SELECT_COLUMNS =
  'id, organization_id, slug, title, description, category, status, visibility, price_cents, currency, thumbnail_path, current_revision, updated_at';
const UNIT_KINDS = new Set<AddCourseUnitInput['kind']>([
  'TEXT',
  'VIDEO',
  'CODE',
  'NOTEBOOK',
  'CYBER_LAB',
  'AI_LAB',
  'WHITEBOARD',
  'LIVE_SESSION',
  'QUIZ',
]);
const VISIBILITIES = new Set<CourseSummary['visibility']>(['organization', 'marketplace', 'unlisted']);

async function requireAuthor(client: CourseClient, organizationId: string): Promise<void> {
  requireUuid(organizationId);
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError || !auth.user) {
    throw new CourseRepositoryError('unauthorized', 'Sign in to manage courses.');
  }
  const { data, error } = await client
    .from('organization_memberships')
    .select('role')
    .eq('organization_id', organizationId)
    .eq('user_id', auth.user.id)
    .maybeSingle();
  if (error) throw new CourseRepositoryError('unavailable', 'Workspace access could not be verified.');
  if (!data || !AUTHOR_ROLES.has(data.role as string)) {
    throw new CourseRepositoryError('unauthorized', 'This workspace does not allow course authoring.');
  }
}

async function requireCourseOwnedByOrg(client: CourseClient, organizationId: string, courseId: string): Promise<void> {
  requireUuid(courseId);
  await requireAuthor(client, organizationId);
  const { data, error } = await client
    .from('courses')
    .select('id')
    .eq('id', courseId)
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) throw new CourseRepositoryError('unavailable', 'Course could not be verified.');
  if (!data) throw new CourseRepositoryError('unauthorized', 'Course does not belong to this workspace.');
}

async function requireAuthenticatedUser(client: CourseClient): Promise<void> {
  const { data: auth, error } = await client.auth.getUser();
  if (error || !auth.user) {
    throw new CourseRepositoryError('unauthorized', 'Sign in to access course progress.');
  }
}

function groupUnitsByModule(modulesRaw: unknown[], units: CourseUnit[]): CourseModule[] {
  const unitsByModule = new Map<string, CourseUnit[]>();
  for (const unit of units) {
    const group = unitsByModule.get(unit.moduleId) ?? [];
    group.push(unit);
    unitsByModule.set(unit.moduleId, group);
  }
  return modulesRaw.map((raw) => {
    const mod = parseModule(raw);
    return { ...mod, units: unitsByModule.get(mod.id) ?? [] };
  });
}

/** Lists courses in one verified author workspace; RLS is an additional database boundary. */
export async function listCreatorCourses(client: CourseClient, organizationId: string): Promise<CourseSummary[]> {
  await requireAuthor(client, organizationId);
  const { data, error } = await client
    .from('courses')
    .select(COURSE_SELECT_COLUMNS)
    .eq('organization_id', organizationId)
    .order('updated_at', { ascending: false });
  if (error) throw new CourseRepositoryError('unavailable', 'Courses could not be loaded.');
  return (data ?? []).map(parseCourse);
}

/** Creates a private draft; publishing and marketplace pricing are separate reviewed operations. */
export async function createCourseDraft(client: CourseClient, input: CreateCourseDraftInput): Promise<string> {
  await requireAuthor(client, input.organizationId);
  const title = input.title.trim();
  const description = input.description?.trim() ?? '';
  const category = input.category ?? 'general';
  if (title.length < 1 || title.length > 160 || description.length > 4000 || !CATEGORIES.has(category)) {
    throw new CourseRepositoryError('invalid_input', 'Check the course title, description and category.');
  }
  const { data, error } = await client.rpc('create_course', {
    p_organization_id: input.organizationId,
    p_title: title,
    p_description: description,
    p_category: category,
    p_visibility: 'organization',
    p_price_cents: 0,
  });
  if (error) throw new CourseRepositoryError('unavailable', 'The draft could not be created.');
  if (typeof data !== 'string' || !UUID_PATTERN.test(data)) {
    throw new CourseRepositoryError('unavailable', 'The draft could not be created.');
  }
  return data;
}

/** Reads ordered modules and units for an author, scoped to the same organization as the URL. */
export async function getCreatorCourseStructure(
  client: CourseClient,
  organizationId: string,
  courseId: string,
): Promise<CourseStructure | null> {
  requireUuid(courseId);
  await requireAuthor(client, organizationId);
  const { data: course, error: courseError } = await client
    .from('courses')
    .select(COURSE_SELECT_COLUMNS)
    .eq('id', courseId)
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (courseError) throw new CourseRepositoryError('unavailable', 'Course could not be loaded.');
  if (!course) return null;

  const [modulesResult, unitsResult] = await Promise.all([
    client.from('course_modules').select('id, title, summary, position').eq('course_id', courseId).order('position'),
    client.rpc('get_course_units_for_viewer', { p_course_id: courseId }),
  ]);
  if (modulesResult.error || unitsResult.error) {
    throw new CourseRepositoryError('unavailable', 'Course structure could not be loaded.');
  }
  const rawUnits: unknown[] = Array.isArray(unitsResult.data) ? unitsResult.data : [];
  const units = rawUnits.map((raw: unknown) => parseUnit(raw, { isAuthor: true }));
  return {
    ...parseCourse(course),
    modules: groupUnitsByModule(modulesResult.data ?? [], units),
  };
}

export async function addCourseModule(
  client: CourseClient,
  organizationId: string,
  courseId: string,
  title: string,
  summary = '',
): Promise<string> {
  await requireCourseOwnedByOrg(client, organizationId, courseId);
  const cleanTitle = title.trim();
  const cleanSummary = summary.trim();
  if (cleanTitle.length < 1 || cleanTitle.length > 160 || cleanSummary.length > 2000) {
    throw new CourseRepositoryError('invalid_input', 'Check the module title and summary.');
  }
  const { data, error } = await client.rpc('add_course_module', {
    p_course_id: courseId,
    p_title: cleanTitle,
    p_summary: cleanSummary,
  });
  if (error || typeof data !== 'string' || !UUID_PATTERN.test(data)) {
    throw new CourseRepositoryError('unavailable', 'The module could not be added.');
  }
  return data;
}

export async function addCourseUnit(
  client: CourseClient,
  organizationId: string,
  input: AddCourseUnitInput,
): Promise<string> {
  requireUuid(input.moduleId);
  await requireAuthor(client, organizationId);
  const cleanTitle = input.title.trim();
  if (cleanTitle.length < 1 || cleanTitle.length > 160 || !UNIT_KINDS.has(input.kind)) {
    throw new CourseRepositoryError('invalid_input', 'Check the unit title and kind.');
  }

  const { data: modRow, error: modErr } = await client
    .from('course_modules')
    .select('course_id')
    .eq('id', input.moduleId)
    .maybeSingle();
  if (modErr) throw new CourseRepositoryError('unavailable', 'Module could not be verified.');
  const modCourseId =
    modRow && typeof (modRow as Record<string, unknown>).course_id === 'string'
      ? ((modRow as Record<string, unknown>).course_id as string)
      : null;
  if (!modCourseId) throw new CourseRepositoryError('unauthorized', 'Module not found in this workspace.');
  await requireCourseOwnedByOrg(client, organizationId, modCourseId);

  const minutes = input.estimatedMinutes ?? 10;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 600) {
    throw new CourseRepositoryError('invalid_input', 'Estimated minutes must be between 1 and 600.');
  }

  const { data, error } = await client.rpc('add_course_unit', {
    p_module_id: input.moduleId,
    p_title: cleanTitle,
    p_kind: input.kind,
    p_execution_provider: input.executionProvider ?? 'none',
    p_content: input.content ?? {},
    p_estimated_minutes: minutes,
  });
  if (error || typeof data !== 'string' || !UUID_PATTERN.test(data)) {
    throw new CourseRepositoryError('unavailable', 'The unit could not be added.');
  }
  return data;
}

export async function publishCourseDraft(client: CourseClient, organizationId: string, courseId: string): Promise<void> {
  await requireCourseOwnedByOrg(client, organizationId, courseId);
  const { error } = await client.rpc('publish_course', { p_course_id: courseId });
  if (error) throw new CourseRepositoryError('unavailable', 'Add at least one unit before publishing.');
}

/** Stages an author edit only; live learner content changes exclusively on publish. */
export async function updateCourseUnitDraft(
  client: CourseClient,
  organizationId: string,
  input: { unitId: string; title: string; estimatedMinutes: number; draft: UnitDraftPayload },
): Promise<void> {
  requireUuid(input.unitId);
  await requireAuthor(client, organizationId);
  const title = input.title.trim();
  if (
    title.length < 1 ||
    title.length > 160 ||
    !Number.isInteger(input.estimatedMinutes) ||
    input.estimatedMinutes < 1 ||
    input.estimatedMinutes > 600
  ) {
    throw new CourseRepositoryError('invalid_input', 'Check the lesson title and duration.');
  }
  const parsed = UnitDraftPayloadSchema.safeParse(input.draft);
  if (!parsed.success) throw new CourseRepositoryError('invalid_input', 'Check the lesson blocks before saving.');
  const { error } = await client.rpc('update_course_unit_draft', {
    p_unit_id: input.unitId,
    p_title: title,
    p_draft_content: parsed.data,
    p_estimated_minutes: input.estimatedMinutes,
  });
  if (error) throw new CourseRepositoryError('unavailable', 'The lesson draft could not be saved.');
}

export async function publishCourseUnit(client: CourseClient, organizationId: string, unitId: string): Promise<void> {
  requireUuid(unitId);
  await requireAuthor(client, organizationId);
  const { error } = await client.rpc('publish_course_unit', { p_unit_id: unitId });
  if (error) throw new CourseRepositoryError('unavailable', 'The lesson could not be published.');
}

export async function enrollInCourse(client: CourseClient, courseId: string): Promise<void> {
  requireUuid(courseId);
  await requireAuthenticatedUser(client);
  const { error } = await client.rpc('enroll_in_course', { p_course_id: courseId });
  if (error) throw new CourseRepositoryError('unavailable', 'Could not enroll in this course.');
}

export async function completeCourseUnit(client: CourseClient, unitId: string): Promise<void> {
  requireUuid(unitId);
  await requireAuthenticatedUser(client);
  const { error } = await client.rpc('complete_course_unit', { p_unit_id: unitId });
  if (error) throw new CourseRepositoryError('unavailable', 'Could not record unit completion.');
}

export async function updateCourseDistribution(
  client: CourseClient,
  organizationId: string,
  courseId: string,
  visibility: CourseSummary['visibility'],
  priceCents: number,
): Promise<void> {
  await requireCourseOwnedByOrg(client, organizationId, courseId);
  if (!VISIBILITIES.has(visibility) || !Number.isInteger(priceCents) || priceCents < 0 || priceCents > 10_000_000) {
    throw new CourseRepositoryError('invalid_input', 'Check visibility and price.');
  }
  const { error } = await client.rpc('update_course_distribution', {
    p_course_id: courseId,
    p_visibility: visibility,
    p_price_cents: priceCents,
  });
  if (error) throw new CourseRepositoryError('unavailable', 'Course marketplace settings could not be updated.');
}

function parseSyllabusPreviewRows(rawRows: unknown[]): { modules: CourseModule[]; units: CourseUnit[] } {
  const modulesById = new Map<string, CourseModule>();
  const units: CourseUnit[] = [];

  for (const raw of rawRows) {
    if (!isPlainRecord(raw)) continue;
    const moduleId = typeof raw.module_id === 'string' ? raw.module_id : null;
    const unitId = typeof raw.unit_id === 'string' ? raw.unit_id : null;
    if (!moduleId || !unitId) continue;

    if (!modulesById.has(moduleId)) {
      modulesById.set(moduleId, {
        id: moduleId,
        title: typeof raw.module_title === 'string' ? raw.module_title : 'Module',
        summary: '',
        position: typeof raw.module_position === 'number' ? raw.module_position : modulesById.size,
        units: [],
      });
    }

    const unit: CourseUnit = {
      id: unitId,
      moduleId,
      title: typeof raw.unit_title === 'string' ? raw.unit_title : 'Lesson',
      kind: typeof raw.unit_kind === 'string' ? raw.unit_kind : 'TEXT',
      executionProvider: 'none',
      status: 'published',
      content: { syllabusLocked: true },
      draftContent: null,
      blocks: [],
      estimatedMinutes: typeof raw.estimated_minutes === 'number' ? raw.estimated_minutes : 10,
      position: typeof raw.unit_position === 'number' ? raw.unit_position : units.length,
    };

    units.push(unit);
    modulesById.get(moduleId)!.units.push(unit);
  }

  const modules = Array.from(modulesById.values()).sort((a, b) => a.position - b.position);
  for (const mod of modules) {
    mod.units.sort((a, b) => a.position - b.position);
  }

  return { modules, units };
}

/** Reads locked module & unit syllabus outline for un-enrolled viewers of a published marketplace course. */
export async function getCourseSyllabusPreview(
  client: Pick<SupabaseClient, 'rpc'>,
  courseId: string,
): Promise<CourseModule[]> {
  requireUuid(courseId);
  const { data, error } = await client.rpc('get_course_syllabus_preview', { p_course_id: courseId });
  if (error || !Array.isArray(data) || data.length === 0) {
    return [];
  }
  return parseSyllabusPreviewRows(data).modules;
}

/** Loads a course inside a workspace for either an author (drafts included) or learner (modules + completions). */
export async function getCourseWorkspaceView(
  client: CourseClient,
  organizationId: string,
  courseId: string,
): Promise<CourseWorkspaceView | null> {
  requireUuid(organizationId);
  requireUuid(courseId);
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError || !auth.user) {
    throw new CourseRepositoryError('unauthorized', 'Sign in to view this course.');
  }

  const { data: courseRow, error: courseErr } = await client
    .from('courses')
    .select(COURSE_SELECT_COLUMNS)
    .eq('id', courseId)
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (courseErr) throw new CourseRepositoryError('unavailable', 'Course could not be loaded.');
  if (!courseRow) return null;

  const summary = parseCourse(courseRow);
  const [modulesRes, unitsRes, enrollRes, membershipRes] = await Promise.all([
    client.from('course_modules').select('id, title, summary, position').eq('course_id', courseId).order('position'),
    client.rpc('get_course_units_for_viewer', { p_course_id: courseId }),
    client.from('course_enrollments').select('course_id').eq('course_id', courseId).eq('user_id', auth.user.id).maybeSingle(),
    client
      .from('organization_memberships')
      .select('role')
      .eq('organization_id', organizationId)
      .eq('user_id', auth.user.id)
      .maybeSingle(),
  ]);

  if (modulesRes.error) {
    throw new CourseRepositoryError('unavailable', 'Course modules could not be loaded.');
  }

  // The security-definer viewer RPC is the single course-unit read boundary. It
  // returns draft content only to authors and strips quiz answer keys for learners.
  if (unitsRes.error) {
    throw new CourseRepositoryError('unavailable', 'Course units could not be loaded.');
  }

  const isAuthor = Boolean(
    !membershipRes?.error &&
      membershipRes?.data &&
      AUTHOR_ROLES.has(String((membershipRes.data as Record<string, unknown>).role)),
  );
  const isEnrolled = Boolean(enrollRes.data);
  const rawUnits: unknown[] = Array.isArray(unitsRes.data) ? unitsRes.data : [];
  let units: CourseUnit[] = rawUnits.map((raw: unknown) => parseUnit(raw, { isAuthor }));
  let modules = groupUnitsByModule(modulesRes.data ?? [], units);

  if (
    !isAuthor &&
    !isEnrolled &&
    units.length === 0 &&
    summary.status === 'published' &&
    (summary.visibility === 'marketplace' || summary.visibility === 'unlisted')
  ) {
    const previewRes = await client.rpc('get_course_syllabus_preview', { p_course_id: courseId });
    if (!previewRes.error && Array.isArray(previewRes.data) && previewRes.data.length > 0) {
      const parsedPreview = parseSyllabusPreviewRows(previewRes.data);
      units = parsedPreview.units;
      modules = (modulesRes.data?.length ?? 0) > 0
        ? groupUnitsByModule(modulesRes.data ?? [], units)
        : parsedPreview.modules;
    }
  }

  const unitIds = units.filter((u) => !u.content?.syllabusLocked).map((u) => u.id);

  let completedUnitIds: string[] = [];
  if (unitIds.length > 0) {
    const { data: completions } = await client
      .from('unit_completions')
      .select('unit_id')
      .eq('user_id', auth.user.id)
      .in('unit_id', unitIds);
    completedUnitIds = Array.isArray(completions)
      ? completions.map((c) => String((c as Record<string, unknown>).unit_id))
      : [];
  }

  return {
    course: {
      ...summary,
      modules,
    },
    isAuthor,
    isEnrolled,
    completedUnitIds,
  };
}

/** Updates course overview metadata and scoped Storage thumbnail path atomically via RPC. */
export async function updateCourseOverview(
  client: CourseClient,
  organizationId: string,
  courseId: string,
  input: UpdateCourseOverviewInput,
): Promise<void> {
  requireUuid(organizationId);
  requireUuid(courseId);
  const title = input.title.trim();
  if (title.length < 1 || title.length > 160) {
    throw new CourseRepositoryError('invalid_input', 'Course title must be between 1 and 160 characters.');
  }
  if (input.description !== undefined && input.description.length > 4000) {
    throw new CourseRepositoryError('invalid_input', 'Course description must not exceed 4000 characters.');
  }

  const clearThumbnail = Boolean(input.clearThumbnail);
  let cleanThumbnail: string | null = null;
  if (!clearThumbnail && input.thumbnailPath !== undefined) {
    const trimmedThumb = input.thumbnailPath.trim();
    if (!isValidCourseThumbnailPath(organizationId, courseId, trimmedThumb)) {
      throw new CourseRepositoryError('invalid_input', 'Check the course thumbnail path.');
    }
    cleanThumbnail = trimmedThumb;
  }

  await requireCourseOwnedByOrg(client, organizationId, courseId);
  const { error } = await client.rpc('update_course_overview', {
    p_course_id: courseId,
    p_title: title,
    p_description: input.description ?? null,
    p_thumbnail_path: cleanThumbnail,
    p_clear_thumbnail: clearThumbnail,
  });
  if (error) {
    throw new CourseRepositoryError('unavailable', 'Course overview could not be updated.');
  }
}

/** Submits quiz and open-ended responses for server-side grading, returning per-question boolean feedback without answer keys. */
export async function submitCourseUnit(
  client: CourseClient,
  unitId: string,
  quizAnswers: Record<string, number | number[]> = {},
  openResponses: Record<string, string> = {},
): Promise<SubmitCourseUnitResult> {
  requireUuid(unitId);
  validateUnitSubmissionInput(quizAnswers, openResponses);

  await requireAuthenticatedUser(client);
  const { data, error } = await client.rpc('submit_course_unit', {
    p_unit_id: unitId,
    p_quiz_answers: quizAnswers,
    p_open_responses: openResponses,
  });

  if (error) {
    const rpcError = error as { code?: unknown; message?: unknown; details?: unknown; detail?: unknown };
    if (rpcError.code === '22023') {
      const rawDetail =
        typeof rpcError.details === 'string'
          ? rpcError.details
          : typeof rpcError.detail === 'string'
            ? rpcError.detail
            : null;
      if (rawDetail) {
        try {
          const parsed = JSON.parse(rawDetail) as unknown;
          if (isPlainRecord(parsed) && 'quizzes' in parsed) {
            const msg = typeof rpcError.message === 'string' ? rpcError.message : 'Quiz answers incorrect or incomplete.';
            return parseSubmitFeedbackPayload(parsed, false, 0, msg);
          }
        } catch {
          // Non-JSON 22023 detail falls through to invalid_input error below.
        }
      }
      throw new CourseRepositoryError(
        'invalid_input',
        typeof rpcError.message === 'string' ? rpcError.message : 'Check your quiz answers before submitting.',
      );
    }
    throw new CourseRepositoryError('unavailable', 'Could not submit lesson response.');
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!isPlainRecord(row)) {
    throw new CourseRepositoryError('unavailable', 'Could not submit lesson response.');
  }
  const numericScore = typeof row.score === 'number' && Number.isFinite(row.score) ? row.score : Number(row.score ?? 100);
  return parseSubmitFeedbackPayload(
    row.feedback,
    Boolean(row.passed ?? true),
    Number.isFinite(numericScore) ? numericScore : 100,
  );
}

export async function reorderCourseModules(
  client: CourseClient,
  organizationId: string,
  courseId: string,
  moduleIds: string[],
): Promise<void> {
  requireUuid(organizationId);
  requireUuid(courseId);
  requireDistinctUuidList(moduleIds, 'Module', 200);
  await requireCourseOwnedByOrg(client, organizationId, courseId);
  const { error } = await client.rpc('reorder_course_modules', {
    p_course_id: courseId,
    p_module_ids: moduleIds,
  });
  if (error) throw new CourseRepositoryError('unavailable', 'Could not reorder modules.');
}

export async function renameCourseModule(
  client: CourseClient,
  organizationId: string,
  moduleId: string,
  title: string,
  summary?: string,
): Promise<void> {
  requireUuid(organizationId);
  requireUuid(moduleId);
  const cleanTitle = title.trim();
  const cleanSummary = summary === undefined ? null : summary.trim();
  if (cleanTitle.length < 1 || cleanTitle.length > 160 || (cleanSummary !== null && cleanSummary.length > 2000)) {
    throw new CourseRepositoryError('invalid_input', 'Check the module title and summary.');
  }
  await requireAuthor(client, organizationId);
  const { error } = await client.rpc('rename_course_module', {
    p_module_id: moduleId,
    p_title: cleanTitle,
    p_summary: cleanSummary,
  });
  if (error) throw new CourseRepositoryError('unavailable', 'Could not rename module.');
}

export async function deleteCourseModule(
  client: CourseClient,
  organizationId: string,
  moduleId: string,
): Promise<void> {
  requireUuid(organizationId);
  requireUuid(moduleId);
  await requireAuthor(client, organizationId);
  const { error } = await client.rpc('delete_course_module', { p_module_id: moduleId });
  if (error) throw new CourseRepositoryError('unavailable', 'Could not delete module.');
}

export async function reorderCourseUnits(
  client: CourseClient,
  organizationId: string,
  moduleId: string,
  unitIds: string[],
): Promise<void> {
  requireUuid(organizationId);
  requireUuid(moduleId);
  requireDistinctUuidList(unitIds, 'Unit', 500);
  await requireAuthor(client, organizationId);
  const { error } = await client.rpc('reorder_course_units', {
    p_module_id: moduleId,
    p_unit_ids: unitIds,
  });
  if (error) throw new CourseRepositoryError('unavailable', 'Could not reorder lessons.');
}

export async function moveCourseUnit(
  client: CourseClient,
  organizationId: string,
  unitId: string,
  targetModuleId: string,
  targetPosition: number,
): Promise<void> {
  requireUuid(organizationId);
  requireUuid(unitId);
  requireUuid(targetModuleId);
  if (!Number.isInteger(targetPosition) || targetPosition < 0 || targetPosition > 10_000) {
    throw new CourseRepositoryError('invalid_input', 'Target position must be a non-negative integer.');
  }
  await requireAuthor(client, organizationId);
  const { error } = await client.rpc('move_course_unit', {
    p_unit_id: unitId,
    p_target_module_id: targetModuleId,
    p_target_position: targetPosition,
  });
  if (error) throw new CourseRepositoryError('unavailable', 'Could not move lesson.');
}

export async function deleteCourseUnit(
  client: CourseClient,
  organizationId: string,
  unitId: string,
): Promise<void> {
  requireUuid(organizationId);
  requireUuid(unitId);
  await requireAuthor(client, organizationId);
  const { error } = await client.rpc('delete_course_unit', { p_unit_id: unitId });
  if (error) throw new CourseRepositoryError('unavailable', 'Could not delete lesson.');
}

/** Loads role-gated workspace dashboard metrics via security-definer RPC. */
export async function getWorkspaceDashboardStats(
  client: CourseClient,
  organizationId: string,
): Promise<WorkspaceDashboardStats> {
  requireUuid(organizationId);
  await requireAuthenticatedUser(client);
  const { data, error } = await client.rpc('get_workspace_dashboard_stats', {
    p_organization_id: organizationId,
  });
  if (error || !data) {
    throw new CourseRepositoryError('unavailable', 'Workspace dashboard stats could not be loaded.');
  }
  return parseDashboardStats(data);
}
