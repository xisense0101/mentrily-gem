import type { SupabaseClient } from '@supabase/supabase-js';

type CourseClient = Pick<SupabaseClient, 'auth' | 'from' | 'rpc'>;

const AUTHOR_ROLES = new Set(['owner', 'partner_admin', 'admin', 'instructor']);
const CATEGORIES = new Set(['general', 'software', 'cybersecurity', 'ai_ml', 'data_science', 'cloud_devops']);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class CourseRepositoryError extends Error {
  constructor(
    readonly code: 'unauthorized' | 'unavailable' | 'invalid_input',
    message: string,
  ) {
    super(message);
    this.name = 'CourseRepositoryError';
  }
}

export interface CourseSummary {
  id: string;
  organizationId: string;
  slug: string;
  title: string;
  description: string;
  category: string;
  status: 'draft' | 'in_review' | 'published' | 'archived';
  visibility: 'organization' | 'marketplace' | 'unlisted';
  priceCents: number;
  currency: string;
  currentRevision: number;
  updatedAt: string;
}

export interface CourseUnit {
  id: string;
  moduleId: string;
  title: string;
  kind: string;
  executionProvider: string;
  content: Record<string, unknown>;
  estimatedMinutes: number;
  position: number;
}

export interface CourseModule {
  id: string;
  title: string;
  summary: string;
  position: number;
  units: CourseUnit[];
}

export interface CourseStructure extends CourseSummary {
  modules: CourseModule[];
}

export interface CreateCourseDraftInput {
  organizationId: string;
  title: string;
  description?: string;
  category?: string;
}

function requireUuid(value: string): void {
  if (!UUID_PATTERN.test(value)) {
    throw new CourseRepositoryError('invalid_input', 'A valid identifier is required.');
  }
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new CourseRepositoryError('unavailable', 'Course data is unavailable.');
  }
  return value as Record<string, unknown>;
}

function stringField(row: Record<string, unknown>, key: string): string {
  if (typeof row[key] !== 'string') {
    throw new CourseRepositoryError('unavailable', 'Course data is unavailable.');
  }
  return row[key] as string;
}

function numberField(row: Record<string, unknown>, key: string): number {
  if (typeof row[key] !== 'number' || !Number.isFinite(row[key])) {
    throw new CourseRepositoryError('unavailable', 'Course data is unavailable.');
  }
  return row[key] as number;
}

function parseCourse(raw: unknown): CourseSummary {
  const row = record(raw);
  const status = stringField(row, 'status');
  const visibility = stringField(row, 'visibility');
  if (!['draft', 'in_review', 'published', 'archived'].includes(status) ||
      !['organization', 'marketplace', 'unlisted'].includes(visibility)) {
    throw new CourseRepositoryError('unavailable', 'Course data is unavailable.');
  }
  return {
    id: stringField(row, 'id'),
    organizationId: stringField(row, 'organization_id'),
    slug: stringField(row, 'slug'),
    title: stringField(row, 'title'),
    description: stringField(row, 'description'),
    category: stringField(row, 'category'),
    status: status as CourseSummary['status'],
    visibility: visibility as CourseSummary['visibility'],
    priceCents: numberField(row, 'price_cents'),
    currency: stringField(row, 'currency'),
    currentRevision: numberField(row, 'current_revision'),
    updatedAt: stringField(row, 'updated_at'),
  };
}

function parseModule(raw: unknown): Omit<CourseModule, 'units'> {
  const row = record(raw);
  return {
    id: stringField(row, 'id'),
    title: stringField(row, 'title'),
    summary: stringField(row, 'summary'),
    position: numberField(row, 'position'),
  };
}

function parseUnit(raw: unknown): CourseUnit {
  const row = record(raw);
  return {
    id: stringField(row, 'id'),
    moduleId: stringField(row, 'module_id'),
    title: stringField(row, 'title'),
    kind: stringField(row, 'kind'),
    executionProvider: stringField(row, 'execution_provider'),
    content: record(row.content),
    estimatedMinutes: numberField(row, 'estimated_minutes'),
    position: numberField(row, 'position'),
  };
}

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

/** Lists courses in one verified author workspace; RLS is an additional database boundary. */
export async function listCreatorCourses(client: CourseClient, organizationId: string): Promise<CourseSummary[]> {
  await requireAuthor(client, organizationId);
  const { data, error } = await client
    .from('courses')
    .select('id, organization_id, slug, title, description, category, status, visibility, price_cents, currency, current_revision, updated_at')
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
    .select('id, organization_id, slug, title, description, category, status, visibility, price_cents, currency, current_revision, updated_at')
    .eq('id', courseId)
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (courseError) throw new CourseRepositoryError('unavailable', 'Course could not be loaded.');
  if (!course) return null;

  const [modulesResult, unitsResult] = await Promise.all([
    client.from('course_modules').select('id, title, summary, position').eq('course_id', courseId).order('position'),
    client.from('course_units').select('id, module_id, title, kind, execution_provider, content, estimated_minutes, position')
      .eq('course_id', courseId).order('position'),
  ]);
  if (modulesResult.error || unitsResult.error) {
    throw new CourseRepositoryError('unavailable', 'Course structure could not be loaded.');
  }
  const units = (unitsResult.data ?? []).map(parseUnit);
  const unitsByModule = new Map<string, CourseUnit[]>();
  for (const unit of units) {
    const group = unitsByModule.get(unit.moduleId) ?? [];
    group.push(unit);
    unitsByModule.set(unit.moduleId, group);
  }
  return {
    ...parseCourse(course),
    modules: (modulesResult.data ?? []).map((raw) => {
      const module = parseModule(raw);
      return { ...module, units: unitsByModule.get(module.id) ?? [] };
    }),
  };
}

export interface AddCourseUnitInput {
  moduleId: string;
  title: string;
  kind: 'TEXT' | 'VIDEO' | 'CODE' | 'NOTEBOOK' | 'CYBER_LAB' | 'AI_LAB' | 'WHITEBOARD' | 'LIVE_SESSION' | 'QUIZ';
  executionProvider?: 'none' | 'onlinecompiler' | 'judge0' | 'piston' | 'jupyterlite' | 'webcontainer' | 'e2b' | 'modal' | 'kata';
  content?: Record<string, unknown>;
  estimatedMinutes?: number;
}

const UNIT_KINDS = new Set<AddCourseUnitInput['kind']>([
  'TEXT', 'VIDEO', 'CODE', 'NOTEBOOK', 'CYBER_LAB', 'AI_LAB', 'WHITEBOARD', 'LIVE_SESSION', 'QUIZ',
]);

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
  const modCourseId = modRow && typeof (modRow as Record<string, unknown>).course_id === 'string'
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

const VISIBILITIES = new Set<CourseSummary['visibility']>(['organization', 'marketplace', 'unlisted']);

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

export interface CourseWorkspaceView {
  course: CourseStructure;
  isEnrolled: boolean;
  completedUnitIds: string[];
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
    .select('id, organization_id, slug, title, description, category, status, visibility, price_cents, currency, current_revision, updated_at')
    .eq('id', courseId)
    .maybeSingle();
  if (courseErr) throw new CourseRepositoryError('unavailable', 'Course could not be loaded.');
  if (!courseRow) return null;

  const summary = parseCourse(courseRow);
  const [modulesRes, unitsRes, enrollRes] = await Promise.all([
    client.from('course_modules').select('id, title, summary, position').eq('course_id', courseId).order('position'),
    client.from('course_units').select('id, module_id, title, kind, execution_provider, content, estimated_minutes, position')
      .eq('course_id', courseId).order('position'),
    client.from('course_enrollments').select('course_id').eq('course_id', courseId).eq('user_id', auth.user.id).maybeSingle(),
  ]);

  if (modulesRes.error) {
    throw new CourseRepositoryError('unavailable', 'Course modules could not be loaded.');
  }

  // Note: unitsRes can return empty when user hasn't enrolled yet (RLS can_access_course_content gates unit rows).
  const units = unitsRes.error ? [] : (unitsRes.data ?? []).map(parseUnit);
  const unitIds = units.map((u) => u.id);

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

  const unitsByModule = new Map<string, CourseUnit[]>();
  for (const unit of units) {
    const group = unitsByModule.get(unit.moduleId) ?? [];
    group.push(unit);
    unitsByModule.set(unit.moduleId, group);
  }

  return {
    course: {
      ...summary,
      modules: (modulesRes.data ?? []).map((raw) => {
        const mod = parseModule(raw);
        return { ...mod, units: unitsByModule.get(mod.id) ?? [] };
      }),
    },
    isEnrolled: Boolean(enrollRes.data),
    completedUnitIds,
  };
}
