import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Post,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  COMPILER_LANGUAGE_CATALOG,
  CodeExecutionProviderNameSchema,
  normalizeUnitContentToBlocks,
  type CodeExecutionProviderName,
  type CodeExecutionResult,
  type LessonBlock,
  type RunCodeRequest,
  RunCodeRequestSchema,
  type RunTestSuiteRequest,
  RunTestSuiteRequestSchema,
} from '@mentrily/contracts';
import { z } from 'zod';
import { assertPrincipalScope, Public, type RequestPrincipal } from '../../common/api-auth.guard.js';
import { getSupabaseAdminClient } from '../../common/supabase-admin.js';
import { parseWithBadRequest } from '../../common/zod-body.js';
import type { CodeExecutionStrategy } from './code-execution.types.js';
import { OnlineCompilerCodeExecutionProvider } from './providers/onlinecompiler.provider.js';
import { Judge0CodeExecutionProvider } from './providers/judge0.provider.js';
import { PistonCodeExecutionProvider } from './providers/piston.provider.js';
import { FixtureCodeExecutionProvider } from './providers/fixture.provider.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SubmitUnitCodeSchema = z.object({
  unitId: z.string().uuid(),
  language: z.string().trim().min(1).max(40),
  code: z.string().min(1).max(100_000),
  providerOverride: CodeExecutionProviderNameSchema.optional(),
});

type CodeLessonBlock = Extract<LessonBlock, { type: 'code' }>;

function extractCodeBlock(
  kind: string,
  status: unknown,
  content: unknown,
  draftContent: unknown,
): CodeLessonBlock | undefined {
  const candidates = status === 'published' ? [content, draftContent] : [draftContent, content];
  for (const payload of candidates) {
    if (!payload) continue;
    const blocks = normalizeUnitContentToBlocks(kind, payload);
    const codeBlock = blocks.find((b): b is CodeLessonBlock => b.type === 'code');
    if (codeBlock) return codeBlock;
  }
  return undefined;
}

@Injectable()
export class CodeExecutionService {
  private readonly strategies: Record<CodeExecutionProviderName, CodeExecutionStrategy>;

  constructor(
    @Inject(OnlineCompilerCodeExecutionProvider) onlineCompiler: OnlineCompilerCodeExecutionProvider,
    @Inject(Judge0CodeExecutionProvider) judge0: Judge0CodeExecutionProvider,
    @Inject(PistonCodeExecutionProvider) piston: PistonCodeExecutionProvider,
    @Inject(FixtureCodeExecutionProvider) fixture: FixtureCodeExecutionProvider,
  ) {
    this.strategies = {
      onlinecompiler: onlineCompiler,
      judge0,
      piston,
      fixture,
    };
  }

  protected getAdminClient() {
    return getSupabaseAdminClient();
  }

  resolveStrategy(override?: CodeExecutionProviderName): CodeExecutionStrategy {
    const rawConfigured = process.env.CODE_EXECUTION_PROVIDER?.trim();
    const configured = (rawConfigured || 'onlinecompiler') as CodeExecutionProviderName;
    const key = override && Object.hasOwn(this.strategies, override) ? override : configured;
    return this.strategies[key] ?? this.strategies.onlinecompiler;
  }

  executeCode(input: RunCodeRequest) {
    const parsed = parseWithBadRequest(RunCodeRequestSchema, input);
    return this.resolveStrategy(parsed.providerOverride).execute(parsed);
  }

  executeSuite(input: RunTestSuiteRequest) {
    const parsed = parseWithBadRequest(RunTestSuiteRequestSchema, input);
    return this.resolveStrategy(parsed.providerOverride).executeTestSuite(parsed);
  }

  /**
   * Grades a code unit against authoritative server-side visible and hidden test cases,
   * masks sensitive hidden case details in the response, and persists unit_completions for UUID actors.
   */
  async submitUnit(rawInput: unknown, principal?: RequestPrincipal) {
    const input = parseWithBadRequest(SubmitUnitCodeSchema, rawInput);
    const admin = this.getAdminClient();
    if (!admin) {
      throw new ServiceUnavailableException('Supabase admin client is not configured for unit grading.');
    }

    const { data: unitRow, error: unitError } = await admin
      .from('course_units')
      .select('id, course_id, kind, status, content, draft_content')
      .eq('id', input.unitId)
      .maybeSingle();

    if (unitError) {
      throw new ServiceUnavailableException(`Failed to load course unit: ${unitError.message}`);
    }
    if (!unitRow) {
      throw new NotFoundException('Course unit not found.');
    }

    const unitKind = typeof unitRow.kind === 'string' ? unitRow.kind : 'CODE';
    const codeBlock = extractCodeBlock(unitKind, unitRow.status, unitRow.content, unitRow.draft_content);
    if (!codeBlock) {
      throw new BadRequestException('Course unit does not contain a gradable code block.');
    }

    const testCases =
      codeBlock.testCases && codeBlock.testCases.length > 0
        ? codeBlock.testCases.map((tc) => ({
            name: tc.name,
            stdin: tc.stdin ?? '',
            expectedStdout: tc.expectedStdout ?? '',
            hidden: Boolean(tc.hidden),
            weight: tc.weight ?? 1,
          }))
        : codeBlock.expectedStdout?.trim()
          ? [
              {
                name: 'Case 1',
                stdin: '',
                expectedStdout: codeBlock.expectedStdout,
                hidden: false,
                weight: 1,
              },
            ]
          : [];

    const strategy = this.resolveStrategy(input.providerOverride);
    const rawResult: CodeExecutionResult =
      testCases.length > 0
        ? await strategy.executeTestSuite({
            language: input.language,
            code: input.code,
            testCases,
            timeLimitSeconds: 15,
            providerOverride: input.providerOverride,
          })
        : await strategy.execute({
            language: input.language,
            code: input.code,
            timeLimitSeconds: 10,
            providerOverride: input.providerOverride,
          });

    const maskedTests = rawResult.tests?.map((test, idx) => {
      const isHidden = Boolean(test.hidden || testCases[idx]?.hidden);
      if (isHidden) {
        return {
          name: `Hidden test ${idx + 1}`,
          passed: Boolean(test.passed),
          hidden: true,
        };
      }
      return {
        name: test.name,
        passed: Boolean(test.passed),
        hidden: false,
        ...(test.actualStdout !== undefined ? { actualStdout: test.actualStdout } : {}),
        ...(test.stderr !== undefined ? { stderr: test.stderr } : {}),
      };
    });

    const totalCount =
      testCases.length > 0
        ? (rawResult.totalCount ?? maskedTests?.length ?? testCases.length)
        : 1;
    const passedCount =
      testCases.length > 0
        ? (rawResult.passedCount ?? maskedTests?.filter((t) => t.passed).length ?? 0)
        : rawResult.verdict === 'ACCEPTED'
          ? 1
          : 0;
    const scorePercent = totalCount > 0 ? Math.round((passedCount / totalCount) * 100) : 0;

    let persisted = false;
    if (
      principal?.sub &&
      UUID_PATTERN.test(principal.sub) &&
      rawResult.verdict !== 'PROVIDER_UNAVAILABLE'
    ) {
      const { error: upsertError } = await admin.from('unit_completions').upsert(
        {
          unit_id: input.unitId,
          user_id: principal.sub,
          score: scorePercent,
          responses: {
            code: input.code,
            language: input.language,
            passedCount,
            totalCount,
          },
          completed_at: new Date().toISOString(),
        },
        { onConflict: 'unit_id,user_id' },
      );
      if (upsertError) {
        console.warn('[code-execution] Failed to upsert unit_completions:', upsertError.message);
      } else {
        persisted = true;
      }
    }

    return {
      ...rawResult,
      ...(maskedTests ? { tests: maskedTests } : {}),
      passedCount,
      totalCount,
      scorePercent,
      unitId: input.unitId,
      courseId: unitRow.course_id,
      persisted,
    };
  }
}

@ApiTags('Code Execution')
@Controller('v1/code-execution')
export class CodeExecutionController {
  constructor(@Inject(CodeExecutionService) private readonly service: CodeExecutionService) {}

  @Public()
  @Get('languages')
  @ApiOperation({ summary: 'List supported compilers and Judge0/OnlineCompiler runtime mappings' })
  listLanguages() {
    return {
      defaultProvider: process.env.CODE_EXECUTION_PROVIDER?.trim() || 'onlinecompiler',
      languages: COMPILER_LANGUAGE_CATALOG,
    };
  }

  @Post('run')
  @ApiOperation({ summary: 'Execute code via OnlineCompiler.io or active Judge0 strategy' })
  runCode(@Body() body: RunCodeRequest, @Req() req?: { principal?: RequestPrincipal }) {
    if (req?.principal?.role === 'api_key') {
      assertPrincipalScope(req.principal, 'labs:execute');
    }
    return this.service.executeCode(body);
  }

  @Post('run-tests')
  @ApiOperation({ summary: 'Execute batch test suite (Jest/Pytest/JUnit/xUnit/PostgreSQL)' })
  runSuite(@Body() body: RunTestSuiteRequest, @Req() req?: { principal?: RequestPrincipal }) {
    if (req?.principal?.role === 'api_key') {
      assertPrincipalScope(req.principal, 'labs:execute');
    }
    return this.service.executeSuite(body);
  }

  @Post('submit-unit')
  @ApiOperation({ summary: 'Grade a code unit against authoritative server-side visible and hidden test cases' })
  submitUnit(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    if (req?.principal?.role === 'api_key') {
      assertPrincipalScope(req.principal, 'labs:execute');
    }
    return this.service.submitUnit(body, req?.principal);
  }
}
