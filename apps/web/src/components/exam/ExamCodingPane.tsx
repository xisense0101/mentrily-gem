'use client';

import type { LessonCodeTestCase } from '@mentrily/contracts';
import { CodeWorkspace } from '@/components/course-player/CodeWorkspace';
import { EXAM_STARTER_SNIPPETS } from './exam-helpers';
import type { CodingAnswerValue, ExamQuestion } from './types';

export interface ExamCodingPaneProps {
  question: ExamQuestion;
  answer: CodingAnswerValue;
  isLocked: boolean;
  onChange: (next: CodingAnswerValue) => void;
}

/**
 * Modular exam coding adapter: delegates directly to the shared course-player `CodeWorkspace`
 * instead of duplicating Monaco, language switching, test-case drawer, or execution logic.
 */
export function ExamCodingPane({
  question,
  answer,
  isLocked,
  onChange,
}: ExamCodingPaneProps) {
  const testCases: LessonCodeTestCase[] = (question.testCases ?? []).map((tc, idx) => ({
    id: `${question.id}-tc-${idx}`,
    name: tc.name,
    stdin: tc.stdin,
    expectedStdout: tc.expectedStdout,
    hidden: Boolean(tc.hidden),
    weight: tc.weight ?? 1,
  }));

  const handleLanguageChange = (nextLanguage: string) => {
    const currentStarter =
      EXAM_STARTER_SNIPPETS[answer.language] ?? question.starterCode ?? '';
    const shouldSwapStarter =
      !answer.code.trim() || answer.code.trim() === currentStarter.trim();
    const nextCode = shouldSwapStarter
      ? (EXAM_STARTER_SNIPPETS[nextLanguage] ?? answer.code)
      : answer.code;
    onChange({
      ...answer,
      language: nextLanguage,
      code: nextCode,
    });
  };

  return (
    <CodeWorkspace
      key={question.id}
      unitId={question.id}
      title={question.title}
      language={answer.language}
      initialCode={answer.code}
      testCases={testCases}
      readOnly={isLocked}
      onLanguageChange={handleLanguageChange}
      onCodeChange={(code) => onChange({ ...answer, code })}
      onExecutionResult={(res) =>
        onChange({
          ...answer,
          lastVerdict: res.verdict,
          ...(typeof res.passedCount === 'number' ? { passedCount: res.passedCount } : {}),
          ...(typeof res.totalCount === 'number' ? { totalCount: res.totalCount } : {}),
        })
      }
    />
  );
}
