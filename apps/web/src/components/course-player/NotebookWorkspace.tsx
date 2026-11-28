'use client';

import { useEffect, useMemo, useState } from 'react';
import type { CodeExecutionResult, LessonBlock } from '@mentrily/contracts';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowCounterClockwise';
import { PaperPlaneRightIcon } from '@phosphor-icons/react/dist/ssr/PaperPlaneRight';
import { PlayIcon } from '@phosphor-icons/react/dist/ssr/Play';
import { PlusIcon } from '@phosphor-icons/react/dist/ssr/Plus';
import { TerminalWindowIcon } from '@phosphor-icons/react/dist/ssr/TerminalWindow';
import { TrashIcon } from '@phosphor-icons/react/dist/ssr/Trash';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import { MonacoCodeEditor } from './MonacoCodeEditor';
import { ResizableLearnerSplit } from './ResizableLearnerSplit';

const CELL_BOUNDARY = '__MENTRILY_CELL_BOUNDARY__';

interface NotebookCell {
  id: string;
  code: string;
  output?: string;
}

function parseInitialCells(starterPython: string): NotebookCell[] {
  const parts = starterPython
    .split(/^#\s*%%.*$/m)
    .map((chunk) => chunk.trim())
    .filter((chunk, index, arr) => chunk.length > 0 || (index === 0 && arr.length === 1));
  const rawCells = parts.length > 0 ? parts : [starterPython];
  return rawCells.map((code, idx) => ({ id: `cell-${idx + 1}`, code }));
}

function extractExpectedOutput(starterPython: string, propExpected?: string): string | null {
  if (propExpected && propExpected.trim()) return propExpected.trim();
  const match = /^#\s*expected:\s*(.+)$/im.exec(starterPython);
  return match?.[1]?.trim() || null;
}

export function evaluateNotebookSubmission(
  result: Pick<CodeExecutionResult, 'verdict' | 'exitCode' | 'stdout'>,
  expectedOutput?: string | null,
): { passed: boolean; reason?: string } {
  if (result.verdict !== 'ACCEPTED' || result.exitCode !== 0) {
    return {
      passed: false,
      reason: `Execution failed with ${result.verdict.replaceAll('_', ' ')} (exit code ${result.exitCode}).`,
    };
  }
  const actual = result.stdout.trim();
  if (expectedOutput && expectedOutput.trim()) {
    const expected = expectedOutput.trim();
    if (actual !== expected) {
      return {
        passed: false,
        reason: `Expected output "${expected}" but got "${actual || '(empty)'}".`,
      };
    }
    return { passed: true };
  }
  if (!actual) {
    return {
      passed: false,
      reason: 'Submission requires non-empty printed output with exit code 0.',
    };
  }
  return { passed: true };
}

function buildCombinedScript(cells: NotebookCell[]): string {
  if (cells.length <= 1) return cells[0]?.code ?? '';
  return cells.map((cell) => cell.code).join(`\nprint(${JSON.stringify(CELL_BOUNDARY)})\n`);
}

function splitCellOutputs(stdout: string, cellCount: number): string[] {
  if (cellCount <= 1) return [stdout];
  const segments = stdout.split(CELL_BOUNDARY).map((segment) => segment.replace(/^\r?\n|\r?\n$/g, ''));
  return Array.from({ length: cellCount }, (_, idx) => segments[idx] ?? '');
}

export function NotebookWorkspace({
  block,
  expectedStdout,
  onSubmitPassed,
  onAttemptRecorded,
}: {
  block: Extract<LessonBlock, { type: 'notebook' }>;
  expectedStdout?: string;
  onSubmitPassed?: () => void | Promise<void>;
  onAttemptRecorded?: (attempt: { summary: string; passed: boolean; timestamp: string }) => void;
}) {
  const [cells, setCells] = useState<NotebookCell[]>(() => parseInitialCells(block.starterPython));
  const [result, setResult] = useState<CodeExecutionResult | null>(null);
  const [runningMode, setRunningMode] = useState<'execute' | 'submit' | string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [assertionMessage, setAssertionMessage] = useState<string | null>(null);

  const expectedOutput = useMemo(
    () => extractExpectedOutput(block.starterPython, expectedStdout),
    [block.starterPython, expectedStdout],
  );

  useEffect(() => {
    setCells(parseInitialCells(block.starterPython));
    setResult(null);
    setError(null);
    setAssertionMessage(null);
  }, [block.id, block.starterPython]);

  const hasRunnableCode = cells.some((cell) => cell.code.trim().length > 0);

  const runCells = async (mode: 'execute' | 'submit' | 'cell', upToIndex?: number) => {
    const targetCells = typeof upToIndex === 'number' ? cells.slice(0, upToIndex + 1) : cells;
    if (!targetCells.some((c) => c.code.trim().length > 0)) return;

    setRunningMode(mode === 'cell' && typeof upToIndex === 'number' ? `cell-${upToIndex}` : mode);
    setError(null);
    setAssertionMessage(null);

    try {
      const response = await authorizedApiFetch('/v1/code-execution/run', {
        method: 'POST',
        body: JSON.stringify({
          language: 'python',
          code: buildCombinedScript(targetCells),
          timeLimitSeconds: 10,
        }),
      });
      if (!response.ok) {
        throw new Error(`Execution service returned HTTP ${response.status}`);
      }
      const data = (await response.json()) as CodeExecutionResult;
      const cellOutputs = splitCellOutputs(data.stdout, targetCells.length);
      const cleanedStdout = cellOutputs.filter(Boolean).join('\n');
      const normalizedResult: CodeExecutionResult = { ...data, stdout: cleanedStdout };

      setCells((prev) =>
        prev.map((cell, idx) => (idx < targetCells.length ? { ...cell, output: cellOutputs[idx] ?? '' } : cell)),
      );
      setResult(normalizedResult);

      const assertion = evaluateNotebookSubmission(normalizedResult, expectedOutput);
      if (mode === 'submit' && !assertion.passed && assertion.reason) {
        setAssertionMessage(assertion.reason);
      }

      if (mode === 'execute' || mode === 'submit') {
        onAttemptRecorded?.({
          summary: `Notebook ${mode === 'submit' ? 'Submit' : 'Run All'} (${targetCells.length} cell${targetCells.length > 1 ? 's' : ''}) · ${data.verdict.replaceAll('_', ' ')}`,
          passed: assertion.passed,
          timestamp: new Date().toLocaleTimeString(),
        });
      }
      if (mode === 'submit' && assertion.passed) {
        await onSubmitPassed?.();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Python notebook execution service unavailable.');
    } finally {
      setRunningMode(null);
    }
  };

  const addCell = () => {
    setCells((prev) => [...prev, { id: `cell-${Date.now().toString(36)}`, code: '' }]);
  };

  const removeCell = (cellId: string) => {
    setCells((prev) => (prev.length > 1 ? prev.filter((cell) => cell.id !== cellId) : prev));
  };

  const editorPane = (
    <div className="flex h-full min-h-[460px] flex-col bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-xs font-black text-foreground">Python Notebook ({cells.length} cell{cells.length > 1 ? 's' : ''})</p>
          {block.objective && <p className="truncate text-[11px] text-muted-ink">{block.objective}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={addCell}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-border bg-surface px-2.5 text-xs font-bold text-foreground hover:border-primary"
          >
            <PlusIcon className="size-3.5" />
            Add Cell
          </button>
          <button
            type="button"
            onClick={() => {
              setCells(parseInitialCells(block.starterPython));
              setResult(null);
              setError(null);
              setAssertionMessage(null);
            }}
            aria-label="Reset notebook code"
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-bold text-muted-ink hover:text-foreground"
          >
            <ArrowCounterClockwiseIcon className="size-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={() => runCells('execute')}
            disabled={runningMode !== null || !hasRunnableCode}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-primary/30 bg-accent-lavender px-3 text-xs font-black text-primary disabled:opacity-45"
          >
            <PlayIcon weight="fill" className="size-3.5" />
            {runningMode === 'execute' ? 'Executing…' : 'Run All'}
          </button>
          <button
            type="button"
            onClick={() => runCells('submit')}
            disabled={runningMode !== null || !hasRunnableCode}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-black text-primary-foreground disabled:opacity-45"
          >
            <PaperPlaneRightIcon weight="fill" className="size-3.5" />
            {runningMode === 'submit' ? 'Submitting…' : 'Submit'}
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {cells.map((cell, index) => (
          <div key={cell.id} className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="flex items-center justify-between border-b border-border bg-surface-muted/50 px-3 py-1.5 text-[11px]">
              <span className="font-mono font-bold text-muted-ink">In [{index + 1}]</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={runningMode !== null || !cell.code.trim()}
                  onClick={() => runCells('cell', index)}
                  className="inline-flex items-center gap-1 rounded-md bg-accent-lavender px-2 py-0.5 font-bold text-primary disabled:opacity-45"
                >
                  <PlayIcon weight="fill" className="size-3" />
                  {runningMode === `cell-${index}` ? 'Running…' : 'Run Cell'}
                </button>
                {cells.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Remove cell ${index + 1}`}
                    onClick={() => removeCell(cell.id)}
                    className="rounded-md p-1 text-muted-ink hover:bg-surface hover:text-rose-600"
                  >
                    <TrashIcon className="size-3.5" />
                  </button>
                )}
              </div>
            </div>
            <MonacoCodeEditor
              value={cell.code}
              onChange={(nextValue) =>
                setCells((prev) => prev.map((c) => (c.id === cell.id ? { ...c, code: nextValue } : c)))
              }
              language="python"
              ariaLabel={`Python notebook cell ${index + 1}`}
              height={cells.length === 1 ? '320px' : '180px'}
            />
            {cell.output !== undefined && cell.output.trim().length > 0 && (
              <pre className="border-t border-border bg-[#17121f] px-3 py-2 font-mono text-[11px] whitespace-pre-wrap text-[#f5efff]">
                {cell.output}
              </pre>
            )}
          </div>
        ))}
      </div>
    </div>
  );

  const outputPane = (
    <div className="flex h-full min-h-[460px] flex-col bg-[#17121f] text-[#f5efff]" aria-live="polite">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <span className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-wider text-white/75">
          <TerminalWindowIcon className="size-4" />
          Notebook Output
        </span>
        {result && (
          <span
            className={`rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase ${
              result.verdict === 'ACCEPTED' && result.exitCode === 0 && !assertionMessage
                ? 'bg-emerald-400/20 text-emerald-300'
                : 'bg-rose-400/20 text-rose-300'
            }`}
          >
            {result.verdict.replaceAll('_', ' ')} (exit {result.exitCode})
          </span>
        )}
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-4 font-mono text-xs leading-relaxed">
        {expectedOutput && (
          <div className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-[11px] text-white/75">
            Expected output: <span className="font-bold text-white">{expectedOutput}</span>
          </div>
        )}
        {assertionMessage && (
          <div className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-xs text-amber-200">
            {assertionMessage}
          </div>
        )}
        {error ? (
          <p className="text-rose-300">{error}</p>
        ) : result ? (
          <pre className="whitespace-pre-wrap">{result.stderr || result.stdout || 'Cell executed without output.'}</pre>
        ) : (
          <p className="text-white/45">Click Run Cell, Run All, or Submit to execute Python cells.</p>
        )}
      </div>
      {result && (
        <div className="border-t border-white/10 px-4 py-2 font-mono text-[10px] text-white/45">
          {result.executionTimeMs ?? '—'} ms · {result.memoryKb ?? '—'} KB
        </div>
      )}
    </div>
  );

  return (
    <ResizableLearnerSplit
      prompt={editorPane}
      workspace={outputPane}
      promptLabel="Notebook"
      workspaceLabel="Output"
      initialPromptPercent={56}
    />
  );
}
