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
  memory?: number | string;
  truncated?: boolean;
}

interface OnlineCompilerTestResponse {
  verdict?: string;
  score?: number;
  passed?: number;
  total?: number;
  summary?: string;
  compile_error?: string | null;
  tests?: Array<{
    verdict?: string;
    hidden?: boolean;
    output?: string;
    error?: string;
    exit_code?: number;
    time?: string;
    memory?: string;
  }>;
}

function safeMetricNumber(value: unknown, multiplier = 1): number | null {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.round(parsed * multiplier);
}

function verdictFromExitCode(exitCode: number): CodeExecutionResult['verdict'] {
  if (exitCode === 0) return 'ACCEPTED';
  if (exitCode === 124) return 'TIME_LIMIT_EXCEEDED';
  return 'RUNTIME_ERROR';
}

function verdictFromOnlineCompiler(value: string | undefined): CodeExecutionResult['verdict'] {
  if (value === 'accepted') return 'ACCEPTED';
  if (value === 'wrong_answer') return 'WRONG_ANSWER';
  if (value === 'compile_error') return 'COMPILATION_ERROR';
  if (value === 'time_limit_exceeded') return 'TIME_LIMIT_EXCEEDED';
  return 'RUNTIME_ERROR';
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

function mapToOnlineCompilerTests(testCases: RunTestSuiteRequest['testCases']) {
  return testCases.map((tc) => ({
    name: tc.name,
    input: tc.stdin,
    expected_output: tc.expectedStdout,
    checker: 'trim' as const,
    hidden: tc.hidden,
    weight: tc.weight,
  }));
}

function buildTestSuitePayload(compiler: string, request: RunTestSuiteRequest) {
  const hasFiles = Boolean(request.files && request.files.length > 0);
  const canUseSuitePreset = Boolean(request.suitePreset && request.suitePreset !== 'postgres' && hasFiles);

  if (canUseSuitePreset) {
    return {
      compiler,
      files: request.files,
      suite: { preset: request.suitePreset },
      time_limit: request.timeLimitSeconds,
    };
  }

  return {
    compiler,
    ...(request.code !== undefined ? { code: request.code } : {}),
    ...(hasFiles ? { files: request.files } : {}),
    tests: mapToOnlineCompilerTests(request.testCases),
    time_limit: request.timeLimitSeconds,
  };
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
        verdict: verdictFromExitCode(exitCode),
        stdout: data.stdout ?? data.output ?? '',
        stderr,
        exitCode,
        executionTimeMs: safeMetricNumber(data.time, 1000),
        memoryKb: safeMetricNumber(data.memory, 1),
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
        body: JSON.stringify(buildTestSuitePayload(compiler, request)),
        signal: AbortSignal.timeout((request.timeLimitSeconds + 8) * 1000),
      });

      if (!res.ok) {
        return executionFailureResult(this.providerName, 'PROVIDER_UNAVAILABLE', `OnlineCompiler test suite HTTP ${res.status}`);
      }

      const data = (await res.json()) as OnlineCompilerTestResponse;
      const total = Number(data.total ?? request.testCases.length);
      const passed = Number(data.passed ?? 0);
      const allPassed = total > 0 && passed === total;
      const visibleTests = data.tests?.filter((test) => !test.hidden) ?? [];
      const times = visibleTests.map((test) => safeMetricNumber(test.time, 1000)).filter((v): v is number => v !== null);
      const memories = visibleTests.map((test) => safeMetricNumber(test.memory, 1)).filter((v): v is number => v !== null);
      const executionTimeMs = times.length > 0 ? Math.max(...times) : null;
      const memoryKb = memories.length > 0 ? Math.max(...memories) : null;
      return {
        provider: this.providerName,
        verdict: allPassed ? 'ACCEPTED' : verdictFromOnlineCompiler(data.verdict),
        stdout: data.summary ?? `${passed}/${total} tests passed`,
        stderr: data.compile_error ?? '',
        exitCode: allPassed ? 0 : 1,
        executionTimeMs,
        memoryKb,
        passedCount: passed,
        totalCount: total,
        tests: (data.tests ?? []).map((t, idx) => {
          const isHidden = Boolean(t.hidden ?? request.testCases[idx]?.hidden);
          return {
            name: request.testCases[idx]?.name ?? `Test ${idx + 1}`,
            passed: t.verdict === 'accepted',
            hidden: isHidden,
            actualStdout: isHidden ? undefined : t.output,
            stderr: isHidden ? undefined : t.error,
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
