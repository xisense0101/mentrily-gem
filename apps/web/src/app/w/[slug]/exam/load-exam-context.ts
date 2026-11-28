import { notFound } from 'next/navigation';
import type { ProctoringTier } from '@mentrily/contracts';
import {
  DEFAULT_EXAM_QUESTIONS,
  normalizeAssessmentQuestions,
  parseAnswersMap,
  parseReviewFlags,
} from '@/components/exam/exam-helpers';
import type { ExamAssessment, ExamMode, ExamSessionSnapshot } from '@/components/exam/types';
import type {
  PersistedAuditRow,
  PersistedProctoringSession,
} from '@/components/proctoring/ProctoringSandboxWorkspace';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import { findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ExamConsoleView = 'exam' | 'audit' | 'sandbox';

function resolveInitialView(rawView: string | string[] | undefined): ExamConsoleView {
  const value = Array.isArray(rawView) ? rawView[0] : rawView;
  if (value === 'audit') return 'audit';
  if (value === 'sandbox' || value === 'console') return 'sandbox';
  return 'exam';
}

export async function loadExamPageContext(
  slug: string,
  resolvedSearch: Record<string, string | string[] | undefined>,
) {
  const directory = await getWorkspaceDirectory();
  const workspace = findAccessibleWorkspace(directory, slug);
  if (!workspace) notFound();

  const rawAssessmentId = Array.isArray(resolvedSearch.assessmentId)
    ? resolvedSearch.assessmentId[0]
    : resolvedSearch.assessmentId;
  const rawMode = Array.isArray(resolvedSearch.mode)
    ? resolvedSearch.mode[0]
    : resolvedSearch.mode;
  const initialView = resolveInitialView(resolvedSearch.view);

  const defaultMode: ExamMode =
    rawMode === 'hr_live_interview' ? 'hr_live_interview' : 'ai_proctored';

  let assessment: ExamAssessment = {
    id: 'default-modular-exam',
    organizationId: workspace.organizationId ?? '10000000-0000-4000-8000-000000000001',
    title: `${workspace.name} · Modular Technical Assessment`,
    durationMinutes: 45,
    examMode: defaultMode,
    proctoringTier:
      defaultMode === 'hr_live_interview' ? 'RESERVED_LIVE_MONITORING' : 'AI_PROCTORED',
    requireCamera: true,
    requireScreenShare: false,
    livekitRoomId: 'acme-voice-stage-01',
    candidateEmail: null,
    maxWarnings: 5,
    questions: DEFAULT_EXAM_QUESTIONS,
  };

  let userId: string | undefined;
  let initialExamSession: ExamSessionSnapshot | null = null;
  let initialSandboxSession: PersistedProctoringSession | null = null;
  let initialAuditEvents: PersistedAuditRow[] = [];

  if (directory.mode === 'live' && workspace.organizationId && getSupabaseConfig()) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data: userData } = await supabase.auth.getUser();
      userId = userData.user?.id;

      if (rawAssessmentId && UUID_PATTERN.test(rawAssessmentId)) {
        const { data: assessmentRow } = await supabase
          .from('assessments')
          .select(
            'id, organization_id, title, proctoring_tier, max_warnings, duration_minutes, exam_mode, require_camera, require_screen_share, livekit_room_id, candidate_email, questions',
          )
          .eq('organization_id', workspace.organizationId)
          .eq('id', rawAssessmentId)
          .maybeSingle();

        if (assessmentRow) {
          const r = assessmentRow as Record<string, unknown>;
          const mode: ExamMode =
            r.exam_mode === 'hr_live_interview' ? 'hr_live_interview' : 'ai_proctored';
          const tier =
            r.proctoring_tier === 'BASIC_EVENT_MONITORING' ||
            r.proctoring_tier === 'RESERVED_LIVE_MONITORING' ||
            r.proctoring_tier === 'AI_PROCTORED'
              ? (r.proctoring_tier as ProctoringTier)
              : 'AI_PROCTORED';

          assessment = {
            id: String(r.id),
            organizationId: String(r.organization_id),
            title: String(r.title ?? assessment.title),
            durationMinutes:
              typeof r.duration_minutes === 'number' && r.duration_minutes > 0
                ? r.duration_minutes
                : 45,
            examMode: mode,
            proctoringTier: tier,
            requireCamera: typeof r.require_camera === 'boolean' ? r.require_camera : true,
            requireScreenShare:
              typeof r.require_screen_share === 'boolean' ? r.require_screen_share : false,
            livekitRoomId: typeof r.livekit_room_id === 'string' ? r.livekit_room_id : null,
            candidateEmail: typeof r.candidate_email === 'string' ? r.candidate_email : null,
            maxWarnings: typeof r.max_warnings === 'number' ? r.max_warnings : 5,
            questions: normalizeAssessmentQuestions(r.questions),
          };
        }
      }

      if (userId) {
        if (UUID_PATTERN.test(assessment.id)) {
          const { data: examSessRows } = await supabase
            .from('proctoring_sessions')
            .select('id, assessment_id, status, warning_count, deadline_at, answers, review_flags')
            .eq('organization_id', workspace.organizationId)
            .eq('assessment_id', assessment.id)
            .eq('user_id', userId)
            .order('started_at', { ascending: false })
            .limit(1);

          if (Array.isArray(examSessRows) && examSessRows[0]) {
            const s = examSessRows[0] as Record<string, unknown>;
            const st = String(s.status ?? 'active');
            initialExamSession = {
              sessionId: String(s.id),
              assessmentId: String(s.assessment_id),
              status: st === 'submitted' || st === 'terminated' ? st : 'active',
              warningCount: Number(s.warning_count ?? 0),
              maxWarnings: assessment.maxWarnings,
              deadlineAt: typeof s.deadline_at === 'string' ? s.deadline_at : null,
              answers: parseAnswersMap(s.answers),
              reviewFlags: parseReviewFlags(s.review_flags),
            };
          }
        }

        const { data: sessRows } = await supabase
          .from('proctoring_sessions')
          .select('id, assessment_id, status, warning_count, started_at, assessments(max_warnings)')
          .eq('organization_id', workspace.organizationId)
          .eq('user_id', userId)
          .order('started_at', { ascending: false })
          .limit(1);

        if (Array.isArray(sessRows) && sessRows[0]) {
          const s = sessRows[0] as Record<string, unknown>;
          const assessmentMeta =
            s.assessments && !Array.isArray(s.assessments) && typeof s.assessments === 'object'
              ? (s.assessments as Record<string, unknown>)
              : null;
          initialSandboxSession = {
            id: String(s.id),
            assessmentId: String(s.assessment_id),
            status: String(s.status),
            warningCount: Number(s.warning_count ?? 0),
            maxWarnings:
              typeof assessmentMeta?.max_warnings === 'number' ? assessmentMeta.max_warnings : 5,
          };
          const { data: eventRows } = await supabase
            .from('proctoring_events')
            .select('id, signal_source, event_type, severity, created_at')
            .eq('session_id', initialSandboxSession.id)
            .order('created_at', { ascending: false })
            .limit(12);
          if (Array.isArray(eventRows)) {
            initialAuditEvents = eventRows.map((row) => {
              const r = row as Record<string, unknown>;
              return {
                id: String(r.id),
                signalSource: String(r.signal_source),
                eventType: String(r.event_type),
                severity: String(r.severity),
                createdAt: String(r.created_at),
              };
            });
          }
        }
      }
    } catch {
      // Non-fatal fallback to interactive exam console without blocking render
    }
  }

  return {
    directory,
    workspace,
    userId,
    initialView,
    assessment,
    initialExamSession,
    initialSandboxSession,
    initialAuditEvents,
  };
}
