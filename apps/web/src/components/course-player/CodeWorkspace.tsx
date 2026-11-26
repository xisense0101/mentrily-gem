'use client';

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  COMPILER_LANGUAGE_CATALOG,
  type CodeExecutionResult,
  type LessonCodeTestCase,
} from '@mentrily/contracts';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowCounterClockwise';
import { ArrowsOutIcon } from '@phosphor-icons/react/dist/ssr/ArrowsOut';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { DownloadSimpleIcon } from '@phosphor-icons/react/dist/ssr/DownloadSimple';
import { PaperPlaneRightIcon } from '@phosphor-icons/react/dist/ssr/PaperPlaneRight';
import { PlayIcon } from '@phosphor-icons/react/dist/ssr/Play';
import { TerminalWindowIcon } from '@phosphor-icons/react/dist/ssr/TerminalWindow';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import { MonacoCodeEditor } from './MonacoCodeEditor';

export interface CodeWorkspaceProps {
  language: string;
  initialCode: string;
  expectedStdout?: string;
  testCases?: LessonCodeTestCase[];
  title?: string;
  onSubmitPassed?: () => void | Promise<void>;
  onAttemptRecorded?: (attempt: { summary: string; passed: boolean; timestamp: string }) => void;
}

type DrawerTab = 'test_cases' | 'terminal' | 'input';

const FILE_EXTENSIONS: Record<string, string> = {
  python: 'py',
  javascript: 'js',
  typescript: 'ts',
  go: 'go',
  rust: 'rs',
  java: 'java',
  cpp: 'cpp',
  sql_sqlite: 'sql',
  sql_postgres: 'sql',
  bash: 'sh',
};

export function CodeWorkspace({
  language,
  initialCode,
  expectedStdout = '',
  testCases: configuredTestCases = [],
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
  const [drawerTab, setDrawerTab] = useState<DrawerTab>(expectedStdout.trim() || configuredTestCases.length > 0 ? 'test_cases' : 'terminal');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [drawerHeight, setDrawerHeight] = useState(215);
  const [resizingDrawer, setResizingDrawer] = useState(false);
  const [selectedTestCase, setSelectedTestCase] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(document.fullscreenElement === containerRef.current);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    setActiveLanguage(language);
    setCode(initialCode);
    setResult(null);
    setError(null);
    setSelectedTestCase(0);
  }, [language, initialCode]);

  useEffect(() => {
    if (!resizingDrawer) return;
    const onMove = (event: PointerEvent) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const nextHeight = Math.max(150, Math.min(rect.height - 180, rect.bottom - event.clientY));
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
    const authoredTestCases = configuredTestCases.length > 0
      ? configuredTestCases
      : expectedStdout.trim()
        ? [{ id: 'legacy-case-1', name: 'Case 1', stdin, expectedStdout, hidden: false, weight: 1 }]
        : [];
    const hasExpected = authoredTestCases.length > 0;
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
                  testCases: authoredTestCases.map(({ name, stdin: caseInput, expectedStdout: expected, hidden, weight }) => ({
                    name,
                    stdin: caseInput,
                    expectedStdout: expected,
                    hidden,
                    weight,
                  })),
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
      setDrawerOpen(true);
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

  const displayTestCases = result?.tests?.length
    ? result.tests
    : configuredTestCases.length > 0
      ? configuredTestCases.map((testCase) => ({
          name: testCase.name,
          passed: false,
          hidden: testCase.hidden,
          actualStdout: '',
          stderr: '',
        }))
      : expectedStdout.trim()
        ? [{ name: 'Case 1', passed: result ? result.verdict === 'ACCEPTED' : false, hidden: false, actualStdout: result?.stdout ?? '', stderr: result?.stderr ?? '' }]
        : [];
  const passedCount = result?.passedCount ?? displayTestCases.filter((t) => t.passed).length;
  const totalCount = result?.totalCount ?? displayTestCases.length;
  const selectedTest = displayTestCases[Math.min(selectedTestCase, Math.max(0, displayTestCases.length - 1))];
  const selectedConfiguredTest = configuredTestCases[Math.min(selectedTestCase, Math.max(0, configuredTestCases.length - 1))];

  const downloadSnapshot = () => {
    const extension = FILE_EXTENSIONS[activeLanguage] ?? 'txt';
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'solution'}.${extension}`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const toggleFullscreen = async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    await containerRef.current?.requestFullscreen();
  };

  return (
    <div ref={containerRef} className="relative flex h-full min-h-0 flex-col bg-surface fullscreen:h-screen fullscreen:w-screen">
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border bg-surface px-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[11px] font-black uppercase tracking-wider text-muted-ink">{title}</span>
          <select
            value={activeLanguage}
            onChange={(e) => setActiveLanguage(e.target.value)}
            aria-label="Programming language"
            className="h-8 rounded-lg border border-border bg-background px-2.5 text-xs font-bold text-foreground outline-none transition focus:border-primary"
          >
            {!hasKnownLang && <option value={activeLanguage}>{activeLanguage}</option>}
            {languageOptions.map(([key, meta]) => (
              <option key={key} value={key}>
                {meta.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={downloadSnapshot}
            aria-label="Download code snapshot"
            title="Download code snapshot"
            className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-surface text-muted-ink transition hover:bg-surface-muted hover:text-foreground active:scale-95"
          >
            <DownloadSimpleIcon className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            aria-label={isFullscreen ? 'Exit fullscreen editor' : 'Open fullscreen editor'}
            title={isFullscreen ? 'Exit fullscreen editor' : 'Open fullscreen editor'}
            className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-surface text-muted-ink transition hover:bg-surface-muted hover:text-foreground active:scale-95"
          >
            <ArrowsOutIcon className="size-3.5" />
          </button>
        </div>
      </div>

      <div className="min-h-[160px] flex-1 overflow-hidden">
        <MonacoCodeEditor
          value={code}
          onChange={setCode}
          language={activeLanguage}
          ariaLabel={`${title} Monaco editor`}
          height="100%"
        />
      </div>

      {drawerOpen && (
        <>
          <div
            role="separator"
            aria-label="Resize terminal and test cases drawer"
            aria-orientation="horizontal"
            aria-valuemin={150}
            aria-valuemax={Math.max(150, (containerRef.current?.clientHeight ?? 560) - 180)}
            aria-valuenow={drawerHeight}
            tabIndex={0}
            onPointerDown={(event: ReactPointerEvent<HTMLDivElement>) => {
              event.preventDefault();
              setResizingDrawer(true);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowUp') setDrawerHeight((h) => Math.min(440, h + 20));
              if (event.key === 'ArrowDown') setDrawerHeight((h) => Math.max(150, h - 20));
            }}
            onDoubleClick={() => setDrawerHeight(215)}
            className="group relative flex h-3 shrink-0 cursor-row-resize touch-none items-center justify-center border-y border-border bg-surface-muted/60 outline-none transition hover:bg-accent-lavender focus:bg-accent-lavender"
          >
            <span className="h-1 w-10 rounded-full bg-muted-ink/25 transition group-hover:bg-primary" />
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
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                    drawerTab === 'test_cases'
                      ? 'border-b-2 border-[#e67e22] bg-surface text-foreground shadow-xs'
                      : 'text-muted-ink hover:text-foreground'
                  }`}
                >
                  Test Cases
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={drawerTab === 'terminal'}
                  onClick={() => setDrawerTab('terminal')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                    drawerTab === 'terminal'
                      ? 'border-b-2 border-[#e67e22] bg-surface text-foreground shadow-xs'
                      : 'text-muted-ink hover:text-foreground'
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
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                    drawerTab === 'input'
                      ? 'border-b-2 border-[#e67e22] bg-surface text-foreground shadow-xs'
                      : 'text-muted-ink hover:text-foreground'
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
                        : 'bg-surface text-muted-ink ring-1 ring-border'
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

            <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
              {drawerTab === 'test_cases' && (
                displayTestCases.length === 0 ? (
                  <p className="p-2 text-xs text-muted-ink">
                    No expected output test case configured. Use Execute or Terminal to inspect stdout.
                  </p>
                ) : (
                  <div className="flex h-full min-h-0 gap-2.5">
                    <div
                      className="flex w-32 shrink-0 flex-col gap-1 overflow-y-auto border-r border-border pr-2 sm:w-40"
                      role="tablist"
                      aria-label="Test cases"
                    >
                      {displayTestCases.map((testCase, index) => (
                        <button
                          key={`${testCase.name}-${index}`}
                          type="button"
                          role="tab"
                          aria-selected={selectedTestCase === index}
                          onClick={() => setSelectedTestCase(index)}
                          className={`flex min-h-8 w-full items-center justify-between gap-1.5 rounded-lg border px-2.5 text-left text-[11px] font-bold transition ${
                            selectedTestCase === index
                              ? 'border-[#f77621]/40 bg-[#fff4ee] text-[#c2540a] shadow-xs'
                              : 'border-border bg-background text-muted-ink hover:text-foreground'
                          }`}
                        >
                          <span className="truncate">
                            {testCase.hidden ? `Hidden ${index + 1}` : testCase.name || `Case ${index + 1}`}
                          </span>
                          <span
                            className={`size-2 shrink-0 rounded-full ${
                              result
                                ? testCase.passed
                                  ? 'bg-emerald-500'
                                  : 'bg-rose-500'
                                : 'bg-muted-ink/30'
                            }`}
                          />
                        </button>
                      ))}
                    </div>

                    {selectedTest && (
                      <div className="min-w-0 flex-1 space-y-2 overflow-y-auto pr-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-black text-foreground">
                            {selectedTest.hidden ? `Hidden test ${selectedTestCase + 1}` : selectedTest.name}
                          </span>
                          {result && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-black uppercase ${
                                selectedTest.passed ? 'bg-emerald-500/15 text-emerald-700' : 'bg-rose-500/15 text-rose-700'
                              }`}
                            >
                              {selectedTest.passed ? 'Passed' : 'Failed'}
                            </span>
                          )}
                        </div>
                        {selectedTest.hidden ? (
                          <div className="rounded-lg border border-dashed border-border bg-surface-muted/40 p-2.5 text-xs text-muted-ink">
                            Hidden test · inputs and expected output stay private. Only its verdict is shown.
                          </div>
                        ) : (
                          <div className="grid gap-1.5">
                            <div className="rounded-lg border border-border bg-background px-2.5 py-1.5">
                              <p className="text-[9px] font-black uppercase tracking-wider text-muted-ink">Input</p>
                              <pre className="mt-0.5 whitespace-pre-wrap font-mono text-[11px] text-foreground">
                                {(selectedConfiguredTest?.stdin ?? stdin) || '—'}
                              </pre>
                            </div>
                            <div className="rounded-lg border border-border bg-background px-2.5 py-1.5">
                              <p className="text-[9px] font-black uppercase tracking-wider text-muted-ink">Expected</p>
                              <pre className="mt-0.5 whitespace-pre-wrap font-mono text-[11px] text-foreground">
                                {(selectedConfiguredTest?.expectedStdout ?? expectedStdout) || '—'}
                              </pre>
                            </div>
                            <div className="rounded-lg border border-border bg-background px-2.5 py-1.5">
                              <p className="text-[9px] font-black uppercase tracking-wider text-muted-ink">Actual Output</p>
                              <pre className="mt-0.5 whitespace-pre-wrap font-mono text-[11px] text-foreground">
                                {result ? selectedTest.actualStdout || selectedTest.stderr || '—' : 'Run Execute or Submit to verify'}
                              </pre>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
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
        </>
      )}

      {/* Bottom Action Bar matching mentrily-test */}
      <div className="flex h-13 shrink-0 items-center justify-between gap-2 border-t border-border bg-surface px-3">
        <button
          type="button"
          onClick={() => setDrawerOpen((o) => !o)}
          aria-expanded={drawerOpen}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-surface-muted/60 px-2.5 text-xs font-bold text-foreground transition hover:bg-surface-muted active:scale-95"
        >
          <TerminalWindowIcon className="size-3.5 text-primary" />
          Terminal
          <span className="text-[10px] text-muted-ink">{drawerOpen ? '▼' : '▲'}</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCode(initialCode);
              setResult(null);
              setError(null);
            }}
            aria-label="Reset code"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-bold text-muted-ink transition hover:bg-surface-muted hover:text-foreground active:scale-95"
          >
            <ArrowCounterClockwiseIcon className="size-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>
          <button
            type="button"
            onClick={() => execute('execute')}
            disabled={runningMode !== null || !code.trim()}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border border-primary/35 bg-accent-lavender px-3.5 text-xs font-black text-primary transition-all duration-150 hover:-translate-y-0.5 hover:bg-accent-lavender/80 active:translate-y-0 active:scale-95 disabled:pointer-events-none disabled:opacity-45 ${
              runningMode === 'execute' ? 'animate-pulse ring-2 ring-primary/30' : ''
            }`}
          >
            <PlayIcon weight="fill" className={`size-3.5 ${runningMode === 'execute' ? 'animate-spin' : ''}`} />
            {runningMode === 'execute' ? 'Executing…' : 'Execute'}
          </button>
          <button
            type="button"
            onClick={() => execute('submit')}
            disabled={runningMode !== null || !code.trim()}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-black text-primary-foreground shadow-sm shadow-primary/25 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md hover:shadow-primary/30 active:translate-y-0 active:scale-95 disabled:pointer-events-none disabled:opacity-45 ${
              runningMode === 'submit' ? 'animate-pulse ring-2 ring-primary/40' : ''
            }`}
          >
            <PaperPlaneRightIcon weight="fill" className={`size-3.5 ${runningMode === 'submit' ? 'translate-x-0.5 -translate-y-0.5 transition-transform' : ''}`} />
            {runningMode === 'submit' ? 'Submitting…' : 'Submit'}
          </button>
        </div>
      </div>
      {resizingDrawer && <div className="fixed inset-0 z-[999] cursor-row-resize" />}
    </div>
  );
}
