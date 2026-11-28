import { DEFAULT_EXAM_QUESTIONS } from '@/components/exam/exam-helpers';
import { ModularExamWorkspace } from '@/components/exam/ModularExamWorkspace';
import type { ExamAssessment, ExamMode } from '@/components/exam/types';

export default async function DemoExamPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolvedSearch = searchParams ? await searchParams : {};
  const rawMode = Array.isArray(resolvedSearch.mode) ? resolvedSearch.mode[0] : resolvedSearch.mode;
  const examMode: ExamMode = rawMode === 'ai_proctored' ? 'ai_proctored' : 'hr_live_interview';

  const assessment: ExamAssessment = {
    id: 'demo-modular-technical-exam',
    organizationId: '10000000-0000-4000-8000-000000000001',
    title: examMode === 'hr_live_interview'
      ? 'Mentrily · Live Technical Interview'
      : 'Mentrily · AI-Proctored Technical Assessment',
    durationMinutes: 45,
    examMode,
    proctoringTier: examMode === 'hr_live_interview' ? 'RESERVED_LIVE_MONITORING' : 'AI_PROCTORED',
    requireCamera: true,
    requireScreenShare: false,
    livekitRoomId: 'mentrily-demo-interview',
    maxWarnings: 5,
    questions: DEFAULT_EXAM_QUESTIONS,
  };

  return (
    <ModularExamWorkspace
      workspaceSlug="demo"
      organizationId={assessment.organizationId}
      userRole="member"
      isLiveWorkspace={false}
      assessment={assessment}
    />
  );
}
