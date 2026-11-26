import { Injectable } from '@nestjs/common';
import {
  resolveCatalogLanguage,
  type CodeExecutionResult,
  type ExecutionVerdict,
  type RunCodeRequest,
  type RunTestSuiteRequest,
} from '@mentrily/contracts';
import {
  executionFailureResult,
  type CodeExecutionStrategy,
} from '../code-execution.types.js';

interface Judge0Response {
  stdout: string | null;
  stderr: string | null;
  compile_output: string | null;
  time: string | null;
  memory: number | null;
  status?: { id: number; description: string };
}

function mapJudge0Verdict(statusId?: number): ExecutionVerdict {
  if (statusId === 3) return 'ACCEPTED';
  if (statusId === 4) return 'WRONG_ANSWER';
  if (statusId === 5) return 'TIME_LIMIT_EXCEEDED';
  if (statusId === 6) return 'COMPILATION_ERROR';
  return 'RUNTIME_ERROR';
}

function isAllowedJudge0Url(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') return true;
    return process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(parsed.hostname);
  } catch {
    return false;
  }
}

@Injectable()
export class Judge0CodeExecutionProvider implements CodeExecutionStrategy {
  readonly providerName = 'judge0' as const;

  async execute(request: RunCodeRequest, expectedStdout?: string): Promise<CodeExecutionResult> {
    const rawUrl = process.env.JUDGE0_URL;
    if (!rawUrl || !isAllowedJudge0Url(rawUrl)) {
      return executionFailureResult(this.providerName, 'PROVIDER_UNAVAILABLE', 'JUDGE0_URL is not configured securely.');
    }

    const langEntry = resolveCatalogLanguage(request.language);
    if (!langEntry) {
      return executionFailureResult(this.providerName, 'COMPILATION_ERROR', `Unsupported language for Judge0: ${request.language}`);
    }

    const parsedUrl = new URL(rawUrl);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const apiKey = process.env.JUDGE0_API_KEY;
    if (apiKey) {
      if (parsedUrl.hostname.endsWith('.rapidapi.com')) {
        headers['X-RapidAPI-Key'] = apiKey;
      } else {
        headers['X-Auth-Token'] = apiKey;
      }
    }

    try {
      const res = await fetch(`${rawUrl.replace(/\/+$/, '')}/submissions?wait=true`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          source_code: request.code,
          language_id: langEntry.judge0Id,
          stdin: request.stdin ?? '',
          ...(expectedStdout !== undefined ? { expected_output: expectedStdout } : {}),
          cpu_time_limit: request.timeLimitSeconds,
        }),
        signal: AbortSignal.timeout((request.timeLimitSeconds + 8) * 1000),
      });

      if (!res.ok) {
        return executionFailureResult(this.providerName, 'PROVIDER_UNAVAILABLE', `Judge0 returned HTTP ${res.status}`);
      }

      const data = (await res.json()) as Judge0Response;
      const verdict = mapJudge0Verdict(data.status?.id);
      return {
        provider: this.providerName,
        verdict,
        stdout: data.stdout ?? '',
        stderr: data.stderr ?? data.compile_output ?? '',
        exitCode: verdict === 'ACCEPTED' ? 0 : 1,
        executionTimeMs: data.time ? Math.round(Number(data.time) * 1000) : null,
        memoryKb: data.memory ?? null,
      };
    } catch (error) {
      const isTimeout = error instanceof Error && error.name === 'TimeoutError';
      return executionFailureResult(
        this.providerName,
        isTimeout ? 'TIME_LIMIT_EXCEEDED' : 'PROVIDER_UNAVAILABLE',
        isTimeout ? 'Judge0 execution timed out.' : 'Unable to reach Judge0 service.',
      );
    }
  }

  /** Executes test cases with bounded concurrency (max 5 in flight) to avoid exhausting upstream rate limits. */
  async executeTestSuite(request: RunTestSuiteRequest): Promise<CodeExecutionResult> {
    const code = request.code ?? request.files?.[0]?.content ?? '';
    if (!code) {
      return executionFailureResult(this.providerName, 'COMPILATION_ERROR', 'No source code provided in request.');
    }

    const settled: NonNullable<CodeExecutionResult['tests']> = [];
    let providerFailed = false;
    const chunkSize = 5;

    for (let i = 0; i < request.testCases.length; i += chunkSize) {
      const batch = request.testCases.slice(i, i + chunkSize);
      const batchResults = await Promise.all(
        batch.map(async (tc) => {
          const res = await this.execute(
            {
              language: request.language,
              code,
              stdin: tc.stdin,
              timeLimitSeconds: request.timeLimitSeconds,
            },
            tc.expectedStdout,
          );
          if (res.verdict === 'PROVIDER_UNAVAILABLE') {
            providerFailed = true;
          }
          const passed = res.verdict === 'ACCEPTED';
          return {
            name: tc.name,
            passed,
            hidden: tc.hidden,
            actualStdout: tc.hidden ? undefined : res.stdout,
            stderr: tc.hidden ? undefined : res.stderr || undefined,
          };
        }),
      );
      settled.push(...batchResults);
    }

    const passedCount = settled.filter((t) => t.passed).length;
    const verdict = providerFailed
      ? 'PROVIDER_UNAVAILABLE'
      : passedCount === settled.length
        ? 'ACCEPTED'
        : 'WRONG_ANSWER';

    return {
      provider: this.providerName,
      verdict,
      stdout: `${passedCount}/${settled.length} tests passed`,
      stderr: '',
      exitCode: verdict === 'ACCEPTED' ? 0 : 1,
      executionTimeMs: null,
      memoryKb: null,
      passedCount,
      totalCount: settled.length,
      tests: settled,
    };
  }
}
