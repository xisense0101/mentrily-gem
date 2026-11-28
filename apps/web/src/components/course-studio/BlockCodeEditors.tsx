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
  const testCases = block.testCases ?? (block.expectedStdout.trim()
    ? [{ id: 'legacy-case-1', name: 'Case 1', stdin: '', expectedStdout: block.expectedStdout, hidden: false, weight: 1 }]
    : []);

  const updateTestCases = (nextCases: typeof testCases) => {
    onUpdate({
      testCases: nextCases,
      expectedStdout: nextCases.find((testCase) => !testCase.hidden)?.expectedStdout ?? '',
    });
  };

  const runAuthorTest = async () => {
    setRunning(true);
    setTestError(null);
    const hasExpected = testCases.length > 0;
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
                  testCases: testCases.map(({ name, stdin, expectedStdout, hidden, weight }) => ({
                    name,
                    stdin,
                    expectedStdout,
                    hidden,
                    weight,
                  })),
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
        <div className="flex items-center rounded-xl border border-border bg-background px-3 text-xs text-muted-ink">
          {testCases.length} test {testCases.length === 1 ? 'case' : 'cases'} · {testCases.filter((testCase) => testCase.hidden).length} hidden
        </div>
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

      <section className="rounded-2xl border border-border bg-background p-3">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-black text-foreground">Test cases</h4>
            <p className="mt-0.5 text-[10px] text-muted-ink">Public cases teach; hidden cases grade without exposing expected answers.</p>
          </div>
          <button
            type="button"
            onClick={() => updateTestCases([...testCases, {
              id: globalThis.crypto?.randomUUID?.() ?? `case-${Date.now()}`,
              name: `Case ${testCases.length + 1}`,
              stdin: '',
              expectedStdout: '',
              hidden: false,
              weight: 1,
            }])}
            className="rounded-lg border border-primary/25 bg-accent-lavender px-3 py-1.5 text-[11px] font-black text-primary"
          >
            + Add case
          </button>
        </div>
        {testCases.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted-ink">No tests yet. Add a public example or a hidden grading case.</div>
        ) : (
          <div className="space-y-2">
            {testCases.map((testCase, index) => (
              <div key={testCase.id} className="rounded-xl border border-border bg-surface p-3">
                <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
                  <input
                    value={testCase.name}
                    onChange={(event) => updateTestCases(testCases.map((item, itemIndex) => itemIndex === index ? { ...item, name: event.target.value } : item))}
                    aria-label={`Test case ${index + 1} name`}
                    className="min-h-9 rounded-lg border border-border bg-background px-3 text-xs font-bold"
                  />
                  <label className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-[11px] font-bold">
                    <input
                      type="checkbox"
                      checked={testCase.hidden}
                      onChange={(event) => updateTestCases(testCases.map((item, itemIndex) => itemIndex === index ? { ...item, hidden: event.target.checked } : item))}
                    />
                    Hidden
                  </label>
                  <button
                    type="button"
                    onClick={() => updateTestCases(testCases.filter((_, itemIndex) => itemIndex !== index))}
                    className="min-h-9 rounded-lg border border-rose-200 px-3 text-[11px] font-bold text-rose-700"
                  >
                    Remove
                  </button>
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <textarea
                    value={testCase.stdin}
                    onChange={(event) => updateTestCases(testCases.map((item, itemIndex) => itemIndex === index ? { ...item, stdin: event.target.value } : item))}
                    rows={3}
                    aria-label={`${testCase.name} input`}
                    placeholder="Input (stdin)"
                    className="rounded-lg border border-border bg-background p-2 font-mono text-xs"
                  />
                  <textarea
                    value={testCase.expectedStdout}
                    onChange={(event) => updateTestCases(testCases.map((item, itemIndex) => itemIndex === index ? { ...item, expectedStdout: event.target.value } : item))}
                    rows={3}
                    aria-label={`${testCase.name} expected output`}
                    placeholder="Expected output"
                    className="rounded-lg border border-border bg-background p-2 font-mono text-xs"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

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
