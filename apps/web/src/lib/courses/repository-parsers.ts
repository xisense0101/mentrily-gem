import {
  normalizeUnitContentToBlocks,
  sanitizeBlocksForLearner,
  type LessonBlock,
} from '@mentrily/contracts';

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_SUBMISSION_BYTES = 65_536;
const utf8Encoder = new TextEncoder();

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
  thumbnailPath?: string;
  thumbnailUrl?: string;
  currentRevision: number;
  updatedAt: string;
}

export interface CourseUnit {
  id: string;
  moduleId: string;
  title: string;
  kind: string;
  executionProvider: string;
  status: 'draft' | 'published';
  content: Record<string, unknown>;
  /** Present only for an authorized author. Never render this for learner views. */
  draftContent: Record<string, unknown> | null;
  blocks: LessonBlock[];
  /** Present only for an authorized author. Never render this for learner views. */
  draftBlocks?: LessonBlock[];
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

export interface AddCourseUnitInput {
  moduleId: string;
  title: string;
  kind: 'TEXT' | 'VIDEO' | 'CODE' | 'NOTEBOOK' | 'CYBER_LAB' | 'AI_LAB' | 'WHITEBOARD' | 'LIVE_SESSION' | 'QUIZ';
  executionProvider?: 'none' | 'onlinecompiler' | 'judge0' | 'piston' | 'jupyterlite' | 'webcontainer' | 'e2b' | 'modal' | 'kata';
  content?: Record<string, unknown>;
  estimatedMinutes?: number;
}

export interface CourseWorkspaceView {
  course: CourseStructure;
  isAuthor: boolean;
  isEnrolled: boolean;
  completedUnitIds: string[];
}

export interface UpdateCourseOverviewInput {
  title: string;
  description?: string;
  thumbnailPath?: string;
  clearThumbnail?: boolean;
}

export interface SubmitCourseUnitResult {
  passed: boolean;
  score: number;
  quizzes: Record<string, { correct: boolean }>;
  totalQuizzes: number;
  correctCount: number;
  message?: string;
}

export interface WorkspaceWeeklyActivityPoint {
  label: string;
  date: string;
  completions: number;
  enrollments: number;
}

export interface WorkspaceMonthlyActivityPoint {
  label: string;
  month: string;
  completions: number;
  enrollments: number;
}

export interface WorkspaceTopLearner {
  anonId: string;
  label: string;
  xp: number;
  completedUnits: number;
  avgScore: number;
}

export interface WorkspaceProgressBreakdown {
  passed: number;
  inProgress: number;
  enrolled: number;
  notStarted: number;
}

export interface WorkspaceDashboardStats {
  role: string;
  isStaff: boolean;
  seatsUsed: number;
  maxSeats: number;
  totalCourses: number;
  publishedCourses: number;
  totalEnrollments: number;
  completedUnitsCount: number;
  avgScore: number;
  activitySeries: {
    weekly: WorkspaceWeeklyActivityPoint[];
    monthly: WorkspaceMonthlyActivityPoint[];
  };
  topLearners: WorkspaceTopLearner[];
  progressBreakdown: WorkspaceProgressBreakdown;
}

export function requireUuid(value: string): void {
  if (!UUID_PATTERN.test(value)) {
    throw new CourseRepositoryError('invalid_input', 'A valid identifier is required.');
  }
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function record(value: unknown): Record<string, unknown> {
  if (!isPlainRecord(value)) {
    throw new CourseRepositoryError('unavailable', 'Course data is unavailable.');
  }
  return value;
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

function nonNegativeNumber(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

export function parseCourse(raw: unknown): CourseSummary {
  const row = record(raw);
  const status = stringField(row, 'status');
  const visibility = stringField(row, 'visibility');
  if (
    !['draft', 'in_review', 'published', 'archived'].includes(status) ||
    !['organization', 'marketplace', 'unlisted'].includes(visibility)
  ) {
    throw new CourseRepositoryError('unavailable', 'Course data is unavailable.');
  }
  const rawThumb = row.thumbnail_path;
  const thumbnailPath = typeof rawThumb === 'string' && rawThumb.trim().length > 0 ? rawThumb.trim() : undefined;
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
    ...(thumbnailPath ? { thumbnailPath } : {}),
    currentRevision: numberField(row, 'current_revision'),
    updatedAt: stringField(row, 'updated_at'),
  };
}

export function parseModule(raw: unknown): Omit<CourseModule, 'units'> {
  const row = record(raw);
  return {
    id: stringField(row, 'id'),
    title: stringField(row, 'title'),
    summary: stringField(row, 'summary'),
    position: numberField(row, 'position'),
  };
}

function sanitizeContentForLearner(rawContent: Record<string, unknown>): Record<string, unknown> {
  const { correctChoiceIndex: _legacyIdx, correctIndexes: _legacyMany, blocks: rawBlocks, ...rest } = rawContent;
  if (!Array.isArray(rawBlocks)) {
    return rest;
  }
  const safeBlocks = rawBlocks.map((entry) => {
    if (!isPlainRecord(entry)) return entry;
    if (entry.type !== 'quiz') return { ...entry };
    const {
      correctIndex: _ci,
      correctChoiceIndex: _cci,
      correctIndexes: _cis,
      ...quizRest
    } = entry;
    return quizRest;
  });
  return { ...rest, blocks: safeBlocks };
}

export function parseUnit(raw: unknown, options?: { isAuthor?: boolean }): CourseUnit {
  const row = record(raw);
  const status = stringField(row, 'status');
  if (status !== 'draft' && status !== 'published') {
    throw new CourseRepositoryError('unavailable', 'Course data is unavailable.');
  }

  const isAuthor = options?.isAuthor ?? false;
  const kind = stringField(row, 'kind');
  const rawContent = record(row.content);
  const rawDraftContent = row.draft_content;
  const parsedBlocks = normalizeUnitContentToBlocks(kind, rawContent);

  if (!isAuthor) {
    return {
      id: stringField(row, 'id'),
      moduleId: stringField(row, 'module_id'),
      title: stringField(row, 'title'),
      kind,
      executionProvider: stringField(row, 'execution_provider'),
      status,
      content: sanitizeContentForLearner(rawContent),
      draftContent: null,
      blocks: sanitizeBlocksForLearner(parsedBlocks),
      estimatedMinutes: numberField(row, 'estimated_minutes'),
      position: numberField(row, 'position'),
    };
  }

  const draftContent = rawDraftContent === null || rawDraftContent === undefined ? null : record(rawDraftContent);
  return {
    id: stringField(row, 'id'),
    moduleId: stringField(row, 'module_id'),
    title: stringField(row, 'title'),
    kind,
    executionProvider: stringField(row, 'execution_provider'),
    status,
    content: rawContent,
    draftContent,
    blocks: parsedBlocks,
    ...(draftContent !== null ? { draftBlocks: normalizeUnitContentToBlocks(kind, draftContent) } : {}),
    estimatedMinutes: numberField(row, 'estimated_minutes'),
    position: numberField(row, 'position'),
  };
}

export function isValidCourseThumbnailPath(organizationId: string, courseId: string, path: string): boolean {
  if (!path || path.length > 512 || path.includes('..')) return false;
  const escapedPrefix = `${organizationId}/${courseId}/`.toLowerCase();
  const lower = path.toLowerCase();
  const suffix = lower.startsWith(`courses/${escapedPrefix}`)
    ? path.slice(`courses/${escapedPrefix}`.length)
    : lower.startsWith(escapedPrefix)
      ? path.slice(escapedPrefix.length)
      : null;
  if (!suffix) return false;
  return (
    /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/.test(suffix) &&
    !suffix.split('/').some((seg) => seg === '.' || seg === '..')
  );
}

export function validateUnitSubmissionInput(
  quizAnswers: Record<string, number | number[]>,
  openResponses: Record<string, string>,
): void {
  if (!isPlainRecord(quizAnswers)) {
    throw new CourseRepositoryError('invalid_input', 'Quiz answers must be an object.');
  }
  for (const [key, value] of Object.entries(quizAnswers)) {
    if (!key.trim() || key.length > 120) {
      throw new CourseRepositoryError('invalid_input', 'Invalid quiz block identifier.');
    }
    if (typeof value === 'number') {
      if (!Number.isInteger(value) || value < 0 || value > 99) {
        throw new CourseRepositoryError('invalid_input', 'Quiz choice index is out of range.');
      }
      continue;
    }
    if (
      Array.isArray(value) &&
      value.length <= 20 &&
      value.every((entry) => typeof entry === 'number' && Number.isInteger(entry) && entry >= 0 && entry <= 99)
    ) {
      continue;
    }
    throw new CourseRepositoryError('invalid_input', 'Quiz answer format is invalid.');
  }

  if (!isPlainRecord(openResponses)) {
    throw new CourseRepositoryError('invalid_input', 'Open responses must be an object.');
  }
  for (const [key, value] of Object.entries(openResponses)) {
    if (!key.trim() || key.length > 120 || typeof value !== 'string' || value.length > 20_000) {
      throw new CourseRepositoryError('invalid_input', 'Check your written lesson responses.');
    }
  }

  const totalBytes =
    utf8Encoder.encode(JSON.stringify(quizAnswers)).length +
    utf8Encoder.encode(JSON.stringify(openResponses)).length;
  if (totalBytes > MAX_SUBMISSION_BYTES) {
    throw new CourseRepositoryError('invalid_input', 'Submission payload exceeds size limit.');
  }
}

export function parseSubmitFeedbackPayload(
  rawFeedback: unknown,
  passed: boolean,
  fallbackScore: number,
  message?: string,
): SubmitCourseUnitResult {
  const feedback = isPlainRecord(rawFeedback) ? rawFeedback : {};
  const quizzes: Record<string, { correct: boolean }> = {};
  if (isPlainRecord(feedback.quizzes)) {
    for (const [quizId, entry] of Object.entries(feedback.quizzes)) {
      if (isPlainRecord(entry)) {
        quizzes[quizId] = { correct: Boolean(entry.correct) };
      }
    }
  }
  const totalQuizzes =
    typeof feedback.totalQuizzes === 'number' && Number.isFinite(feedback.totalQuizzes)
      ? feedback.totalQuizzes
      : Object.keys(quizzes).length;
  const correctCount =
    typeof feedback.correctCount === 'number' && Number.isFinite(feedback.correctCount)
      ? feedback.correctCount
      : Object.values(quizzes).filter((q) => q.correct).length;
  const score =
    typeof feedback.score === 'number' && Number.isFinite(feedback.score)
      ? feedback.score
      : fallbackScore;

  return {
    passed,
    score,
    quizzes,
    totalQuizzes,
    correctCount,
    ...(message ? { message } : {}),
  };
}

export function requireDistinctUuidList(ids: readonly string[], label: string, maxItems: number): void {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > maxItems) {
    throw new CourseRepositoryError('invalid_input', `${label} list must not be empty.`);
  }
  const seen = new Set<string>();
  for (const id of ids) {
    if (typeof id !== 'string' || !UUID_PATTERN.test(id)) {
      throw new CourseRepositoryError('invalid_input', `All ${label.toLowerCase()} identifiers must be valid UUIDs.`);
    }
    if (seen.has(id)) {
      throw new CourseRepositoryError('invalid_input', `${label} list must not contain duplicates.`);
    }
    seen.add(id);
  }
}

export function parseDashboardStats(raw: unknown): WorkspaceDashboardStats {
  const row = record(raw);
  const series = isPlainRecord(row.activity_series) ? row.activity_series : {};
  const breakdown = isPlainRecord(row.progress_breakdown) ? row.progress_breakdown : {};

  const weekly = Array.isArray(series.weekly)
    ? series.weekly.filter(isPlainRecord).map((point) => ({
        label: String(point.label ?? ''),
        date: String(point.date ?? ''),
        completions: nonNegativeNumber(point.completions),
        enrollments: nonNegativeNumber(point.enrollments),
      }))
    : [];

  const monthly = Array.isArray(series.monthly)
    ? series.monthly.filter(isPlainRecord).map((point) => ({
        label: String(point.label ?? ''),
        month: String(point.month ?? ''),
        completions: nonNegativeNumber(point.completions),
        enrollments: nonNegativeNumber(point.enrollments),
      }))
    : [];

  const topLearners = Array.isArray(row.top_learners)
    ? row.top_learners.filter(isPlainRecord).map((learner) => ({
        anonId: String(learner.anonId ?? ''),
        label: String(learner.label ?? ''),
        xp: nonNegativeNumber(learner.xp),
        completedUnits: nonNegativeNumber(learner.completedUnits),
        avgScore: nonNegativeNumber(learner.avgScore),
      }))
    : [];

  return {
    role: stringField(row, 'role'),
    isStaff: Boolean(row.is_staff),
    seatsUsed: nonNegativeNumber(row.seats_used),
    maxSeats: nonNegativeNumber(row.max_seats),
    totalCourses: nonNegativeNumber(row.total_courses),
    publishedCourses: nonNegativeNumber(row.published_courses),
    totalEnrollments: nonNegativeNumber(row.total_enrollments),
    completedUnitsCount: nonNegativeNumber(row.completed_units_count),
    avgScore: nonNegativeNumber(row.avg_score),
    activitySeries: { weekly, monthly },
    topLearners,
    progressBreakdown: {
      passed: nonNegativeNumber(breakdown.passed),
      inProgress: nonNegativeNumber(breakdown.inProgress),
      enrolled: nonNegativeNumber(breakdown.enrolled),
      notStarted: nonNegativeNumber(breakdown.notStarted),
    },
  };
}
