import type { CodeExecutionProviderName, ProctoringTier } from '@mentrily/contracts';

export type ExamMode = 'ai_proctored' | 'hr_live_interview';
export type ExamQuestionType = 'coding' | 'mcq' | 'multi_select' | 'open_ended';

export interface ExamTestCase {
  name: string;
  stdin: string;
  expectedStdout: string;
  hidden?: boolean;
  weight?: number;
}

export interface ExamQuestion {
  id: string;
  type: ExamQuestionType;
  title: string;
  prompt: string;
  points?: number;
  language?: string;
  starterCode?: string;
  testCases?: ExamTestCase[];
  sampleInput?: string;
  options?: string[];
  correctIndex?: number;
  correctIndexes?: number[];
  rubric?: string;
  minWords?: number;
}

export interface ExamAssessment {
  id: string;
  organizationId: string;
  title: string;
  durationMinutes: number;
  examMode: ExamMode;
  proctoringTier: ProctoringTier;
  requireCamera: boolean;
  requireScreenShare: boolean;
  livekitRoomId?: string | null;
  candidateEmail?: string | null;
  maxWarnings: number;
  questions: ExamQuestion[];
}

export interface CodingAnswerValue {
  type: 'coding';
  language: string;
  code: string;
  lastVerdict?: string;
  passedCount?: number;
  totalCount?: number;
}

export interface McqAnswerValue {
  type: 'mcq';
  selectedIndex: number | null;
}

export interface MultiSelectAnswerValue {
  type: 'multi_select';
  selectedIndexes: number[];
}

export interface OpenEndedAnswerValue {
  type: 'open_ended';
  text: string;
  aiScore?: number;
  aiFeedback?: string;
  aiPassed?: boolean;
  aiEngine?: string;
}

export type ExamAnswerValue =
  | CodingAnswerValue
  | McqAnswerValue
  | MultiSelectAnswerValue
  | OpenEndedAnswerValue;

export type ExamAnswerMap = Record<string, ExamAnswerValue>;

export interface ExamSessionSnapshot {
  sessionId: string;
  assessmentId: string;
  status: 'active' | 'submitted' | 'terminated';
  warningCount: number;
  maxWarnings: number;
  deadlineAt: string | null;
  answers: ExamAnswerMap;
  reviewFlags: string[];
  codeProvider?: CodeExecutionProviderName;
}
