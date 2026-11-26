'use client';

import { useState } from 'react';
import {
  COMPILER_LANGUAGE_CATALOG,
  type CodeExecutionResult,
  type LessonBlock,
} from '@mentrily/contracts';
import { PlayIcon } from '@phosphor-icons/react/dist/ssr/Play';
import { MonacoCodeEditor } from '@/components/course-player/MonacoCodeEditor';
import { authorizedApiFetch } from '@/lib/supabase/browser';

export function AuthorCodeBlockEditor({
  block,
  onUpdate,
}: {
  block: Extract<LessonBlock, { type: 'code' }>;
  onUpdate: (patch: Record<string, unknown>) => void;
}) {
  const [running, setRunning] = useState(false);
  const [testResult, setTestResult] = useState<CodeExecutionResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const runAuthorTest = async () => {
    setRunning(true);
    setTestError(null);
    const hasExpected = block.expectedStdout.trim().length > 0;
    try {
      const response = await authorizedApiFetch(
        hasExpected ? '/v1/code-execution/run-tests' : '/v1/code-execution/run',
        {
          method: 'POST',
          body: JSON.stringify(
            hasExpected
              ? {
                  language: block.language,
                  code: block.starterCode,
                  testCases: [
                    {
                      name: 'Author Check',
                      stdin: '',
                      expectedStdout: block.expectedStdout,
                      hidden: false,
                      weight: 1,
                    },
                  ],
                  timeLimitSeconds: 15,
                }
              : {
                  language: block.language,
                  code: block.starterCode,
                  timeLimitSeconds: 10,
                },
          ),
        },
      );
      if (!response.ok) {
        throw new Error(`Execution service returned HTTP ${response.status}`);
      }
      setTestResult((await response.json()) as CodeExecutionResult);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Code execution failed.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-[180px_1fr_auto]">
        <select
          value={block.language}
          onChange={(e) => onUpdate({ language: e.target.value })}
          aria-label="Code language"
          className="min-h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
        >
          {!Object.hasOwn(COMPILER_LANGUAGE_CATALOG, block.language) && (
            <option value={block.language}>{block.language}</option>
          )}
          {Object.entries(COMPILER_LANGUAGE_CATALOG).map(([key, meta]) => (
            <option key={key} value={key}>
              {meta.label}
            </option>
          ))}
        </select>
        <input
          value={block.expectedStdout}
          onChange={(e) => onUpdate({ expectedStdout: e.target.value })}
          placeholder="Expected stdout (optional)"
          aria-label="Expected stdout"
          className="min-h-10 rounded-xl border border-border bg-background px-3 text-sm"
        />
        <button
          type="button"
          disabled={running || !block.starterCode.trim()}
          onClick={runAuthorTest}
          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-black text-primary-foreground disabled:opacity-45"
        >
          <PlayIcon weight="fill" className="size-3.5" />
          {running ? 'Running…' : 'Run Test'}
        </button>
      </div>

      <div className="h-[220px] overflow-hidden rounded-xl border border-border">
        <MonacoCodeEditor
          value={block.starterCode}
          onChange={(next) => onUpdate({ starterCode: next })}
          language={block.language}
          ariaLabel="Starter code Monaco editor"
          height={220}
        />
      </div>

      {(testResult || testError) && (
        <div
          aria-live="polite"
          className="rounded-xl border border-border bg-[#17121f] p-3 text-xs text-[#f5efff]"
        >
          {testError ? (
            <p className="text-rose-300">{testError}</p>
          ) : testResult ? (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-black uppercase ${
                    testResult.verdict === 'ACCEPTED'
                      ? 'bg-emerald-400/20 text-emerald-300'
                      : 'bg-rose-400/20 text-rose-300'
                  }`}
                >
                  {testResult.verdict.replaceAll('_', ' ')}
                </span>
                <span className="text-[10px] text-white/50">
                  {testResult.executionTimeMs ?? '—'} ms
                </span>
              </div>
              <pre className="max-h-28 overflow-auto whitespace-pre-wrap font-mono text-xs">
                {testResult.stderr || testResult.stdout || 'Finished with empty output.'}
              </pre>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

export function AuthorWebBlockEditor({
  block,
  onUpdate,
}: {
  block: Extract<LessonBlock, { type: 'web' }>;
  onUpdate: (patch: Record<string, unknown>) => void;
}) {
  const [activeTab, setActiveTab] = useState<'html' | 'css' | 'javascript'>('html');

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 rounded-xl bg-surface-muted p-1">
          {(['html', 'css', 'javascript'] as const).map((file) => (
            <button
              key={file}
              type="button"
              onClick={() => setActiveTab(file)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                activeTab === file ? 'bg-surface text-primary shadow-xs' : 'text-muted-ink'
              }`}
            >
              {file === 'javascript' ? 'index.js' : `index.${file}`}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-3 text-xs font-bold">
          {(['html', 'css', 'javascript'] as const).map((file) => (
            <label key={file} className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={block.showFiles[file]}
                onChange={(e) =>
                  onUpdate({ showFiles: { ...block.showFiles, [file]: e.target.checked } })
                }
              />
              Show {file === 'javascript' ? 'JS' : file.toUpperCase()}
            </label>
          ))}
        </div>
      </div>

      <div className="h-[220px] overflow-hidden rounded-xl border border-border">
        <MonacoCodeEditor
          value={block[activeTab]}
          onChange={(next) => onUpdate({ [activeTab]: next })}
          language={activeTab}
          ariaLabel={`Web ${activeTab} Monaco editor`}
          height={220}
        />
      </div>
    </div>
  );
}
