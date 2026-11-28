import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EXAM_QUESTIONS,
  clampFloatingPanelPosition,
  computeExamStats,
  formatCountdown,
  generateConfirmationCode,
  getTimerUrgencyTier,
  isQuestionAnswered,
  normalizeAssessmentQuestions,
  parseAnswersMap,
  parseReviewFlags,
} from './exam-helpers';
import type { ExamAnswerMap } from './types';

describe('exam-helpers', () => {
  it('keeps a draggable exam camera fully inside the viewport', () => {
    const viewport = { width: 390, height: 844 };
    const panel = { width: 160, height: 112 };

    expect(clampFloatingPanelPosition({ x: -50, y: -20 }, viewport, panel)).toEqual({ x: 12, y: 12 });
    expect(clampFloatingPanelPosition({ x: 900, y: 900 }, viewport, panel)).toEqual({ x: 218, y: 720 });
    expect(clampFloatingPanelPosition({ x: 80, y: 240 }, viewport, panel)).toEqual({ x: 80, y: 240 });
  });

  it('falls back to default modular questions when questions array is empty', () => {
    expect(normalizeAssessmentQuestions([])).toEqual(DEFAULT_EXAM_QUESTIONS);
    expect(normalizeAssessmentQuestions(null)).toEqual(DEFAULT_EXAM_QUESTIONS);
    expect(DEFAULT_EXAM_QUESTIONS.map((q) => q.type)).toEqual([
      'coding',
      'mcq',
      'multi_select',
      'open_ended',
    ]);
  });

  it('normalizes persisted JSONB questions while preserving coding test cases', () => {
    const parsed = normalizeAssessmentQuestions([
      {
        id: 'custom-code',
        type: 'coding',
        title: 'Echo Sum',
        prompt: 'Print sum',
        language: 'javascript',
        starterCode: 'console.log(0)',
        testCases: [{ name: 't1', stdin: '1 2', expectedStdout: '3' }],
      },
    ]);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      id: 'custom-code',
      type: 'coding',
      language: 'javascript',
      testCases: [{ name: 't1', stdin: '1 2', expectedStdout: '3', hidden: false, weight: 1 }],
    });
  });

  it('computes answered, review, and unanswered stats accurately across question types', () => {
    const questions = DEFAULT_EXAM_QUESTIONS;
    const answers: ExamAnswerMap = {
      [questions[0]!.id]: {
        type: 'coding',
        language: 'python',
        code: 'print("0 1")',
      },
      [questions[1]!.id]: {
        type: 'mcq',
        selectedIndex: 1,
      },
      [questions[2]!.id]: {
        type: 'multi_select',
        selectedIndexes: [],
      },
      [questions[3]!.id]: {
        type: 'open_ended',
        text: '   ',
      },
    };

    expect(isQuestionAnswered(questions[0]!, answers[questions[0]!.id])).toBe(true);
    expect(isQuestionAnswered(questions[1]!, answers[questions[1]!.id])).toBe(true);
    expect(isQuestionAnswered(questions[2]!, answers[questions[2]!.id])).toBe(false);
    expect(isQuestionAnswered(questions[3]!, answers[questions[3]!.id])).toBe(false);

    // Unmodified starter code without execution verdict counts as unanswered
    expect(
      isQuestionAnswered(questions[0]!, {
        type: 'coding',
        language: 'python',
        code: questions[0]!.starterCode ?? '',
      }),
    ).toBe(false);

    const stats = computeExamStats(questions, answers, [questions[1]!.id, questions[3]!.id]);
    expect(stats).toEqual({
      total: 4,
      answered: 2,
      markedForReview: 2,
      unanswered: 2,
    });
  });

  it('maps countdown seconds to sky, amber, and pulsing rose urgency tiers', () => {
    expect(getTimerUrgencyTier(301)).toBe('sky');
    expect(getTimerUrgencyTier(300)).toBe('amber');
    expect(getTimerUrgencyTier(61)).toBe('amber');
    expect(getTimerUrgencyTier(60)).toBe('rose');
    expect(getTimerUrgencyTier(0)).toBe('rose');

    expect(formatCountdown(3661)).toBe('01:01:01');
    expect(formatCountdown(299)).toBe('04:59');
    expect(formatCountdown(-5)).toBe('00:00');
  });

  it('generates 4-digit confirmation codes and parses persisted answers/flags', () => {
    expect(generateConfirmationCode(() => 0)).toBe('1000');
    expect(generateConfirmationCode(() => 0.9999)).toBe('9999');

    const answers = parseAnswersMap({
      q1: { type: 'mcq', selectedIndex: 2 },
      bad: 'ignored',
    });
    expect(answers).toEqual({ q1: { type: 'mcq', selectedIndex: 2 } });
    expect(parseReviewFlags(['q1', 123, 'q2'])).toEqual(['q1', 'q2']);
  });
});
