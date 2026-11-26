import { Injectable } from '@nestjs/common';
import {
  resolveCatalogLanguage,
  type CodeExecutionResult,
  type RunCodeRequest,
  type RunTestSuiteRequest,
} from '@mentrily/contracts';
import {
  executionFailureResult,
  type CodeExecutionStrategy,
} from '../code-execution.types.js';

interface OnlineCompilerSyncResponse {
  output?: string;
  stdout?: string;
  error?: string;
  stderr?: string;
  exit_code?: number;
  time?: number | string;
  memory?: number;
}

interface OnlineCompilerTestResponse {
  passed?: number;
  total?: number;
  tests?: Array<{
    name?: string;
    passed?: boolean;
    hidden?: boolean;
    actual_stdout?: string;
    stderr?: string;
  }>;
  run?: { time_ms?: number; memory_kb?: number };
}

function isAllowedProviderUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') return true;
    return process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(parsed.hostname);
  } catch {
    return false;
  }
}

@Injectable()
export class OnlineCompilerCodeExecutionProvider implements CodeExecutionStrategy {
  readonly providerName = 'onlinecompiler' as const;

  private getConfig() {
    const baseUrl = (process.env.ONLINECOMPILER_URL ?? 'https://api.onlinecompiler.io').replace(/\/+$/, '');
    return {
      baseUrl,
      validUrl: isAllowedProviderUrl(baseUrl),
      apiKey: process.env.ONLINECOMPILER_API_KEY ?? '',
    };
  }

  private resolveCompiler(language: string): string | null {
    const entry = resolveCatalogLanguage(language);
    return entry ? entry.onlinecompiler : null;
  }

  async execute(request: RunCodeRequest): Promise<CodeExecutionResult> {
    const { baseUrl, validUrl, apiKey } = this.getConfig();
    if (!apiKey || !validUrl) {
      return executionFailureResult(this.providerName, 'PROVIDER_UNAVAILABLE', 'ONLINECOMPILER_API_KEY or HTTPS endpoint is not configured.');
    }

    const compiler = this.resolveCompiler(request.language);
    if (!compiler) {
      return executionFailureResult(this.providerName, 'COMPILATION_ERROR', `Unsupported compiler language: ${request.language}`);
    }

    try {
      const res = await fetch(`${baseUrl}/api/run-code-sync/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: apiKey,
        },
        body: JSON.stringify({
          compiler,
          code: request.code,
          input: request.stdin ?? '',
          time_limit: request.timeLimitSeconds,
        }),
        signal: AbortSignal.timeout((request.timeLimitSeconds + 5) * 1000),
      });

      if (!res.ok) {
        return executionFailureResult(this.providerName, 'PROVIDER_UNAVAILABLE', `OnlineCompiler returned HTTP ${res.status}`);
      }

      const data = (await res.json()) as OnlineCompilerSyncResponse;
      const exitCode = typeof data.exit_code === 'number' ? data.exit_code : data.error ? 1 : 0;
      const stderr = data.stderr ?? data.error ?? '';
      return {
        provider: this.providerName,
        verdict: exitCode === 0 ? 'ACCEPTED' : 'RUNTIME_ERROR',
        stdout: data.stdout ?? data.output ?? '',
        stderr,
        exitCode,
        executionTimeMs: data.time ? Number(data.time) : null,
        memoryKb: data.memory ?? null,
      };
    } catch (error) {
      const isTimeout = error instanceof Error && error.name === 'TimeoutError';
      return executionFailureResult(
        this.providerName,
        isTimeout ? 'TIME_LIMIT_EXCEEDED' : 'PROVIDER_UNAVAILABLE',
        isTimeout ? 'Execution timed out.' : 'Unable to reach OnlineCompiler service.',
      );
    }
  }

  /** Grades an entire suite or multi-file project in one HTTP call via /api/run-tests/. */
  async executeTestSuite(request: RunTestSuiteRequest): Promise<CodeExecutionResult> {
    const { baseUrl, validUrl, apiKey } = this.getConfig();
    if (!apiKey || !validUrl) {
      return executionFailureResult(this.providerName, 'PROVIDER_UNAVAILABLE', 'ONLINECOMPILER_API_KEY or HTTPS endpoint is not configured.');
    }

    const compiler = this.resolveCompiler(request.language);
    if (!compiler) {
      return executionFailureResult(this.providerName, 'COMPILATION_ERROR', `Unsupported compiler language: ${request.language}`);
    }

    try {
      const res = await fetch(`${baseUrl}/api/run-tests/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: apiKey,
        },
        body: JSON.stringify({
          compiler,
          code: request.code,
          files: request.files,
          suite: request.suitePreset ? { preset: request.suitePreset } : undefined,
          tests: request.testCases.map((tc) => ({
            name: tc.name,
            input: tc.stdin,
            expected_output: tc.expectedStdout,
            hidden: tc.hidden,
            weight: tc.weight,
          })),
          time_limit: request.timeLimitSeconds,
        }),
        signal: AbortSignal.timeout((request.timeLimitSeconds + 8) * 1000),
      });

      if (!res.ok) {
        return executionFailureResult(this.providerName, 'PROVIDER_UNAVAILABLE', `OnlineCompiler test suite HTTP ${res.status}`);
      }

      const data = (await res.json()) as OnlineCompilerTestResponse;
      const total = Number(data.total ?? request.testCases.length);
      const passed = Number(data.passed ?? 0);
      const allPassed = total > 0 && passed === total;
      return {
        provider: this.providerName,
        verdict: allPassed ? 'ACCEPTED' : 'WRONG_ANSWER',
        stdout: `${passed}/${total} tests passed`,
        stderr: '',
        exitCode: allPassed ? 0 : 1,
        executionTimeMs: data.run?.time_ms ?? null,
        memoryKb: data.run?.memory_kb ?? null,
        passedCount: passed,
        totalCount: total,
        tests: (data.tests ?? []).map((t, idx) => {
          const isHidden = Boolean(t.hidden ?? request.testCases[idx]?.hidden);
          return {
            name: t.name ?? `Test ${idx + 1}`,
            passed: Boolean(t.passed),
            hidden: isHidden,
            actualStdout: isHidden ? undefined : t.actual_stdout,
            stderr: isHidden ? undefined : t.stderr,
          };
        }),
      };
    } catch (error) {
      const isTimeout = error instanceof Error && error.name === 'TimeoutError';
      return executionFailureResult(
        this.providerName,
        isTimeout ? 'TIME_LIMIT_EXCEEDED' : 'PROVIDER_UNAVAILABLE',
        isTimeout ? 'Test suite timed out.' : 'Unable to reach OnlineCompiler service.',
      );
    }
  }
}
