import { randomUUID } from 'node:crypto';
import {
  Body,
  Controller,
  HttpException,
  Inject,
  Injectable,
  Post,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { createOpenAI } from '@ai-sdk/openai';
import { Output, generateText } from 'ai';
import { z } from 'zod';
import {
  type CourseBlueprint,
  CourseBlueprintSchema,
  type GenerateCourseBlueprintInput,
  GenerateCourseBlueprintInputSchema,
  GenerateModuleLessonInputSchema,
  type LessonBlock,
  LessonBlockSchema,
  type LessonCodeTestCase,
  type LessonContentDraft,
  LessonContentDraftSchema,
  UnitDraftPayloadSchema,
  type UnitKind,
} from '@mentrily/contracts';
import type { RequestPrincipal } from '../../common/api-auth.guard.js';
import {
  ALL_MEMBER_ROLES,
  AUTHOR_WORKSPACE_ROLES,
  assertPrincipalScope,
  verifyWorkspaceAccess,
} from '../../common/tenant-access.js';
import { parseWithBadRequest } from '../../common/zod-body.js';

const BlueprintRequestSchema = GenerateCourseBlueprintInputSchema.extend({
  organizationId: z.string().uuid().optional(),
});

const LessonRequestSchema = GenerateModuleLessonInputSchema.extend({
  organizationId: z.string().uuid().optional(),
});

export const GradeOpenEndedInputSchema = z.object({
  organizationId: z.string().uuid().optional(),
  prompt: z.string().trim().min(3).max(4000),
  rubric: z.string().trim().min(3).max(4000),
  responseText: z.string().trim().min(1).max(20000),
});

export const GradeOpenEndedResultSchema = z.object({
  score: z.number().int().min(0).max(100),
  feedback: z.string().trim().min(1).max(2000),
  passed: z.boolean(),
});

const UNIT_KIND_INPUT_VALUES = [
  'code', 'quiz', 'open_ended', 'notebook', 'cyber_lab', 'ai_lab', 'whiteboard', 'live_session', 'text',
  'CODE', 'QUIZ', 'OPEN_ENDED', 'NOTEBOOK', 'CYBER_LAB', 'AI_LAB', 'WHITEBOARD', 'LIVE_SESSION', 'TEXT', 'VIDEO',
] as const;

export const GenerateUnitBlocksInputSchema = z.object({
  organizationId: z.string().uuid().optional(),
  unitTitle: z.string().trim().min(2).max(200),
  unitKind: z.enum(UNIT_KIND_INPUT_VALUES).default('code'),
  topic: z.string().trim().min(2).max(240),
  language: z.string().trim().min(1).max(40).default('python'),
});

type TargetInteractiveBlockType =
  | 'code' | 'quiz' | 'open_ended' | 'notebook' | 'cyber_lab' | 'ai_lab' | 'whiteboard' | 'live_session';

const TARGET_BLOCK_TYPE_MAP: Record<string, TargetInteractiveBlockType> = {
  code: 'code',
  quiz: 'quiz',
  open_ended: 'open_ended',
  text: 'open_ended',
  notebook: 'notebook',
  cyber_lab: 'cyber_lab',
  ai_lab: 'ai_lab',
  whiteboard: 'whiteboard',
  live_session: 'live_session',
  video: 'live_session',
};

const AiCodeUnitOutputSchema = z.object({
  explanationHtml: z.string().min(10).max(15000),
  language: z.string().trim().min(1).max(40),
  starterCode: z.string().min(1).max(20000),
  expectedStdout: z.string().max(5000),
  testCases: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        stdin: z.string().max(10000),
        expectedStdout: z.string().max(5000),
        hidden: z.boolean(),
      }),
    )
    .min(3)
    .max(6),
});

const AiQuizUnitOutputSchema = z.object({
  explanationHtml: z.string().min(10).max(15000),
  question: z.string().trim().min(5).max(1000),
  choices: z.array(z.string().trim().min(1).max(400)).min(3).max(6),
  correctIndexes: z.array(z.number().int().min(0).max(5)).min(1).max(5),
});

const AiOpenEndedUnitOutputSchema = z.object({
  explanationHtml: z.string().min(10).max(15000),
  prompt: z.string().trim().min(5).max(2000),
  rubric: z.string().trim().min(5).max(2000),
});

const AiNotebookUnitOutputSchema = z.object({
  explanationHtml: z.string().min(10).max(15000),
  objective: z.string().trim().min(5).max(2000),
  starterPython: z.string().min(1).max(20000),
});

const AiGenericUnitOutputSchema = z.object({
  explanationHtml: z.string().min(10).max(15000),
  titleOrObjective: z.string().trim().min(3).max(2000),
});

function resolveTargetInteractiveType(unitKind: string): TargetInteractiveBlockType {
  return TARGET_BLOCK_TYPE_MAP[unitKind.trim().toLowerCase()] ?? 'code';
}

function normalizeCodeTestCases(
  rawCases: ReadonlyArray<{ name: string; stdin: string; expectedStdout: string; hidden: boolean }>,
  fallbackStdout: string,
): LessonCodeTestCase[] {
  const publicCases = rawCases.filter((tc) => !tc.hidden);
  const hiddenCases = rawCases.filter((tc) => tc.hidden);

  if (hiddenCases.length === 0 && publicCases.length >= 3) {
    const popped = publicCases.pop();
    if (popped) {
      hiddenCases.push({ ...popped, hidden: true });
    }
  }

  while (publicCases.length < 2) {
    const idx = publicCases.length + 1;
    publicCases.push({
      name: `Public check ${idx}`,
      stdin: idx === 1 ? 'sample-a' : 'sample-b',
      expectedStdout: fallbackStdout,
      hidden: false,
    });
  }

  if (hiddenCases.length === 0) {
    hiddenCases.push({
      name: 'Hidden edge-case check',
      stdin: 'edge-case',
      expectedStdout: fallbackStdout,
      hidden: true,
    });
  }

  return [...publicCases.slice(0, 2), ...hiddenCases.slice(0, 2)].map((tc) => ({
    id: randomUUID(),
    name: tc.name,
    stdin: tc.stdin,
    expectedStdout: tc.expectedStdout,
    hidden: tc.hidden,
    weight: 1,
  }));
}

function starterCodeForLanguage(language: string, unitTitle: string): { starterCode: string; expectedStdout: string } {
  const lang = language.trim().toLowerCase();
  if (lang === 'javascript' || lang === 'typescript') {
    return {
      starterCode: [
        `// ${unitTitle}`,
        'function solve(input) {',
        '  return input.trim() ? `ok:${input.trim()}` : "ok:empty";',
        '}',
        '',
        'const fs = require("node:fs");',
        'const raw = fs.readFileSync(0, "utf8");',
        'console.log(solve(raw));',
      ].join('\n'),
      expectedStdout: 'ok:sample-a',
    };
  }
  return {
    starterCode: [
      `# ${unitTitle}`,
      'import sys',
      '',
      'def solve(raw: str) -> str:',
      '    cleaned = raw.strip()',
      '    return f"ok:{cleaned}" if cleaned else "ok:empty"',
      '',
      'if __name__ == "__main__":',
      '    print(solve(sys.stdin.read()))',
    ].join('\n'),
    expectedStdout: 'ok:sample-a',
  };
}

const RUBRIC_STOPWORDS = new Set([
  'that', 'this', 'with', 'from', 'should', 'must', 'have', 'your', 'about', 'into',
  'will', 'they', 'them', 'what', 'when', 'where', 'which', 'there', 'their', 'explain',
  'describe', 'include', 'using', 'used', 'such', 'than', 'then', 'only', 'also', 'more',
  'answer', 'response', 'candidate', 'student', 'learner', 'clear', 'clearly',
]);

type BlueprintRequestInput = GenerateCourseBlueprintInput & { organizationId?: string };

@Injectable()
export class AiCourseService {
  private resolveProvider(): {
    apiKey: string;
    baseURL?: string;
    model: string;
    engine: 'groq_ai_sdk' | 'vercel_ai_sdk_v7';
  } | null {
    if (process.env.GROQ_API_KEY) {
      return {
        apiKey: process.env.GROQ_API_KEY,
        baseURL: process.env.GROQ_BASE_URL ?? 'https://api.groq.com/openai/v1',
        model: process.env.GROQ_MODEL ?? 'openai/gpt-oss-20b',
        engine: 'groq_ai_sdk',
      };
    }

    const apiKey = process.env.OMNIROUTE_API_KEY || process.env.OPENAI_API_KEY;
    if (!apiKey) return null;

    return {
      apiKey,
      ...(process.env.OMNIROUTE_BASE_URL ? { baseURL: process.env.OMNIROUTE_BASE_URL } : {}),
      model: process.env.OMNIROUTE_STANDARD_MODEL ?? 'gpt-4.1-mini',
      engine: 'vercel_ai_sdk_v7',
    };
  }

  private defaultUnitsForCategory(category: GenerateCourseBlueprintInput['category'], topic: string): Array<{
    title: string;
    kind: UnitKind;
    runtime: 'none' | 'onlinecompiler' | 'jupyterlite' | 'webcontainer' | 'e2b' | 'modal';
  }> {
    if (category === 'cybersecurity') {
      return [
        { title: `${topic}: Threat Architecture Walkthrough`, kind: 'WHITEBOARD', runtime: 'none' },
        { title: `${topic}: Packet & Shell Triage Lab`, kind: 'CYBER_LAB', runtime: 'e2b' },
        { title: `${topic}: Checkpoint Quiz`, kind: 'QUIZ', runtime: 'none' },
      ];
    }
    if (category === 'ai_ml' || category === 'data_science') {
      return [
        { title: `${topic}: Intuition & Matrix Diagram`, kind: 'WHITEBOARD', runtime: 'none' },
        { title: `${topic}: Interactive Notebook Exploration`, kind: 'NOTEBOOK', runtime: 'jupyterlite' },
        { title: `${topic}: Fine-Tuning GPU Lab`, kind: 'AI_LAB', runtime: 'modal' },
      ];
    }
    return [
      { title: `${topic}: Core Mental Model`, kind: 'WHITEBOARD', runtime: 'none' },
      { title: `${topic}: Hands-on Code Challenge`, kind: 'CODE', runtime: 'onlinecompiler' },
      { title: `${topic}: Concept Check`, kind: 'QUIZ', runtime: 'none' },
    ];
  }

  /** Synthesizes a structured module outline via Vercel AI SDK v7 Output.object (falls back cleanly when API key is unset). */
  async generateBlueprint(rawInput: BlueprintRequestInput | unknown): Promise<{
    engine: 'groq_ai_sdk' | 'vercel_ai_sdk_v7' | 'local_template_planner';
    blueprint: CourseBlueprint;
  }> {
    const input = parseWithBadRequest(BlueprintRequestSchema, rawInput);
    const providerConfig = this.resolveProvider();

    if (providerConfig) {
      const provider = createOpenAI({
        apiKey: providerConfig.apiKey,
        ...(providerConfig.baseURL ? { baseURL: providerConfig.baseURL } : {}),
      });

      try {
        const result = await generateText({
          model: provider(providerConfig.model),
          output: Output.object({ schema: CourseBlueprintSchema }),
          abortSignal: AbortSignal.timeout(25_000),
          prompt: [
            `Design a structured, engaging ${input.moduleCount}-module course on "${input.topic}"`,
            `for audience "${input.targetAudience}" in category "${input.category}"`,
            `using pedagogical style "${input.pedagogicalStyle}".`,
            `Include WHITEBOARD, CODE, CYBER_LAB, AI_LAB, NOTEBOOK, or QUIZ units where fitting.`,
          ].join(' '),
        });

        if (!result.output) {
          throw new ServiceUnavailableException('AI provider returned an empty course blueprint.');
        }

        return {
          engine: providerConfig.engine,
          blueprint: result.output,
        };
      } catch (error) {
        if (error instanceof HttpException) throw error;
        throw new ServiceUnavailableException(
          error instanceof Error ? `AI outline generation failed: ${error.message}` : 'AI outline generation failed.',
        );
      }
    }

    const templateUnits = this.defaultUnitsForCategory(input.category, input.topic);
    const modules = Array.from({ length: input.moduleCount }, (_, idx) => ({
      title: `Module ${idx + 1}: ${input.topic} — Part ${idx + 1}`,
      summary: `Progressive hands-on milestone ${idx + 1} tailored for ${input.targetAudience}.`,
      units: templateUnits.map((u, unitIdx) => ({
        title: `${u.title} (${idx + 1}.${unitIdx + 1})`,
        kind: u.kind,
        objective: `Apply ${input.topic} concepts cleanly inside interactive ${u.kind.toLowerCase()} workflows.`,
        estimatedMinutes: 12 + unitIdx * 5,
        recommendedRuntime: u.runtime,
      })),
    }));

    return {
      engine: 'local_template_planner',
      blueprint: CourseBlueprintSchema.parse({
        title: input.topic,
        category: input.category,
        targetAudience: input.targetAudience,
        pedagogicalStyle: input.pedagogicalStyle,
        modules,
      }),
    };
  }

  /** Synthesizes structured TipTap HTML lesson + checkpoint quiz + starter code for an unlocked module. */
  async generateModuleLesson(rawInput: unknown): Promise<{
    engine: 'groq_ai_sdk' | 'vercel_ai_sdk_v7' | 'local_template_planner';
    lesson: LessonContentDraft;
  }> {
    const input = parseWithBadRequest(LessonRequestSchema, rawInput);
    const providerConfig = this.resolveProvider();

    if (providerConfig) {
      const provider = createOpenAI({
        apiKey: providerConfig.apiKey,
        ...(providerConfig.baseURL ? { baseURL: providerConfig.baseURL } : {}),
      });

      try {
        const result = await generateText({
          model: provider(providerConfig.model),
          output: Output.object({ schema: LessonContentDraftSchema }),
          abortSignal: AbortSignal.timeout(25_000),
          prompt: `Write a crisp hands-on lesson HTML (<h3>, <p>, <ul>), 1 multiple-choice checkpoint quiz, and a starter coding snippet in ${input.category} for module "${input.moduleTitle}" on "${input.topic}". Summary: ${input.moduleSummary}.`,
        });

        if (!result.output) {
          throw new ServiceUnavailableException('AI provider returned an empty lesson draft.');
        }
        return { engine: providerConfig.engine, lesson: result.output };
      } catch (error) {
        if (error instanceof HttpException) throw error;
        throw new ServiceUnavailableException(
          error instanceof Error ? `AI lesson synthesis failed: ${error.message}` : 'AI lesson synthesis failed.',
        );
      }
    }

    const isCyber = input.category === 'cybersecurity';
    const isAi = input.category === 'ai_ml' || input.category === 'data_science';
    const lesson = LessonContentDraftSchema.parse({
      html: `<h3>${input.moduleTitle}</h3><p>${input.moduleSummary}</p><ul><li><strong>Concept:</strong> ${input.topic} architecture &amp; threat boundaries.</li><li><strong>Practice Lab:</strong> Validate behavior using deterministic assertions below.</li></ul>`,
      quizQuestion: `Which safeguard best isolates untrusted execution in "${input.moduleTitle}"?`,
      quizChoices: [
        isCyber
          ? 'Run workloads inside Firecracker microVMs or gVisor sandboxes with least-privilege egress'
          : isAi
            ? 'Pin deterministic evaluation datasets and monitor GPU sandbox memory limits'
            : 'Enforce strict schema validation at API boundaries with isolated container execution',
        'Disable input validation inside public API endpoints for lower latency',
        'Store multi-tenant session tokens in global shared localStorage across subdomains',
      ],
      correctChoiceIndex: 0,
      starterCode: isCyber
        ? 'print("Packet triage passed: 0 unauthorized egress flows detected")'
        : isAi
          ? 'weights = [0.42, 0.58]\nprint("Normalized score:", round(sum(weights), 2))'
          : 'print("Module checkpoint tests passing")',
      language: 'python',
    });

    return { engine: 'local_template_planner', lesson };
  }

  /** Grades an open-ended response against a prompt & rubric using Groq / AI SDK or deterministic fallback. */
  async gradeOpenEnded(rawInput: unknown): Promise<{
    engine: 'groq_ai_sdk' | 'vercel_ai_sdk_v7' | 'local_rubric_evaluator';
    score: number;
    feedback: string;
    passed: boolean;
  }> {
    const input = parseWithBadRequest(GradeOpenEndedInputSchema, rawInput);
    const providerConfig = this.resolveProvider();

    if (providerConfig) {
      const provider = createOpenAI({
        apiKey: providerConfig.apiKey,
        ...(providerConfig.baseURL ? { baseURL: providerConfig.baseURL } : {}),
      });

      try {
        const result = await generateText({
          model: provider(providerConfig.model),
          output: Output.object({ schema: GradeOpenEndedResultSchema }),
          abortSignal: AbortSignal.timeout(25_000),
          prompt: [
            'Grade this open-ended learner response strictly against the prompt and rubric.',
            'Return integer score (0-100), concise constructive feedback, and passed (true if score >= 60).',
            `Prompt: ${input.prompt}`,
            `Rubric: ${input.rubric}`,
            `Learner Response: ${input.responseText}`,
          ].join('\n\n'),
        });

        if (!result.output) {
          throw new ServiceUnavailableException('AI provider returned an empty grading result.');
        }

        return {
          engine: providerConfig.engine,
          ...result.output,
        };
      } catch (error) {
        if (error instanceof HttpException) throw error;
        throw new ServiceUnavailableException(
          error instanceof Error ? `AI open-ended grading failed: ${error.message}` : 'AI open-ended grading failed.',
        );
      }
    }

    const rubricTokens = Array.from(
      new Set(
        (input.rubric.toLowerCase().match(/[a-z0-9_-]{4,}/g) ?? []).filter(
          (token) => !RUBRIC_STOPWORDS.has(token),
        ),
      ),
    );
    const normalizedResponse = input.responseText.toLowerCase();
    const responseWords = input.responseText.trim().split(/\s+/).filter(Boolean);
    const matchedKeywords = rubricTokens.filter((token) => normalizedResponse.includes(token));
    const missingKeywords = rubricTokens.filter((token) => !normalizedResponse.includes(token));

    const lengthScore = Math.min(35, Math.round((responseWords.length / 35) * 35));
    const keywordScore =
      rubricTokens.length > 0
        ? Math.round((matchedKeywords.length / rubricTokens.length) * 65)
        : Math.min(65, Math.round((responseWords.length / 40) * 65));
    const score = Math.max(0, Math.min(100, lengthScore + keywordScore));
    const passed = score >= 60;

    const feedbackParts: string[] = [];
    if (matchedKeywords.length > 0) {
      feedbackParts.push(`Covered key rubric concepts: ${matchedKeywords.slice(0, 5).join(', ')}.`);
    } else {
      feedbackParts.push('Response missed the primary technical terms expected by the rubric.');
    }
    if (missingKeywords.length > 0) {
      feedbackParts.push(`Consider addressing: ${missingKeywords.slice(0, 4).join(', ')}.`);
    }
    if (responseWords.length < 15) {
      feedbackParts.push('Add more concrete explanation and edge-case reasoning for full credit.');
    }

    const parsed = GradeOpenEndedResultSchema.parse({
      score,
      feedback: feedbackParts.join(' '),
      passed,
    });

    return {
      engine: 'local_rubric_evaluator',
      ...parsed,
    };
  }

  private async requestStructuredUnitOutput<T>(
    providerConfig: NonNullable<ReturnType<AiCourseService['resolveProvider']>>,
    schema: z.ZodType<T>,
    prompt: string,
  ): Promise<T> {
    const provider = createOpenAI({
      apiKey: providerConfig.apiKey,
      ...(providerConfig.baseURL ? { baseURL: providerConfig.baseURL } : {}),
    });
    const result = await generateText({
      model: provider(providerConfig.model),
      output: Output.object({ schema }),
      abortSignal: AbortSignal.timeout(25_000),
      prompt,
    });
    if (!result.output) {
      throw new ServiceUnavailableException('AI provider returned empty unit blocks.');
    }
    return result.output;
  }

  private async generateUnitBlocksWithProvider(
    providerConfig: NonNullable<ReturnType<AiCourseService['resolveProvider']>>,
    input: z.infer<typeof GenerateUnitBlocksInputSchema>,
    targetType: TargetInteractiveBlockType,
  ): Promise<LessonBlock[]> {
    const wrapBlocks = (explanationHtml: string, interactiveCandidate: Record<string, unknown>): LessonBlock[] =>
      UnitDraftPayloadSchema.parse({
        blocks: [
          LessonBlockSchema.parse({ id: randomUUID(), type: 'text', html: explanationHtml }),
          LessonBlockSchema.parse({ id: randomUUID(), ...interactiveCandidate }),
        ],
      }).blocks;

    if (targetType === 'code') {
      const out = await this.requestStructuredUnitOutput(
        providerConfig,
        AiCodeUnitOutputSchema,
        `Generate a coding unit titled "${input.unitTitle}" on "${input.topic}" in ${input.language}. Return instructional HTML, starterCode, expectedStdout, and 3 testCases (2 public hidden=false, 1 hidden=true).`,
      );
      return wrapBlocks(out.explanationHtml, {
        type: 'code',
        language: out.language || input.language,
        starterCode: out.starterCode,
        expectedStdout: out.expectedStdout,
        testCases: normalizeCodeTestCases(out.testCases, out.expectedStdout || 'ok'),
      });
    }

    if (targetType === 'quiz') {
      const out = await this.requestStructuredUnitOutput(
        providerConfig,
        AiQuizUnitOutputSchema,
        `Generate a multi-select quiz unit titled "${input.unitTitle}" on "${input.topic}". Return instructional HTML, question, 4 choices, and 2+ correctIndexes.`,
      );
      const validIndexes = Array.from(new Set(out.correctIndexes.filter((idx) => idx >= 0 && idx < out.choices.length)));
      return wrapBlocks(out.explanationHtml, {
        type: 'quiz',
        question: out.question,
        choices: out.choices,
        selectionMode: 'multiple',
        correctIndexes: validIndexes.length > 0 ? validIndexes : [0, 1],
      });
    }

    if (targetType === 'open_ended') {
      const out = await this.requestStructuredUnitOutput(
        providerConfig,
        AiOpenEndedUnitOutputSchema,
        `Generate an open-ended unit titled "${input.unitTitle}" on "${input.topic}". Return instructional HTML, analytical prompt, and grading rubric.`,
      );
      return wrapBlocks(out.explanationHtml, { type: 'open_ended', prompt: out.prompt, rubric: out.rubric });
    }

    if (targetType === 'notebook') {
      const out = await this.requestStructuredUnitOutput(
        providerConfig,
        AiNotebookUnitOutputSchema,
        `Generate a Python notebook unit titled "${input.unitTitle}" on "${input.topic}". Return instructional HTML, objective, and runnable starterPython.`,
      );
      return wrapBlocks(out.explanationHtml, { type: 'notebook', objective: out.objective, starterPython: out.starterPython });
    }

    const out = await this.requestStructuredUnitOutput(
      providerConfig,
      AiGenericUnitOutputSchema,
      `Generate a ${targetType} unit titled "${input.unitTitle}" on "${input.topic}". Return instructional HTML and an activity title/objective.`,
    );
    return this.buildFallbackUnitBlocks(input, targetType, out.explanationHtml, out.titleOrObjective);
  }

  private buildFallbackInteractiveBlock(
    input: z.infer<typeof GenerateUnitBlocksInputSchema>,
    targetType: TargetInteractiveBlockType,
    overrideObjective?: string,
  ): LessonBlock {
    const id = randomUUID();
    if (targetType === 'code') {
      const template = starterCodeForLanguage(input.language, input.unitTitle);
      return LessonBlockSchema.parse({
        id,
        type: 'code',
        language: input.language,
        starterCode: template.starterCode,
        expectedStdout: template.expectedStdout,
        testCases: [
          { id: randomUUID(), name: 'Handles standard input', stdin: 'sample-a', expectedStdout: 'ok:sample-a', hidden: false, weight: 1 },
          { id: randomUUID(), name: 'Trims surrounding whitespace', stdin: '  sample-b  ', expectedStdout: 'ok:sample-b', hidden: false, weight: 1 },
          { id: randomUUID(), name: 'Handles empty stdin cleanly', stdin: '', expectedStdout: 'ok:empty', hidden: true, weight: 2 },
        ],
      });
    }
    if (targetType === 'quiz') {
      return LessonBlockSchema.parse({
        id,
        type: 'quiz',
        question: `Which engineering practices apply to "${input.unitTitle}" in ${input.topic}? (Select all that apply)`,
        choices: [
          `Validate inputs and boundary conditions before processing ${input.topic} state`,
          'Skip deterministic verification to reduce authoring effort',
          `Isolate side effects and verify outputs for ${input.unitTitle}`,
          'Store sensitive workspace credentials inside client-side HTML',
        ],
        selectionMode: 'multiple',
        correctIndexes: [0, 2],
      });
    }
    if (targetType === 'open_ended') {
      return LessonBlockSchema.parse({
        id,
        type: 'open_ended',
        prompt: overrideObjective ?? `Explain how you would architect, test, and verify "${input.unitTitle}" for ${input.topic}, including failure modes and edge cases.`,
        rubric: `Evaluates clear explanation of ${input.topic} boundaries, schema validation, deterministic testing, failure recovery, and concrete edge-case tradeoffs.`,
      });
    }
    if (targetType === 'notebook') {
      return LessonBlockSchema.parse({
        id,
        type: 'notebook',
        objective: overrideObjective ?? `Explore ${input.unitTitle} metrics and verify ${input.topic} invariants in Python.`,
        starterPython: `# ${input.unitTitle} (${input.topic})\nobservations = [0.82, 0.91, 0.88, 0.95]\nmean_score = sum(observations) / len(observations)\nprint(f"Samples: {len(observations)} | Mean: {mean_score:.3f}")`,
      });
    }
    const genericByType: Record<'cyber_lab' | 'ai_lab' | 'whiteboard' | 'live_session', Record<string, unknown>> = {
      cyber_lab: { type: 'cyber_lab', presetId: 'cyber-network-triage', objective: overrideObjective ?? `Investigate ${input.unitTitle} telemetry in an isolated sandbox.` },
      ai_lab: { type: 'ai_lab', presetId: 'ai-gpu-finetune', objective: overrideObjective ?? `Evaluate ${input.unitTitle} model behavior on GPU sandbox.` },
      whiteboard: { type: 'whiteboard', title: overrideObjective ?? `${input.unitTitle} Architecture`, scene: {} },
      live_session: { type: 'live_session', roomId: 'cohort-live-room', title: overrideObjective ?? `${input.unitTitle} Live Walkthrough`, mode: 'cohort_breakout', replayUrl: '' },
    };
    return LessonBlockSchema.parse({ id, ...genericByType[targetType] });
  }

  private buildFallbackUnitBlocks(
    input: z.infer<typeof GenerateUnitBlocksInputSchema>,
    targetType: TargetInteractiveBlockType,
    overrideHtml?: string,
    overrideObjective?: string,
  ): LessonBlock[] {
    const html =
      overrideHtml ??
      `<h3>${input.unitTitle}</h3><p>In this unit on <strong>${input.topic}</strong>, apply core principles directly in the interactive workspace below.</p><ul><li><strong>Concept:</strong> Understand how ${input.unitTitle} handles boundary conditions and verification.</li><li><strong>Deliverable:</strong> Complete the interactive check and inspect edge-case behavior.</li></ul>`;
    const textBlock = LessonBlockSchema.parse({ id: randomUUID(), type: 'text', html });
    const interactiveBlock = this.buildFallbackInteractiveBlock(input, targetType, overrideObjective);
    return UnitDraftPayloadSchema.parse({ blocks: [textBlock, interactiveBlock] }).blocks;
  }

  /** Synthesizes composable LessonBlock[] (1 text explanation + 1 interactive block) for a studio unit. */
  async generateUnitBlocks(rawInput: unknown): Promise<{
    engine: 'groq_ai_sdk' | 'vercel_ai_sdk_v7' | 'local_template_planner';
    blocks: LessonBlock[];
  }> {
    const input = parseWithBadRequest(GenerateUnitBlocksInputSchema, rawInput);
    const targetType = resolveTargetInteractiveType(input.unitKind);
    const providerConfig = this.resolveProvider();

    if (providerConfig) {
      try {
        const blocks = await this.generateUnitBlocksWithProvider(providerConfig, input, targetType);
        return {
          engine: providerConfig.engine,
          blocks,
        };
      } catch (error) {
        if (error instanceof HttpException) throw error;
        throw new ServiceUnavailableException(
          error instanceof Error ? `AI unit block generation failed: ${error.message}` : 'AI unit block generation failed.',
        );
      }
    }

    return {
      engine: 'local_template_planner',
      blocks: this.buildFallbackUnitBlocks(input, targetType),
    };
  }
}

@ApiTags('AI Authoring')
@Controller('v1/ai')
export class AiCourseController {
  constructor(@Inject(AiCourseService) private readonly service: AiCourseService) {}

  @Post('course-blueprint')
  @ApiOperation({ summary: 'Generate 3-click structured curriculum outline (paused-stream human gate ready)' })
  async createBlueprint(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(BlueprintRequestSchema, body);
    if (parsed.organizationId) {
      await verifyWorkspaceAccess(req?.principal, parsed.organizationId, AUTHOR_WORKSPACE_ROLES, 'courses:write');
    } else {
      assertPrincipalScope(req?.principal, 'courses:write');
    }
    return this.service.generateBlueprint(parsed);
  }

  @Post('course-lesson')
  @ApiOperation({ summary: 'Synthesize TipTap HTML lesson, quiz & starter code for a curated module' })
  async createModuleLesson(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(LessonRequestSchema, body);
    if (parsed.organizationId) {
      await verifyWorkspaceAccess(req?.principal, parsed.organizationId, AUTHOR_WORKSPACE_ROLES, 'courses:write');
    } else {
      assertPrincipalScope(req?.principal, 'courses:write');
    }
    return this.service.generateModuleLesson(parsed);
  }

  @Post('course-unit-blocks')
  @ApiOperation({ summary: 'Generate valid composable LessonBlock[] for a unit (text + interactive block)' })
  async createUnitBlocks(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(GenerateUnitBlocksInputSchema, body);
    if (parsed.organizationId) {
      await verifyWorkspaceAccess(req?.principal, parsed.organizationId, AUTHOR_WORKSPACE_ROLES, 'courses:write');
    } else {
      assertPrincipalScope(req?.principal, 'courses:write');
    }
    return this.service.generateUnitBlocks(parsed);
  }

  @Post('grade-open-ended')
  @ApiOperation({ summary: 'Grade an open-ended learner response against a prompt & rubric' })
  async gradeOpenEnded(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(GradeOpenEndedInputSchema, body);
    if (parsed.organizationId) {
      await verifyWorkspaceAccess(req?.principal, parsed.organizationId, ALL_MEMBER_ROLES, 'courses:write');
    } else {
      assertPrincipalScope(req?.principal, 'courses:write');
    }
    return this.service.gradeOpenEnded(parsed);
  }
}
