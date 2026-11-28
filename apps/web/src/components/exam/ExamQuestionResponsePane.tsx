'use client';

import type { LessonBlock } from '@mentrily/contracts';
import { QuizAndResponseSection } from '@/components/course-player/QuizAndResponseSection';
import type {
  ExamQuestion,
  McqAnswerValue,
  MultiSelectAnswerValue,
  OpenEndedAnswerValue,
} from './types';

export interface ExamQuestionResponsePaneProps {
  question: ExamQuestion;
  organizationId?: string;
  answer: McqAnswerValue | MultiSelectAnswerValue | OpenEndedAnswerValue;
  isLocked: boolean;
  onChange: (next: McqAnswerValue | MultiSelectAnswerValue | OpenEndedAnswerValue) => void;
}

function toLessonBlock(question: ExamQuestion): LessonBlock {
  if (question.type === 'mcq' || question.type === 'multi_select') {
    return {
      id: question.id,
      type: 'quiz',
      question: question.prompt || question.title,
      choices: question.options ?? [],
      selectionMode: question.type === 'multi_select' ? 'multiple' : 'single',
      correctIndex: 0,
      correctIndexes: [],
    };
  }
  return {
    id: question.id,
    type: 'open_ended',
    prompt: question.prompt || question.title,
    rubric: question.rubric ?? '',
  };
}

/**
 * Modular exam response adapter: delegates MCQ, multi-select, and open-ended rendering
 * directly to the shared course-player `QuizAndResponseSection`.
 */
export function ExamQuestionResponsePane({
  question,
  organizationId,
  answer,
  isLocked,
  onChange,
}: ExamQuestionResponsePaneProps) {
  const block = toLessonBlock(question);

  const initialQuizAnswers =
    answer.type === 'mcq' && typeof answer.selectedIndex === 'number'
      ? { [question.id]: answer.selectedIndex }
      : answer.type === 'multi_select'
        ? { [question.id]: answer.selectedIndexes }
        : undefined;

  const initialOpenResponses =
    answer.type === 'open_ended' ? { [question.id]: answer.text } : undefined;

  return (
    <div className="h-full overflow-y-auto bg-background p-5 sm:p-7">
      <div className="mx-auto max-w-2xl">
        <QuizAndResponseSection
          key={question.id}
          blocks={[block]}
          organizationId={organizationId}
          initialQuizAnswers={initialQuizAnswers}
          initialOpenResponses={initialOpenResponses}
          hideSubmitControls
          hideQuestionHeader
          readOnly={isLocked}
          onAnswersChange={({ quizAnswers, openResponses }) => {
            if (question.type === 'mcq') {
              const selected = quizAnswers[question.id];
              onChange({
                type: 'mcq',
                selectedIndex: typeof selected === 'number' ? selected : null,
              });
            } else if (question.type === 'multi_select') {
              const selected = quizAnswers[question.id];
              onChange({
                type: 'multi_select',
                selectedIndexes: Array.isArray(selected)
                  ? [...selected].sort((a, b) => a - b)
                  : [],
              });
            } else if (question.type === 'open_ended') {
              onChange({
                type: 'open_ended',
                text: openResponses[question.id] ?? '',
              });
            }
          }}
        />
      </div>
    </div>
  );
}
