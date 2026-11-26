import { z } from 'zod';

export const CodeExecutionProviderNameSchema = z.enum([
  'onlinecompiler',
  'judge0',
  'piston',
  'fixture',
]);
export type CodeExecutionProviderName = z.infer<typeof CodeExecutionProviderNameSchema>;

export const ExecutionVerdictSchema = z.enum([
  'ACCEPTED',
  'WRONG_ANSWER',
  'COMPILATION_ERROR',
  'RUNTIME_ERROR',
  'TIME_LIMIT_EXCEEDED',
  'PROVIDER_UNAVAILABLE',
]);
export type ExecutionVerdict = z.infer<typeof ExecutionVerdictSchema>;

export const RunCodeRequestSchema = z.object({
  language: z.string().trim().min(1).max(40),
  code: z.string().min(1).max(100_000),
  stdin: z.string().max(50_000).optional(),
  timeLimitSeconds: z.number().int().min(1).max(30).default(10),
  providerOverride: CodeExecutionProviderNameSchema.optional(),
});
export type RunCodeRequest = z.infer<typeof RunCodeRequestSchema>;

export const CodeTestCaseSchema = z.object({
  name: z.string().trim().min(1).max(120),
  stdin: z.string().max(50_000).default(''),
  expectedStdout: z.string().max(50_000),
  hidden: z.boolean().default(false),
  weight: z.number().positive().default(1),
});

export const RunTestSuiteRequestSchema = z.object({
  language: z.string().trim().min(1).max(40),
  files: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(180),
        content: z.string().max(200_000),
      }),
    )
    .min(1)
    .max(20)
    .optional(),
  code: z.string().max(100_000).optional(),
  suitePreset: z.enum(['pytest', 'jest', 'junit', 'xunit', 'postgres']).optional(),
  testCases: z.array(CodeTestCaseSchema).min(1).max(120),
  timeLimitSeconds: z.number().int().min(1).max(30).default(15),
  providerOverride: CodeExecutionProviderNameSchema.optional(),
}).refine((v) => Boolean((v.code && v.code.length > 0) || (v.files && v.files.length > 0)), {
  message: 'Provide either code or files',
});
export type RunTestSuiteRequest = z.infer<typeof RunTestSuiteRequestSchema>;

export interface CodeExecutionResult {
  provider: CodeExecutionProviderName;
  verdict: ExecutionVerdict;
  stdout: string;
  stderr: string;
  exitCode: number;
  executionTimeMs: number | null;
  memoryKb: number | null;
  passedCount?: number;
  totalCount?: number;
  tests?: Array<{
    name: string;
    passed: boolean;
    hidden: boolean;
    actualStdout?: string;
    stderr?: string;
  }>;
}

export const COMPILER_LANGUAGE_CATALOG = {
  python: { onlinecompiler: 'python-3.14', judge0Id: 100, label: 'Python 3.14' },
  javascript: { onlinecompiler: 'nodejs-24', judge0Id: 102, label: 'Node.js 24' },
  typescript: { onlinecompiler: 'typescript-deno', judge0Id: 101, label: 'TypeScript (Deno)' },
  go: { onlinecompiler: 'go-1.26', judge0Id: 95, label: 'Go 1.26' },
  rust: { onlinecompiler: 'rust-1.93', judge0Id: 73, label: 'Rust 1.93' },
  java: { onlinecompiler: 'openjdk-25', judge0Id: 91, label: 'Java 25' },
  cpp: { onlinecompiler: 'g++-15', judge0Id: 105, label: 'C++ (G++ 15)' },
  sql_sqlite: { onlinecompiler: 'sqlite-3', judge0Id: 82, label: 'SQLite 3' },
  sql_postgres: { onlinecompiler: 'sqlite-3', judge0Id: 82, label: 'SQL / PostgreSQL' },
  bash: { onlinecompiler: 'bash-5.2', judge0Id: 46, label: 'Bash 5.2' },
} as const;

export function resolveCatalogLanguage(language: string) {
  if (!Object.hasOwn(COMPILER_LANGUAGE_CATALOG, language)) {
    return null;
  }
  return COMPILER_LANGUAGE_CATALOG[language as keyof typeof COMPILER_LANGUAGE_CATALOG];
}
