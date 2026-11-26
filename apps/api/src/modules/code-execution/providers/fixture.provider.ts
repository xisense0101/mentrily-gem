import { Injectable } from '@nestjs/common';
import type { CodeExecutionResult, RunCodeRequest, RunTestSuiteRequest } from '@mentrily/contracts';
import type { CodeExecutionStrategy } from '../code-execution.types.js';

/** Explicit deterministic test/local fixture runner when CODE_EXECUTION_PROVIDER=fixture. */
@Injectable()
export class FixtureCodeExecutionProvider implements CodeExecutionStrategy {
  readonly providerName = 'fixture' as const;

  async execute(request: RunCodeRequest): Promise<CodeExecutionResult> {
    const hasSyntaxError = request.code.includes('SYNTAX_ERROR');
    return {
      provider: this.providerName,
      verdict: hasSyntaxError ? 'COMPILATION_ERROR' : 'ACCEPTED',
      stdout: hasSyntaxError ? '' : `[fixture:${request.language}] executed (${request.code.length} chars)`,
      stderr: hasSyntaxError ? 'Simulated syntax error' : '',
      exitCode: hasSyntaxError ? 1 : 0,
      executionTimeMs: 4,
      memoryKb: 1024,
    };
  }

  async executeTestSuite(request: RunTestSuiteRequest): Promise<CodeExecutionResult> {
    const tests = request.testCases.map((tc) => ({
      name: tc.name,
      passed: true,
      hidden: tc.hidden,
      actualStdout: tc.hidden ? undefined : tc.expectedStdout,
    }));
    return {
      provider: this.providerName,
      verdict: 'ACCEPTED',
      stdout: `${tests.length}/${tests.length} fixture tests passed`,
      stderr: '',
      exitCode: 0,
      executionTimeMs: 6,
      memoryKb: 1024,
      passedCount: tests.length,
      totalCount: tests.length,
      tests,
    };
  }
}
