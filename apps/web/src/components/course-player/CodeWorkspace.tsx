'use client';

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { COMPILER_LANGUAGE_CATALOG, type CodeExecutionResult } from '@mentrily/contracts';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowCounterClockwise';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { PaperPlaneRightIcon } from '@phosphor-icons/react/dist/ssr/PaperPlaneRight';
import { PlayIcon } from '@phosphor-icons/react/dist/ssr/Play';
import { TerminalWindowIcon } from '@phosphor-icons/react/dist/ssr/TerminalWindow';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import { MonacoCodeEditor } from './MonacoCodeEditor';

export interface CodeWorkspaceProps {
  language: string;
  initialCode: string;
  expectedStdout?: string;
  title?: string;
  onSubmitPassed?: () => void | Promise<void>;
  onAttemptRecorded?: (attempt: { summary: string; passed: boolean; timestamp: string }) => void;
}

type DrawerTab = 'test_cases' | 'terminal' | 'input';

export function CodeWorkspace({
  language,
  initialCode,
  expectedStdout = '',
  title = 'Code Editor',
  onSubmitPassed,
  onAttemptRecorded,
}: CodeWorkspaceProps) {
  const [activeLanguage, setActiveLanguage] = useState(language);
  const [code, setCode] = useState(initialCode);
  const [stdin, setStdin] = useState('');
  const [result, setResult] = useState<CodeExecutionResult | null>(null);
  const [runningMode, setRunningMode] = useState<'execute' | 'submit' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>(expectedStdout.trim() ? 'test_cases' : 'terminal');
  const [drawerHeight, setDrawerHeight] = useState(210);
  const [resizingDrawer, setResizingDrawer] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setActiveLanguage(language);
    setCode(initialCode);
    setResult(null);
    setError(null);
  }, [language, initialCode]);

  useEffect(() => {
    if (!resizingDrawer) return;
    const onMove = (event: PointerEvent) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const nextHeight = Math.max(130, Math.min(rect.height - 160, rect.bottom - event.clientY));
      setDrawerHeight(nextHeight);
    };
    const onUp = () => setResizingDrawer(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [resizingDrawer]);

  const execute = async (mode: 'execute' | 'submit') => {
    setRunningMode(mode);
    setError(null);
    const hasExpected = expectedStdout.trim().length > 0;
    const useTestSuite = hasExpected && (mode === 'submit' || drawerTab === 'test_cases');

    try {
      const response = await authorizedApiFetch(
        useTestSuite ? '/v1/code-execution/run-tests' : '/v1/code-execution/run',
        {
          method: 'POST',
          body: JSON.stringify(
            useTestSuite
              ? {
                  language: activeLanguage,
                  code,
                  testCases: [
                    {
                      name: 'Case 1',
                      stdin,
                      expectedStdout,
                      hidden: false,
                      weight: 1,
                    },
                  ],
                  timeLimitSeconds: 15,
                }
              : {
                  language: activeLanguage,
                  code,
                  stdin,
                  timeLimitSeconds: 10,
                },
          ),
        },
      );

      if (!response.ok) {
        throw new Error(`Execution service returned HTTP ${response.status}`);
      }

      const data = (await response.json()) as CodeExecutionResult;
      setResult(data);
      if (useTestSuite) {
        setDrawerTab('test_cases');
      } else {
        setDrawerTab('terminal');
      }

      const passed = data.verdict === 'ACCEPTED';
      onAttemptRecorded?.({
        summary: `${mode === 'submit' ? 'Submit' : 'Run'} (${activeLanguage}) · ${data.verdict.replaceAll('_', ' ')}`,
        passed,
        timestamp: new Date().toLocaleTimeString(),
      });

      if (mode === 'submit' && passed) {
        await onSubmitPassed?.();
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'The execution service is unavailable.';
      setError(message);
      setDrawerTab('terminal');
    } finally {
      setRunningMode(null);
    }
  };

  const languageOptions = Object.entries(COMPILER_LANGUAGE_CATALOG);
  const hasKnownLang = Object.hasOwn(COMPILER_LANGUAGE_CATALOG, activeLanguage);

  const testCases = result?.tests?.length
    ? result.tests
    : expectedStdout.trim()
      ? [
          {
            name: 'Case 1',
            passed: result ? result.verdict === 'ACCEPTED' : false,
            hidden: false,
            actualStdout: result?.stdout ?? '',
            stderr: result?.stderr ?? '',
          },
        ]
      : [];
  const passedCount = result?.passedCount ?? testCases.filter((t) => t.passed).length;
  const totalCount = result?.totalCount ?? testCases.length;

  return (
    <div ref={containerRef} className="relative flex h-full min-h-[560px] flex-col bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="truncate text-xs font-black text-foreground">{title}</span>
          <select
            value={activeLanguage}
            onChange={(e) => setActiveLanguage(e.target.value)}
            aria-label="Programming language"
            className="min-h-8 rounded-lg border border-border bg-background px-2.5 text-xs font-bold text-foreground"
          >
            {!hasKnownLang && <option value={activeLanguage}>{activeLanguage}</option>}
            {languageOptions.map(([key, meta]) => (
              <option key={key} value={key}>
                {meta.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCode(initialCode);
              setResult(null);
              setError(null);
            }}
            aria-label="Reset code"
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-bold text-muted-ink hover:bg-surface-muted hover:text-foreground"
          >
            <ArrowCounterClockwiseIcon className="size-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={() => execute('execute')}
            disabled={runningMode !== null || !code.trim()}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-primary/30 bg-accent-lavender px-3 text-xs font-black text-primary hover:bg-accent-lavender/80 disabled:opacity-45"
          >
            <PlayIcon weight="fill" className="size-3.5" />
            {runningMode === 'execute' ? 'Executing…' : 'Execute'}
          </button>
          <button
            type="button"
            onClick={() => execute('submit')}
            disabled={runningMode !== null || !code.trim()}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-black text-primary-foreground hover:opacity-95 disabled:opacity-45"
          >
            <PaperPlaneRightIcon weight="fill" className="size-3.5" />
            {runningMode === 'submit' ? 'Submitting…' : 'Submit'}
          </button>
        </div>
      </div>

      <div className="min-h-[180px] flex-1 overflow-hidden">
        <MonacoCodeEditor
          value={code}
          onChange={setCode}
          language={activeLanguage}
          ariaLabel={`${title} Monaco editor`}
          height="100%"
        />
      </div>

      <div
        role="separator"
        aria-label="Resize terminal and test cases drawer"
        aria-orientation="horizontal"
        tabIndex={0}
        onPointerDown={(event: ReactPointerEvent<HTMLDivElement>) => {
          event.preventDefault();
          setResizingDrawer(true);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp') setDrawerHeight((h) => Math.min(400, h + 20));
          if (event.key === 'ArrowDown') setDrawerHeight((h) => Math.max(130, h - 20));
        }}
        className="group flex h-2.5 shrink-0 cursor-row-resize items-center justify-center border-y border-border bg-surface-muted/70 hover:bg-accent-lavender"
      >
        <span className="h-1 w-10 rounded-full bg-muted-ink/30 group-hover:bg-primary" />
      </div>

      <section
        style={{ height: drawerHeight }}
        className="flex shrink-0 flex-col overflow-hidden bg-surface"
        aria-live="polite"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-[#fff4ee] px-3 py-1.5">
          <div className="flex items-center gap-1" role="tablist" aria-label="Execution drawer tabs">
            <button
              type="button"
              role="tab"
              aria-selected={drawerTab === 'test_cases'}
              onClick={() => setDrawerTab('test_cases')}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                drawerTab === 'test_cases' ? 'bg-surface text-foreground shadow-xs' : 'text-muted-ink hover:text-foreground'
              }`}
            >
              Test Cases
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={drawerTab === 'terminal'}
              onClick={() => setDrawerTab('terminal')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                drawerTab === 'terminal' ? 'bg-surface text-foreground shadow-xs' : 'text-muted-ink hover:text-foreground'
              }`}
            >
              <TerminalWindowIcon className="size-3.5" />
              Terminal
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={drawerTab === 'input'}
              onClick={() => setDrawerTab('input')}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                drawerTab === 'input' ? 'bg-surface text-foreground shadow-xs' : 'text-muted-ink hover:text-foreground'
              }`}
            >
              Input
            </button>
          </div>

          <div className="flex items-center gap-2">
            {totalCount > 0 && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider ${
                  result && passedCount === totalCount
                    ? 'bg-emerald-500/15 text-emerald-700'
                    : 'bg-surface text-muted-ink'
                }`}
              >
                {result && passedCount === totalCount && <CheckCircleIcon weight="fill" className="size-3.5" />}
                PASSED {result ? passedCount : 0} / {totalCount}
              </span>
            )}
            {result && (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wider ${
                  result.verdict === 'ACCEPTED'
                    ? 'bg-emerald-500/15 text-emerald-700'
                    : 'bg-rose-500/15 text-rose-700'
                }`}
              >
                {result.verdict.replaceAll('_', ' ')}
              </span>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {drawerTab === 'test_cases' && (
            <div className="space-y-2.5">
              {testCases.length === 0 ? (
                <p className="text-xs text-muted-ink">
                  No expected output test case configured. Use Execute or Terminal to inspect stdout.
                </p>
              ) : (
                testCases.map((tc, idx) => (
                  <div key={`${tc.name}-${idx}`} className="rounded-xl border border-border bg-background p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-foreground">{tc.name}</span>
                      {result && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-black uppercase ${
                            tc.passed ? 'bg-emerald-500/15 text-emerald-700' : 'bg-rose-500/15 text-rose-700'
                          }`}
                        >
                          {tc.passed ? 'Passed' : 'Failed'}
                        </span>
                      )}
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3">
                      <div className="rounded-lg border border-border bg-surface p-2">
                        <p className="text-[10px] font-black uppercase tracking-wider text-muted-ink">Input</p>
                        <pre className="mt-1 whitespace-pre-wrap font-mono text-xs text-foreground">
                          {stdin || '—'}
                        </pre>
                      </div>
                      <div className="rounded-lg border border-border bg-surface p-2">
                        <p className="text-[10px] font-black uppercase tracking-wider text-muted-ink">Expected</p>
                        <pre className="mt-1 whitespace-pre-wrap font-mono text-xs text-foreground">
                          {expectedStdout || '—'}
                        </pre>
                      </div>
                      <div className="rounded-lg border border-border bg-surface p-2">
                        <p className="text-[10px] font-black uppercase tracking-wider text-muted-ink">Actual Output</p>
                        <pre className="mt-1 whitespace-pre-wrap font-mono text-xs text-foreground">
                          {result ? tc.actualStdout || tc.stderr || '—' : 'Run Execute or Submit to verify'}
                        </pre>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {drawerTab === 'terminal' && (
            <div className="flex h-full min-h-[100px] flex-col justify-between rounded-xl bg-[#17121f] p-3 text-[#f5efff]">
              {error ? (
                <p className="font-mono text-xs text-rose-300">{error}</p>
              ) : result ? (
                <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed">
                  {result.stderr || result.stdout || 'Program finished without output.'}
                </pre>
              ) : (
                <p className="font-mono text-xs text-white/45">
                  Run Execute or Submit to view stdout, stderr, time, and memory metrics.
                </p>
              )}
              {result && (
                <p className="mt-2 border-t border-white/10 pt-2 font-mono text-[10px] text-white/45">
                  {result.executionTimeMs ?? '—'} ms · {result.memoryKb ?? '—'} KB · provider: {result.provider}
                </p>
              )}
            </div>
          )}

          {drawerTab === 'input' && (
            <label className="block">
              <span className="text-[10px] font-black uppercase tracking-wider text-muted-ink">
                Standard Input (stdin)
              </span>
              <textarea
                value={stdin}
                onChange={(e) => setStdin(e.target.value)}
                rows={4}
                placeholder="Provide optional stdin passed to your program…"
                className="mt-1.5 w-full resize-none rounded-xl border border-border bg-background p-2.5 font-mono text-xs outline-none"
              />
            </label>
          )}
        </div>
      </section>
      {resizingDrawer && <div className="fixed inset-0 z-[999] cursor-row-resize" />}
    </div>
  );
}
