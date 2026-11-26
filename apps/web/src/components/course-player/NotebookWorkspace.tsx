'use client';

import { useEffect, useState } from 'react';
import type { CodeExecutionResult, LessonBlock } from '@mentrily/contracts';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowCounterClockwise';
import { PaperPlaneRightIcon } from '@phosphor-icons/react/dist/ssr/PaperPlaneRight';
import { PlayIcon } from '@phosphor-icons/react/dist/ssr/Play';
import { TerminalWindowIcon } from '@phosphor-icons/react/dist/ssr/TerminalWindow';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import { MonacoCodeEditor } from './MonacoCodeEditor';
import { ResizableLearnerSplit } from './ResizableLearnerSplit';

export function NotebookWorkspace({
  block,
  onSubmitPassed,
  onAttemptRecorded,
}: {
  block: Extract<LessonBlock, { type: 'notebook' }>;
  onSubmitPassed?: () => void | Promise<void>;
  onAttemptRecorded?: (attempt: { summary: string; passed: boolean; timestamp: string }) => void;
}) {
  const [code, setCode] = useState(block.starterPython);
  const [result, setResult] = useState<CodeExecutionResult | null>(null);
  const [runningMode, setRunningMode] = useState<'execute' | 'submit' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setCode(block.starterPython);
    setResult(null);
    setError(null);
  }, [block.id, block.starterPython]);

  const runNotebook = async (mode: 'execute' | 'submit') => {
    setRunningMode(mode);
    setError(null);
    try {
      const response = await authorizedApiFetch('/v1/code-execution/run', {
        method: 'POST',
        body: JSON.stringify({
          language: 'python',
          code,
          timeLimitSeconds: 10,
        }),
      });
      if (!response.ok) {
        throw new Error(`Execution service returned HTTP ${response.status}`);
      }
      const data = (await response.json()) as CodeExecutionResult;
      setResult(data);
      const passed = data.verdict === 'ACCEPTED';
      onAttemptRecorded?.({
        summary: `Notebook ${mode === 'submit' ? 'Submit' : 'Execute'} · ${data.verdict.replaceAll('_', ' ')}`,
        passed,
        timestamp: new Date().toLocaleTimeString(),
      });
      if (mode === 'submit' && passed) {
        await onSubmitPassed?.();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Python notebook execution service unavailable.');
    } finally {
      setRunningMode(null);
    }
  };

  const editorPane = (
    <div className="flex h-full min-h-[460px] flex-col bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-xs font-black text-foreground">Python Notebook Cell</p>
          {block.objective && <p className="truncate text-[11px] text-muted-ink">{block.objective}</p>}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCode(block.starterPython);
              setResult(null);
              setError(null);
            }}
            aria-label="Reset notebook code"
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-bold text-muted-ink hover:text-foreground"
          >
            <ArrowCounterClockwiseIcon className="size-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={() => runNotebook('execute')}
            disabled={runningMode !== null || !code.trim()}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-primary/30 bg-accent-lavender px-3 text-xs font-black text-primary disabled:opacity-45"
          >
            <PlayIcon weight="fill" className="size-3.5" />
            {runningMode === 'execute' ? 'Executing…' : 'Execute'}
          </button>
          <button
            type="button"
            onClick={() => runNotebook('submit')}
            disabled={runningMode !== null || !code.trim()}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-black text-primary-foreground disabled:opacity-45"
          >
            <PaperPlaneRightIcon weight="fill" className="size-3.5" />
            {runningMode === 'submit' ? 'Submitting…' : 'Submit'}
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        <MonacoCodeEditor
          value={code}
          onChange={setCode}
          language="python"
          ariaLabel="Python notebook Monaco editor"
          height="100%"
        />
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
              result.verdict === 'ACCEPTED' ? 'bg-emerald-400/20 text-emerald-300' : 'bg-rose-400/20 text-rose-300'
            }`}
          >
            {result.verdict.replaceAll('_', ' ')}
          </span>
        )}
      </div>
      <div className="flex-1 overflow-y-auto p-4 font-mono text-xs leading-relaxed">
        {error ? (
          <p className="text-rose-300">{error}</p>
        ) : result ? (
          <pre className="whitespace-pre-wrap">{result.stderr || result.stdout || 'Cell executed without output.'}</pre>
        ) : (
          <p className="text-white/45">Click Execute or Submit to run this Python cell.</p>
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
