import { Body, Controller, Inject, Injectable, Post, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { createOpenAI } from '@ai-sdk/openai';
import { Output, generateText } from 'ai';
import {
  type CourseBlueprint,
  CourseBlueprintSchema,
  type GenerateCourseBlueprintInput,
  GenerateCourseBlueprintInputSchema,
  GenerateModuleLessonInputSchema,
  type LessonContentDraft,
  LessonContentDraftSchema,
  type UnitKind,
} from '@mentrily/contracts';
import { parseWithBadRequest } from '../../common/zod-body.js';

@Injectable()
export class AiCourseService {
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
  async generateBlueprint(rawInput: GenerateCourseBlueprintInput): Promise<{
    engine: 'vercel_ai_sdk_v7' | 'local_template_planner';
    blueprint: CourseBlueprint;
  }> {
    const input = parseWithBadRequest(GenerateCourseBlueprintInputSchema, rawInput);
    const apiKey = process.env.OMNIROUTE_API_KEY || process.env.OPENAI_API_KEY;

    if (apiKey) {
      const provider = createOpenAI({
        apiKey,
        ...(process.env.OMNIROUTE_BASE_URL ? { baseURL: process.env.OMNIROUTE_BASE_URL } : {}),
      });

      const result = await generateText({
        model: provider(process.env.OMNIROUTE_STANDARD_MODEL ?? 'gpt-4.1-mini'),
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
        engine: 'vercel_ai_sdk_v7',
        blueprint: result.output,
      };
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
    engine: 'vercel_ai_sdk_v7' | 'local_template_planner';
    lesson: LessonContentDraft;
  }> {
    const input = parseWithBadRequest(GenerateModuleLessonInputSchema, rawInput);
    const apiKey = process.env.OMNIROUTE_API_KEY || process.env.OPENAI_API_KEY;

    if (apiKey) {
      const provider = createOpenAI({
        apiKey,
        ...(process.env.OMNIROUTE_BASE_URL ? { baseURL: process.env.OMNIROUTE_BASE_URL } : {}),
      });

      const result = await generateText({
        model: provider(process.env.OMNIROUTE_STANDARD_MODEL ?? 'gpt-4.1-mini'),
        output: Output.object({ schema: LessonContentDraftSchema }),
        abortSignal: AbortSignal.timeout(25_000),
        prompt: `Write a crisp hands-on lesson HTML (<h3>, <p>, <ul>), 1 multiple-choice checkpoint quiz, and a starter coding snippet in ${input.category} for module "${input.moduleTitle}" on "${input.topic}". Summary: ${input.moduleSummary}.`,
      });

      if (!result.output) {
        throw new ServiceUnavailableException('AI provider returned an empty lesson draft.');
      }
      return { engine: 'vercel_ai_sdk_v7', lesson: result.output };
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
}

@ApiTags('AI Authoring')
@Controller('v1/ai')
export class AiCourseController {
  constructor(@Inject(AiCourseService) private readonly service: AiCourseService) {}

  @Post('course-blueprint')
  @ApiOperation({ summary: 'Generate 3-click structured curriculum outline (paused-stream human gate ready)' })
  createBlueprint(@Body() body: GenerateCourseBlueprintInput) {
    return this.service.generateBlueprint(body);
  }

  @Post('course-lesson')
  @ApiOperation({ summary: 'Synthesize TipTap HTML lesson, quiz & starter code for a curated module' })
  createModuleLesson(@Body() body: unknown) {
    return this.service.generateModuleLesson(body);
  }
}
