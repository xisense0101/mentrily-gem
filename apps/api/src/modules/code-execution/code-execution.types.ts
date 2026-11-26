import type {
  CodeExecutionProviderName,
  CodeExecutionResult,
  ExecutionVerdict,
  RunCodeRequest,
  RunTestSuiteRequest,
} from '@mentrily/contracts';

export interface CodeExecutionStrategy {
  readonly providerName: CodeExecutionProviderName;
  execute(request: RunCodeRequest): Promise<CodeExecutionResult>;
  executeTestSuite(request: RunTestSuiteRequest): Promise<CodeExecutionResult>;
}

export function isAllowedHttpEndpoint(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') return true;
    return process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(parsed.hostname);
  } catch {
    return false;
  }
}

/** Builds a consistent error/unavailable execution envelope across compiler strategies. */
export function executionFailureResult(
  provider: CodeExecutionProviderName,
  verdict: Exclude<ExecutionVerdict, 'ACCEPTED'>,
  stderr: string,
): CodeExecutionResult {
  return {
    provider,
    verdict,
    stdout: '',
    stderr,
    exitCode: 1,
    executionTimeMs: null,
    memoryKb: null,
  };
}
