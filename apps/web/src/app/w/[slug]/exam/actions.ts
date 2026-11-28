'use server';

import {
  ProctoringEventTypeSchema,
  ProctoringSignalSourceSchema,
  ProctoringTierSchema,
} from '@mentrily/contracts';
import type { ExamAnswerMap, ExamMode, ExamQuestion } from '@/components/exam/types';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import { findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';

export interface StartProctoringResult {
  error?: string;
  sessionId?: string;
  assessmentId?: string;
  maxWarnings?: number;
  status?: string;
  warningCount?: number;
  events?: Array<{
    id: string;
    signalSource: string;
    eventType: string;
    severity: string;
    createdAt: string;
  }>;
}

export interface RecordPostgresSignalResult {
  error?: string;
  warningCount?: number;
}

export interface SubmitProctoringResult {
  error?: string;
  sessionId?: string;
  status?: 'submitted' | 'terminated';
  warningCount?: number;
}

export async function startLiveProctoringSessionAction(input: {
  workspaceSlug: string;
  title: string;
  tier: string;
  codeProvider: string;
}): Promise<StartProctoringResult> {
  if (!getSupabaseConfig()) {
    return { error: 'Live proctoring sessions require configured Supabase.' };
  }
  const tierParsed = ProctoringTierSchema.safeParse(input.tier);
  if (!tierParsed.success || !input.title.trim()) {
    return { error: 'Invalid assessment title or proctoring tier.' };
  }

  const directory = await getWorkspaceDirectory();
  const workspace = directory.mode === 'live' ? findAccessibleWorkspace(directory, input.workspaceSlug) : null;
  if (!workspace?.organizationId) {
    return { error: 'Sign in cleanly as a workspace member to start a live session.' };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('start_proctoring_session', {
    p_organization_id: workspace.organizationId,
    p_title: input.title.trim(),
    p_proctoring_tier: tierParsed.data,
    p_code_provider: ['onlinecompiler', 'judge0', 'piston', 'fixture'].includes(input.codeProvider)
      ? input.codeProvider
      : 'onlinecompiler',
  });

  if (error || !Array.isArray(data) || data.length === 0) {
    return { error: 'Could not initialize Postgres proctoring session.' };
  }

  const row = data[0] as Record<string, unknown>;
  const sessionId = typeof row.session_id === 'string' ? row.session_id : undefined;
  let status = 'active';
  let warningCount = 0;
  let events: StartProctoringResult['events'] = [];

  if (sessionId) {
    const [{ data: sessionRow }, { data: eventRows }] = await Promise.all([
      supabase
        .from('proctoring_sessions')
        .select('status, warning_count')
        .eq('id', sessionId)
        .maybeSingle(),
      supabase
        .from('proctoring_events')
        .select('id, signal_source, event_type, severity, created_at')
        .eq('session_id', sessionId)
        .order('created_at', { ascending: false })
        .limit(12),
    ]);

    if (sessionRow) {
      status = String((sessionRow as Record<string, unknown>).status ?? 'active');
      warningCount = Number((sessionRow as Record<string, unknown>).warning_count ?? 0);
    }
    if (Array.isArray(eventRows)) {
      events = eventRows.map((evt) => {
        const e = evt as Record<string, unknown>;
        return {
          id: String(e.id),
          signalSource: String(e.signal_source),
          eventType: String(e.event_type),
          severity: String(e.severity),
          createdAt: String(e.created_at),
        };
      });
    }
  }

  return {
    sessionId,
    assessmentId: typeof row.assessment_id === 'string' ? row.assessment_id : undefined,
    maxWarnings: typeof row.max_warnings === 'number' ? row.max_warnings : 5,
    status,
    warningCount,
    events,
  };
}

export async function recordPostgresProctoringEventAction(input: {
  workspaceSlug: string;
  sessionId: string;
  signalSource: string;
  eventType: string;
  severity: 'info' | 'warning' | 'critical';
  metadata?: Record<string, unknown>;
}): Promise<RecordPostgresSignalResult> {
  if (!getSupabaseConfig()) {
    return { error: 'Supabase not configured.' };
  }
  const srcParsed = ProctoringSignalSourceSchema.safeParse(input.signalSource);
  const evtParsed = ProctoringEventTypeSchema.safeParse(input.eventType);
  if (!srcParsed.success || !evtParsed.success || !/^[0-9a-f-]{36}$/i.test(input.sessionId)) {
    return { error: 'Invalid signal payload.' };
  }

  const directory = await getWorkspaceDirectory();
  const workspace = directory.mode === 'live' ? findAccessibleWorkspace(directory, input.workspaceSlug) : null;
  if (!workspace?.organizationId) {
    return { error: 'Workspace authentication required.' };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('record_proctoring_event', {
    p_session_id: input.sessionId,
    p_signal_source: srcParsed.data,
    p_event_type: evtParsed.data,
    p_severity: input.severity,
    p_metadata: input.metadata ?? {},
  });

  if (error || typeof data !== 'number') {
    return { error: error?.message ?? 'Policy rejected signal.' };
  }
  return { warningCount: data };
}

export async function submitProctoringSessionAction(input: {
  workspaceSlug: string;
  sessionId: string;
  status?: 'submitted' | 'terminated';
}): Promise<SubmitProctoringResult> {
  if (!getSupabaseConfig()) {
    return { error: 'Live proctoring submission requires configured Supabase.' };
  }
  if (!/^[0-9a-f-]{36}$/i.test(input.sessionId)) {
    return { error: 'Invalid proctoring session ID.' };
  }
  const nextStatus: 'submitted' | 'terminated' =
    input.status === 'terminated' ? 'terminated' : 'submitted';

  const directory = await getWorkspaceDirectory();
  const workspace = directory.mode === 'live' ? findAccessibleWorkspace(directory, input.workspaceSlug) : null;
  if (!workspace?.organizationId) {
    return { error: 'Workspace authentication required.' };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('submit_proctoring_session', {
    p_session_id: input.sessionId,
    p_status: nextStatus,
  });

  if (error || !Array.isArray(data) || data.length === 0) {
    return { error: error?.message ?? 'Unable to submit proctoring session.' };
  }

  const row = data[0] as Record<string, unknown>;
  return {
    sessionId: typeof row.session_id === 'string' ? row.session_id : input.sessionId,
    status: row.status === 'terminated' ? 'terminated' : 'submitted',
    warningCount: typeof row.warning_count === 'number' ? row.warning_count : 0,
  };
}

export interface CreateAssessmentExamResult {
  error?: string;
  assessmentId?: string;
  title?: string;
  durationMinutes?: number;
  examMode?: ExamMode;
  proctoringTier?: string;
  requireCamera?: boolean;
  requireScreenShare?: boolean;
  livekitRoomId?: string | null;
  examPath?: string;
}

export async function createAssessmentExamAction(input: {
  workspaceSlug: string;
  title: string;
  durationMinutes: number;
  examMode: ExamMode;
  proctoringTier?: string;
  requireCamera: boolean;
  requireScreenShare: boolean;
  livekitRoomId?: string;
  candidateEmail?: string;
  questions?: ExamQuestion[];
}): Promise<CreateAssessmentExamResult> {
  if (!getSupabaseConfig()) {
    return { error: 'Creating live exam links requires configured Supabase.' };
  }

  const cleanTitle = input.title.trim();
  if (cleanTitle.length < 2 || cleanTitle.length > 160) {
    return { error: 'Exam title must be between 2 and 160 characters.' };
  }
  const durationMinutes = Math.round(Number(input.durationMinutes));
  if (!Number.isFinite(durationMinutes) || durationMinutes < 5 || durationMinutes > 360) {
    return { error: 'Duration must be between 5 and 360 minutes.' };
  }
  const examMode: ExamMode = input.examMode === 'hr_live_interview' ? 'hr_live_interview' : 'ai_proctored';
  const tierParsed = ProctoringTierSchema.safeParse(
    input.proctoringTier ?? (examMode === 'hr_live_interview' ? 'RESERVED_LIVE_MONITORING' : 'AI_PROCTORED'),
  );
  if (!tierParsed.success) {
    return { error: 'Invalid proctoring tier.' };
  }

  const directory = await getWorkspaceDirectory();
  const workspace = directory.mode === 'live' ? findAccessibleWorkspace(directory, input.workspaceSlug) : null;
  if (!workspace?.organizationId) {
    return { error: 'Sign in cleanly as an authorized workspace staff/HR member to create an exam.' };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('create_assessment_exam', {
    p_organization_id: workspace.organizationId,
    p_title: cleanTitle,
    p_duration_minutes: durationMinutes,
    p_exam_mode: examMode,
    p_proctoring_tier: tierParsed.data,
    p_require_camera: Boolean(input.requireCamera),
    p_require_screen_share: Boolean(input.requireScreenShare),
    p_livekit_room_id: input.livekitRoomId?.trim() || null,
    p_candidate_email: input.candidateEmail?.trim() || null,
    p_questions: Array.isArray(input.questions) ? input.questions : [],
  });

  if (error || !Array.isArray(data) || data.length === 0) {
    return { error: error?.message ?? 'Could not create assessment exam.' };
  }

  const row = data[0] as Record<string, unknown>;
  const assessmentId = typeof row.id === 'string' ? row.id : undefined;
  return {
    assessmentId,
    title: typeof row.title === 'string' ? row.title : cleanTitle,
    durationMinutes: typeof row.duration_minutes === 'number' ? row.duration_minutes : durationMinutes,
    examMode: row.exam_mode === 'hr_live_interview' ? 'hr_live_interview' : 'ai_proctored',
    proctoringTier: typeof row.proctoring_tier === 'string' ? row.proctoring_tier : tierParsed.data,
    requireCamera: Boolean(row.require_camera),
    requireScreenShare: Boolean(row.require_screen_share),
    livekitRoomId: typeof row.livekit_room_id === 'string' ? row.livekit_room_id : null,
    examPath: assessmentId ? `/w/${workspace.slug}/exam/run?assessmentId=${assessmentId}` : undefined,
  };
}

export interface StartExamSessionResult {
  error?: string;
  sessionId?: string;
  assessmentId?: string;
  maxWarnings?: number;
  warningCount?: number;
  deadlineAt?: string | null;
  answers?: unknown;
  reviewFlags?: unknown;
}

export async function startExamSessionAction(input: {
  workspaceSlug: string;
  assessmentId: string;
}): Promise<StartExamSessionResult> {
  if (!getSupabaseConfig()) {
    return { error: 'Live exam sessions require configured Supabase.' };
  }
  if (!/^[0-9a-f-]{36}$/i.test(input.assessmentId)) {
    return { error: 'Invalid assessment ID.' };
  }

  const directory = await getWorkspaceDirectory();
  const workspace = directory.mode === 'live' ? findAccessibleWorkspace(directory, input.workspaceSlug) : null;
  if (!workspace?.organizationId) {
    return { error: 'Workspace authentication required to start an exam session.' };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('start_exam_session', {
    p_assessment_id: input.assessmentId,
  });

  if (error || !Array.isArray(data) || data.length === 0) {
    return { error: error?.message ?? 'Could not start exam session.' };
  }

  const row = data[0] as Record<string, unknown>;
  return {
    sessionId: typeof row.session_id === 'string' ? row.session_id : undefined,
    assessmentId: typeof row.assessment_id === 'string' ? row.assessment_id : input.assessmentId,
    maxWarnings: typeof row.max_warnings === 'number' ? row.max_warnings : 5,
    warningCount: typeof row.warning_count === 'number' ? row.warning_count : 0,
    deadlineAt: typeof row.deadline_at === 'string' ? row.deadline_at : null,
    answers: row.answers,
    reviewFlags: row.review_flags,
  };
}

export interface SaveExamAnswersResult {
  error?: string;
  ok?: boolean;
}

export async function saveExamAnswersAction(input: {
  workspaceSlug: string;
  sessionId: string;
  answers: ExamAnswerMap;
  reviewFlags: string[];
}): Promise<SaveExamAnswersResult> {
  if (!getSupabaseConfig()) {
    return { error: 'Supabase not configured.' };
  }
  if (!/^[0-9a-f-]{36}$/i.test(input.sessionId)) {
    return { error: 'Invalid exam session ID.' };
  }

  const directory = await getWorkspaceDirectory();
  const workspace = directory.mode === 'live' ? findAccessibleWorkspace(directory, input.workspaceSlug) : null;
  if (!workspace?.organizationId) {
    return { error: 'Workspace authentication required.' };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('save_exam_answers', {
    p_session_id: input.sessionId,
    p_answers: input.answers,
    p_review_flags: input.reviewFlags,
  });

  if (error) {
    return { error: error.message };
  }
  return { ok: true };
}
