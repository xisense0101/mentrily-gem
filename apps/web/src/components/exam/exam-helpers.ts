import type {
  ExamAnswerMap,
  ExamAnswerValue,
  ExamMode,
  ExamQuestion,
  ExamQuestionType,
  ExamTestCase,
} from './types';

export const EXAM_STARTER_SNIPPETS: Record<string, string> = {
  python: [
    'import sys',
    '',
    'def solve():',
    '    data = sys.stdin.read().strip().split()',
    '    if not data:',
    '        print("0 1")',
    '        return',
    '    target = int(data[0])',
    '    nums = [int(x) for x in data[1:]]',
    '    seen = {}',
    '    for i, val in enumerate(nums):',
    '        need = target - val',
    '        if need in seen:',
    '            print(f"{seen[need]} {i}")',
    '            return',
    '        seen[val] = i',
    '    print("-1")',
    '',
    'if __name__ == "__main__":',
    '    solve()',
  ].join('\n'),
  javascript: [
    "const fs = require('fs');",
    "const raw = fs.readFileSync(0, 'utf8').trim();",
    'if (!raw) {',
    "  console.log('0 1');",
    '} else {',
    '  const [target, ...nums] = raw.split(/\\s+/).map(Number);',
    '  const seen = new Map();',
    '  let out = "-1";',
    '  for (let i = 0; i < nums.length; i += 1) {',
    '    const need = target - nums[i];',
    '    if (seen.has(need)) {',
    '      out = `${seen.get(need)} ${i}`;',
    '      break;',
    '    }',
    '    seen.set(nums[i], i);',
    '  }',
    '  console.log(out);',
    '}',
  ].join('\n'),
  typescript: [
    "const raw = (await new Response(Deno.stdin.readable).text()).trim();",
    'if (!raw) {',
    "  console.log('0 1');",
    '} else {',
    '  const [target, ...nums] = raw.split(/\\s+/).map(Number);',
    '  const seen = new Map<number, number>();',
    '  let out = "-1";',
    '  for (let i = 0; i < nums.length; i += 1) {',
    '    const need = target - nums[i];',
    '    if (seen.has(need)) {',
    '      out = `${seen.get(need)} ${i}`;',
    '      break;',
    '    }',
    '    seen.set(nums[i], i);',
    '  }',
    '  console.log(out);',
    '}',
  ].join('\n'),
  go: [
    'package main',
    'import "fmt"',
    'func main() {',
    '    fmt.Println("0 1")',
    '}',
  ].join('\n'),
  sql_postgres: "SELECT '0 1' AS pair_indexes;",
};

export interface FloatingPanelPosition {
  x: number;
  y: number;
}

export function clampFloatingPanelPosition(
  position: FloatingPanelPosition,
  viewport: { width: number; height: number },
  panel: { width: number; height: number },
  margin = 12,
): FloatingPanelPosition {
  const maxX = Math.max(margin, viewport.width - panel.width - margin);
  const maxY = Math.max(margin, viewport.height - panel.height - margin);
  return {
    x: Math.min(maxX, Math.max(margin, position.x)),
    y: Math.min(maxY, Math.max(margin, position.y)),
  };
}

export const DEFAULT_EXAM_QUESTIONS: ExamQuestion[] = [
  {
    id: 'q-coding-two-sum',
    type: 'coding',
    title: 'Two-Sum Index Pair',
    points: 40,
    language: 'python',
    starterCode: EXAM_STARTER_SNIPPETS.python,
    sampleInput: '9 2 7 11 15',
    prompt: [
      'Given an integer `target` followed by space-separated integers `nums` on stdin, print the 0-based space-separated indices `i j` of the two numbers that add up to `target`.',
      '',
      'Assume at most one valid pair exists, and print `-1` if no pair sums to `target`.',
      '',
      '### Example',
      '- Input: `9 2 7 11 15`',
      '- Output: `0 1`',
    ].join('\n'),
    testCases: [
      {
        name: 'Sample pair (2 + 7 = 9)',
        stdin: '9 2 7 11 15',
        expectedStdout: '0 1',
        hidden: false,
        weight: 1,
      },
      {
        name: 'Non-adjacent pair (3 + 3 = 6)',
        stdin: '6 3 2 4 3',
        expectedStdout: '1 2',
        hidden: false,
        weight: 1,
      },
      {
        name: 'Hidden negative values',
        stdin: '0 -4 1 4 9',
        expectedStdout: '0 2',
        hidden: true,
        weight: 2,
      },
    ],
  },
  {
    id: 'q-mcq-idempotency',
    type: 'mcq',
    title: 'Distributed Payment Idempotency',
    points: 15,
    prompt:
      'Which HTTP + database pattern best guarantees that a retried checkout webhook does not double-credit a learner enrollment?',
    options: [
      'Rely on client-side button debouncing alone',
      'Persist a unique idempotency key in a transactional outbox / ledger table with ON CONFLICT DO NOTHING',
      'Use an in-memory JavaScript Set inside a single stateless API container',
      'Return HTTP 500 on every duplicate delivery so the sender stops retrying',
    ],
    correctIndex: 1,
  },
  {
    id: 'q-multi-postgres-rls',
    type: 'multi_select',
    title: 'Multi-Tenant Postgres & Realtime Isolation',
    points: 20,
    prompt:
      'Select ALL practices that prevent cross-tenant data leakage or N^2 fan-out in a multi-tenant assessment platform:',
    options: [
      'Topic-isolated Realtime channels scoped by session ID (e.g. proctor:room:{sessionId})',
      'Row-Level Security policies bound to auth.uid() and organization_memberships',
      'Storing raw service_role credentials in NEXT_PUBLIC_* environment variables',
      'Wrapping security-definer RPCs with explicit membership and role checks',
    ],
    correctIndexes: [0, 1, 3],
  },
  {
    id: 'q-open-proctoring-design',
    type: 'open_ended',
    title: 'Hybrid Proctoring Failover Strategy',
    points: 25,
    prompt:
      'Explain how you would design client-side proctoring signal delivery so an exam continues smoothly if primary Realtime WebSocket channels experience packet loss or quota throttling.',
    rubric:
      'idempotency sequence failover websocket realtime heartbeat queue retry persistence audit',
    minWords: 20,
  },
];

function isQuestionType(val: unknown): val is ExamQuestionType {
  return val === 'coding' || val === 'mcq' || val === 'multi_select' || val === 'open_ended';
}

function normalizeTestCases(raw: unknown): ExamTestCase[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const parsed: ExamTestCase[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.name !== 'string' || typeof r.expectedStdout !== 'string') continue;
    parsed.push({
      name: r.name,
      stdin: typeof r.stdin === 'string' ? r.stdin : '',
      expectedStdout: r.expectedStdout,
      hidden: Boolean(r.hidden),
      weight: typeof r.weight === 'number' && r.weight > 0 ? r.weight : 1,
    });
  }
  return parsed.length > 0 ? parsed : undefined;
}

export function normalizeAssessmentQuestions(raw: unknown): ExamQuestion[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_EXAM_QUESTIONS;
  }

  const normalized: ExamQuestion[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const type: ExamQuestionType = isQuestionType(r.type) ? r.type : 'open_ended';
    const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `q-${i + 1}`;
    const title = typeof r.title === 'string' && r.title.trim() ? r.title.trim() : `Question ${i + 1}`;
    const prompt = typeof r.prompt === 'string' ? r.prompt : '';

    normalized.push({
      id,
      type,
      title,
      prompt,
      points: typeof r.points === 'number' ? r.points : undefined,
      language: typeof r.language === 'string' ? r.language : type === 'coding' ? 'python' : undefined,
      starterCode:
        typeof r.starterCode === 'string'
          ? r.starterCode
          : type === 'coding'
            ? (EXAM_STARTER_SNIPPETS[typeof r.language === 'string' ? r.language : 'python'] ?? EXAM_STARTER_SNIPPETS.python)
            : undefined,
      testCases: normalizeTestCases(r.testCases),
      sampleInput: typeof r.sampleInput === 'string' ? r.sampleInput : undefined,
      options: Array.isArray(r.options) ? r.options.filter((o): o is string => typeof o === 'string') : undefined,
      correctIndex: typeof r.correctIndex === 'number' ? r.correctIndex : undefined,
      correctIndexes: Array.isArray(r.correctIndexes)
        ? r.correctIndexes.filter((n): n is number => typeof n === 'number')
        : undefined,
      rubric: typeof r.rubric === 'string' ? r.rubric : undefined,
      minWords: typeof r.minWords === 'number' ? r.minWords : undefined,
    });
  }

  return normalized.length > 0 ? normalized : DEFAULT_EXAM_QUESTIONS;
}

export function isQuestionAnswered(question: ExamQuestion, answer: ExamAnswerValue | undefined): boolean {
  if (!answer) return false;
  if (question.type === 'coding' && answer.type === 'coding') {
    const trimmed = answer.code.trim();
    const starterTrimmed = (question.starterCode ?? '').trim();
    if (!trimmed) return false;
    return trimmed !== starterTrimmed || typeof answer.passedCount === 'number' || Boolean(answer.lastVerdict);
  }
  if (question.type === 'mcq' && answer.type === 'mcq') {
    return typeof answer.selectedIndex === 'number' && answer.selectedIndex >= 0;
  }
  if (question.type === 'multi_select' && answer.type === 'multi_select') {
    return Array.isArray(answer.selectedIndexes) && answer.selectedIndexes.length > 0;
  }
  if (question.type === 'open_ended' && answer.type === 'open_ended') {
    return answer.text.trim().length > 0;
  }
  return false;
}

export interface ExamProgressStats {
  total: number;
  answered: number;
  markedForReview: number;
  unanswered: number;
}

export function computeExamStats(
  questions: ExamQuestion[],
  answers: ExamAnswerMap,
  reviewFlags: ReadonlySet<string> | readonly string[],
): ExamProgressStats {
  const flagSet = reviewFlags instanceof Set ? reviewFlags : new Set(reviewFlags);
  let answered = 0;
  let markedForReview = 0;

  for (const q of questions) {
    if (isQuestionAnswered(q, answers[q.id])) {
      answered += 1;
    }
    if (flagSet.has(q.id)) {
      markedForReview += 1;
    }
  }

  return {
    total: questions.length,
    answered,
    markedForReview,
    unanswered: Math.max(0, questions.length - answered),
  };
}

export type TimerUrgencyTier = 'sky' | 'amber' | 'rose';

export function getTimerUrgencyTier(secondsRemaining: number): TimerUrgencyTier {
  if (secondsRemaining <= 60) return 'rose';
  if (secondsRemaining <= 300) return 'amber';
  return 'sky';
}

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function generateConfirmationCode(randomFn: () => number = Math.random): string {
  const num = Math.floor(1000 + randomFn() * 9000);
  return String(Math.min(9999, Math.max(1000, num)));
}

export function parseAnswersMap(raw: unknown): ExamAnswerMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: ExamAnswerMap = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
    const v = val as Record<string, unknown>;
    if (v.type === 'coding' && typeof v.code === 'string') {
      result[key] = {
        type: 'coding',
        language: typeof v.language === 'string' ? v.language : 'python',
        code: v.code,
        ...(typeof v.lastVerdict === 'string' ? { lastVerdict: v.lastVerdict } : {}),
        ...(typeof v.passedCount === 'number' ? { passedCount: v.passedCount } : {}),
        ...(typeof v.totalCount === 'number' ? { totalCount: v.totalCount } : {}),
      };
    } else if (v.type === 'mcq') {
      result[key] = {
        type: 'mcq',
        selectedIndex: typeof v.selectedIndex === 'number' ? v.selectedIndex : null,
      };
    } else if (v.type === 'multi_select') {
      result[key] = {
        type: 'multi_select',
        selectedIndexes: Array.isArray(v.selectedIndexes)
          ? v.selectedIndexes.filter((n): n is number => typeof n === 'number')
          : [],
      };
    } else if (v.type === 'open_ended' && typeof v.text === 'string') {
      result[key] = {
        type: 'open_ended',
        text: v.text,
        ...(typeof v.aiScore === 'number' ? { aiScore: v.aiScore } : {}),
        ...(typeof v.aiFeedback === 'string' ? { aiFeedback: v.aiFeedback } : {}),
        ...(typeof v.aiPassed === 'boolean' ? { aiPassed: v.aiPassed } : {}),
        ...(typeof v.aiEngine === 'string' ? { aiEngine: v.aiEngine } : {}),
      };
    }
  }
  return result;
}

export function parseReviewFlags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === 'string');
}

export function getExamModeLabel(mode: ExamMode): string {
  return mode === 'hr_live_interview' ? 'HR Live Interview' : 'AI Proctored';
}
