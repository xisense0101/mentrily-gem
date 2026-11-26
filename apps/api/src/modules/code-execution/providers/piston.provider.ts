import { Injectable } from '@nestjs/common';
import {
  resolveCatalogLanguage,
  type CodeExecutionResult,
  type RunCodeRequest,
  type RunTestSuiteRequest,
} from '@mentrily/contracts';
import {
  executionFailureResult,
  isAllowedHttpEndpoint,
  type CodeExecutionStrategy,
} from '../code-execution.types.js';

interface PistonExecuteResponse {
  language?: string;
  version?: string;
  run?: {
    stdout?: string;
    stderr?: string;
    code?: number;
    signal?: string | null;
  };
  compile?: {
    stderr?: string;
    code?: number;
  };
}

const PISTON_LANGUAGE_ALIASES: Record<string, { language: string; version: string }> = {
  python: { language: 'python', version: '*' },
  javascript: { language: 'javascript', version: '*' },
  typescript: { language: 'typescript', version: '*' },
  go: { language: 'go', version: '*' },
  rust: { language: 'rust', version: '*' },
  java: { language: 'java', version: '*' },
  cpp: { language: 'c++', version: '*' },
  sql_sqlite: { language: 'sqlite3', version: '*' },
  bash: { language: 'bash', version: '*' },
};

@Injectable()
export class PistonCodeExecutionProvider implements CodeExecutionStrategy {
  readonly providerName = 'piston' as const;

  async execute(request: RunCodeRequest): Promise<CodeExecutionResult> {
    const rawUrl = process.env.PISTON_URL?.trim();
    if (!rawUrl || !isAllowedHttpEndpoint(rawUrl)) {
      return executionFailureResult(
        this.providerName,
        'PROVIDER_UNAVAILABLE',
        'Self-hosted PISTON_URL is not configured securely.',
      );
    }

    const mapped = PISTON_LANGUAGE_ALIASES[request.language] ?? (resolveCatalogLanguage(request.language) ? { language: request.language, version: '*' } : null);
    if (!mapped) {
      return executionFailureResult(
        this.providerName,
        'COMPILATION_ERROR',
        `Unsupported Piston runtime: ${request.language}`,
      );
    }

    try {
      const res = await fetch(`${rawUrl.replace(/\/+$/, '')}/api/v2/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language: mapped.language,
          version: mapped.version,
          files: [{ content: request.code }],
          stdin: request.stdin ?? '',
          run_timeout: request.timeLimitSeconds * 1000,
        }),
        signal: AbortSignal.timeout((request.timeLimitSeconds + 6) * 1000),
      });

      if (!res.ok) {
        return executionFailureResult(this.providerName, 'PROVIDER_UNAVAILABLE', `Piston returned HTTP ${res.status}`);
      }

      const data = (await res.json()) as PistonExecuteResponse;
      if (data.compile && (data.compile.code ?? 0) !== 0) {
        return executionFailureResult(
          this.providerName,
          'COMPILATION_ERROR',
          data.compile.stderr ?? 'Compilation failed.',
        );
      }

      const exitCode = data.run?.code ?? 0;
      return {
        provider: this.providerName,
        verdict: exitCode === 0 ? 'ACCEPTED' : 'RUNTIME_ERROR',
        stdout: data.run?.stdout ?? '',
        stderr: data.run?.stderr ?? '',
        exitCode,
        executionTimeMs: null,
        memoryKb: null,
      };
    } catch (error) {
      const isTimeout = error instanceof Error && error.name === 'TimeoutError';
      return executionFailureResult(
        this.providerName,
        isTimeout ? 'TIME_LIMIT_EXCEEDED' : 'PROVIDER_UNAVAILABLE',
        isTimeout ? 'Piston execution timed out.' : 'Unable to reach Piston instance.',
      );
    }
  }

  async executeTestSuite(request: RunTestSuiteRequest): Promise<CodeExecutionResult> {
    const code = request.code ?? request.files?.[0]?.content ?? '';
    if (!code) {
      return executionFailureResult(this.providerName, 'COMPILATION_ERROR', 'No source code provided in request.');
    }

    const settled: NonNullable<CodeExecutionResult['tests']> = [];
    let providerFailed = false;

    for (const tc of request.testCases) {
      const res = await this.execute({
        language: request.language,
        code,
        stdin: tc.stdin,
        timeLimitSeconds: request.timeLimitSeconds,
      });
      if (res.verdict === 'PROVIDER_UNAVAILABLE') {
        providerFailed = true;
      }
      const passed = res.verdict === 'ACCEPTED' && res.stdout.trim() === tc.expectedStdout.trim();
      settled.push({
        name: tc.name,
        passed,
        hidden: tc.hidden,
        actualStdout: tc.hidden ? undefined : res.stdout,
        stderr: tc.hidden ? undefined : res.stderr || undefined,
      });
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
