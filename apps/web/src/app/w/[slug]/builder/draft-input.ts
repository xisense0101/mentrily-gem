import {
  LessonBlockSchema,
  getResponseBlock,
  type ExecutionProviderTarget,
  type LessonBlock,
  type UnitKind,
} from '@mentrily/contracts';

const CATEGORIES = new Set(['general', 'software', 'cybersecurity', 'ai_ml', 'data_science', 'cloud_devops']);

export type DraftFormInput = {
  title: string;
  description: string;
  category: string;
};

export interface AiBlueprintModuleInput {
  title: string;
  summary: string;
  lessonHtml?: string;
  quizQuestion?: string;
  quizChoices?: string[];
  correctChoiceIndex?: number;
  starterCode?: string;
  language?: string;
}

export interface AiBlueprintUnitInput {
  title: string;
  kind: UnitKind;
  objective: string;
  estimatedMinutes: number;
  recommendedRuntime: ExecutionProviderTarget;
  lessonHtml?: string;
  quizQuestion?: string;
  quizChoices?: string[];
  correctChoiceIndex?: number;
  starterCode?: string;
  language?: string;
}

/** Pure validation for untrusted Server Action form data. */
export function parseDraftForm(formData: FormData): DraftFormInput | null {
  const rawTitle = formData.get('title');
  const rawDescription = formData.get('description');
  const rawCategory = formData.get('category');
  if (typeof rawTitle !== 'string' || typeof rawDescription !== 'string' || typeof rawCategory !== 'string') {
    return null;
  }
  const title = rawTitle.trim();
  const description = rawDescription.trim();
  if (title.length < 1 || title.length > 160 || description.length > 4000 || !CATEGORIES.has(rawCategory)) {
    return null;
  }
  return { title, description, category: rawCategory };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function nextBlockId(index: number): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid ?? `ai-block-${index + 1}`;
}

function pushValidatedBlock(target: LessonBlock[], candidate: unknown): void {
  const parsed = LessonBlockSchema.safeParse(candidate);
  if (parsed.success) {
    target.push(parsed.data);
  }
}

function buildQuizCandidate(
  id: string,
  question: string,
  rawChoices: string[] | undefined,
  rawCorrectIndex: number | undefined,
) {
  const cleanedChoices = (rawChoices ?? [])
    .filter((choice): choice is string => typeof choice === 'string')
    .map((choice) => choice.trim().slice(0, 400))
    .filter((choice) => choice.length > 0)
    .slice(0, 10);

  const choices =
    cleanedChoices.length >= 2
      ? cleanedChoices
      : [...cleanedChoices, 'Option A', 'Option B'].slice(0, 2);

  const rawIndex =
    typeof rawCorrectIndex === 'number' && Number.isInteger(rawCorrectIndex)
      ? rawCorrectIndex
      : 0;
  const correctIndex = Math.max(0, Math.min(choices.length - 1, rawIndex));

  return {
    id,
    type: 'quiz' as const,
    question: question.slice(0, 1000),
    choices,
    selectionMode: 'single' as const,
    correctIndex,
  };
}

/** Converts an AI blueprint module + unit specification into schema-valid LessonBlock[] items. */
export function buildAiUnitBlocks(
  mod: AiBlueprintModuleInput,
  unit: AiBlueprintUnitInput,
): LessonBlock[] {
  const blocks: LessonBlock[] = [];
  const nextId = () => nextBlockId(blocks.length);

  const lessonHtml = (unit.lessonHtml ?? mod.lessonHtml)?.trim();
  const objective = unit.objective?.trim() ?? '';
  const summary = mod.summary?.trim() ?? '';

  if (lessonHtml) {
    pushValidatedBlock(blocks, {
      id: nextId(),
      type: 'text',
      html: lessonHtml.slice(0, 50_000),
    });
  } else if (objective || summary) {
    const body = objective || summary;
    pushValidatedBlock(blocks, {
      id: nextId(),
      type: 'text',
      html: `<p>${escapeHtml(body)}</p>`.slice(0, 50_000),
    });
  }

  const starterCode = (unit.starterCode ?? mod.starterCode)?.trim() ?? '';
  const language = ((unit.language ?? mod.language)?.trim() || 'python').slice(0, 40);
  const quizQuestion = (unit.quizQuestion ?? mod.quizQuestion)?.trim();
  const quizChoices = unit.quizChoices ?? mod.quizChoices;
  const correctChoiceIndex = unit.correctChoiceIndex ?? mod.correctChoiceIndex;

  if (unit.kind === 'CYBER_LAB') {
    pushValidatedBlock(blocks, {
      id: nextId(),
      type: 'cyber_lab',
      presetId: 'cyber-network-triage',
      objective: objective.slice(0, 2000),
    });
  } else if (unit.kind === 'AI_LAB') {
    pushValidatedBlock(blocks, {
      id: nextId(),
      type: 'ai_lab',
      presetId: 'ai-gpu-finetune',
      objective: objective.slice(0, 2000),
    });
  } else if (unit.kind === 'NOTEBOOK') {
    pushValidatedBlock(blocks, {
      id: nextId(),
      type: 'notebook',
      starterPython: starterCode.slice(0, 40_000),
      objective: objective.slice(0, 2000),
    });
  } else if (unit.kind === 'WHITEBOARD') {
    pushValidatedBlock(blocks, {
      id: nextId(),
      type: 'whiteboard',
      title: unit.title.trim().slice(0, 240) || 'Architecture Whiteboard',
      scene: {},
    });
  } else if (unit.kind === 'CODE') {
    pushValidatedBlock(blocks, {
      id: nextId(),
      type: 'code',
      language,
      starterCode: (starterCode || '# Write your solution here\n').slice(0, 40_000),
      expectedStdout: '',
    });
  } else if (unit.kind === 'QUIZ') {
    pushValidatedBlock(
      blocks,
      buildQuizCandidate(
        nextId(),
        quizQuestion || objective || unit.title.trim() || 'Checkpoint Quiz',
        quizChoices,
        correctChoiceIndex,
      ),
    );
  }

  if (starterCode && !getResponseBlock(blocks)) {
    pushValidatedBlock(blocks, {
      id: nextId(),
      type: 'code',
      language,
      starterCode: starterCode.slice(0, 40_000),
      expectedStdout: '',
    });
  }

  if (quizQuestion && !getResponseBlock(blocks)) {
    pushValidatedBlock(
      blocks,
      buildQuizCandidate(nextId(), quizQuestion, quizChoices, correctChoiceIndex),
    );
  }

  if (blocks.length === 0) {
    pushValidatedBlock(blocks, {
      id: nextId(),
      type: 'text',
      html: `<p>${escapeHtml(unit.title.trim() || 'Interactive Lesson')}</p>`.slice(0, 50_000),
    });
  }

  return blocks;
}
