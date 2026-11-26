import { Body, Controller, Get, Inject, Injectable, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  COMPILER_LANGUAGE_CATALOG,
  type CodeExecutionProviderName,
  type RunCodeRequest,
  RunCodeRequestSchema,
  type RunTestSuiteRequest,
  RunTestSuiteRequestSchema,
} from '@mentrily/contracts';
import { Public } from '../../common/api-auth.guard.js';
import { parseWithBadRequest } from '../../common/zod-body.js';
import type { CodeExecutionStrategy } from './code-execution.types.js';
import { OnlineCompilerCodeExecutionProvider } from './providers/onlinecompiler.provider.js';
import { Judge0CodeExecutionProvider } from './providers/judge0.provider.js';
import { PistonCodeExecutionProvider } from './providers/piston.provider.js';
import { FixtureCodeExecutionProvider } from './providers/fixture.provider.js';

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
  runCode(@Body() body: RunCodeRequest) {
    return this.service.executeCode(body);
  }

  @Post('run-tests')
  @ApiOperation({ summary: 'Execute batch test suite (Jest/Pytest/JUnit/xUnit/PostgreSQL)' })
  runSuite(@Body() body: RunTestSuiteRequest) {
    return this.service.executeSuite(body);
  }
}
