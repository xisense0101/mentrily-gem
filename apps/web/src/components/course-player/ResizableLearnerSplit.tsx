'use client';

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';

interface ResizableLearnerSplitProps {
  prompt: ReactNode;
  workspace: ReactNode;
  promptLabel?: string;
  workspaceLabel?: string;
  initialPromptPercent?: number;
}

const MIN_PANE_PX = 300;

export function ResizableLearnerSplit({
  prompt,
  workspace,
  promptLabel = 'Question',
  workspaceLabel = 'Workspace',
  initialPromptPercent = 42,
}: ResizableLearnerSplitProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [promptPercent, setPromptPercent] = useState(initialPromptPercent);
  const [resizing, setResizing] = useState(false);
  const [mobilePane, setMobilePane] = useState<'prompt' | 'workspace'>('prompt');

  useEffect(() => {
    setPromptPercent(initialPromptPercent);
  }, [initialPromptPercent]);

  const resizeFromClientX = (clientX: number) => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect || rect.width < MIN_PANE_PX * 2) return;
    const minPercent = (MIN_PANE_PX / rect.width) * 100;
    const next = ((clientX - rect.left) / rect.width) * 100;
    setPromptPercent(Math.max(minPercent, Math.min(100 - minPercent, next)));
  };

  useEffect(() => {
    if (!resizing) return;
    const onMove = (event: PointerEvent) => resizeFromClientX(event.clientX);
    const onUp = () => setResizing(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [resizing]);

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    setResizing(true);
    resizeFromClientX(event.clientX);
  };

  return (
    <div ref={rootRef} className="relative flex h-full min-h-[620px] w-full flex-col overflow-hidden bg-surface md:flex-row">
      <div className="grid h-12 shrink-0 grid-cols-2 border-b border-border bg-surface-muted/60 p-1 md:hidden" role="tablist" aria-label="Unit panes">
        <button type="button" role="tab" aria-selected={mobilePane === 'prompt'} onClick={() => setMobilePane('prompt')} className={`rounded-lg text-[10px] font-black uppercase tracking-[.12em] ${mobilePane === 'prompt' ? 'bg-surface text-primary shadow-sm' : 'text-muted-ink'}`}>{promptLabel}</button>
        <button type="button" role="tab" aria-selected={mobilePane === 'workspace'} onClick={() => setMobilePane('workspace')} className={`rounded-lg text-[10px] font-black uppercase tracking-[.12em] ${mobilePane === 'workspace' ? 'bg-surface text-primary shadow-sm' : 'text-muted-ink'}`}>{workspaceLabel}</button>
      </div>

      <section className={`${mobilePane === 'prompt' ? 'flex' : 'hidden'} min-h-0 flex-1 flex-col overflow-hidden md:flex md:flex-none md:[width:var(--prompt-width)]`} style={{ '--prompt-width': `${promptPercent}%` } as CSSProperties} aria-label={promptLabel}>{prompt}</section>

      <div role="separator" aria-label="Resize question and workspace" aria-orientation="vertical" aria-valuemin={25} aria-valuemax={75} aria-valuenow={Math.round(promptPercent)} tabIndex={0} onPointerDown={startResize} onKeyDown={(event) => { if (event.key === 'ArrowLeft') setPromptPercent((value) => Math.max(25, value - 2)); if (event.key === 'ArrowRight') setPromptPercent((value) => Math.min(75, value + 2)); }} className="group absolute inset-y-0 z-30 hidden w-5 -translate-x-1/2 cursor-col-resize touch-none place-items-center outline-none md:grid" style={{ left: `${promptPercent}%` }}><span className={`h-full w-px transition-colors ${resizing ? 'bg-primary' : 'bg-border group-hover:bg-primary group-focus:bg-primary'}`} /><span className="absolute grid h-14 w-4 place-items-center rounded-full border border-border bg-surface shadow-sm"><span className="h-6 w-0.5 rounded-full bg-muted-ink/35" /></span></div>

      <section className={`${mobilePane === 'workspace' ? 'flex' : 'hidden'} min-h-0 flex-1 flex-col overflow-hidden md:flex md:flex-none md:[width:var(--workspace-width)]`} style={{ '--workspace-width': `${100 - promptPercent}%` } as CSSProperties} aria-label={workspaceLabel}>{workspace}</section>
      {resizing && <div className="fixed inset-0 z-[999] hidden cursor-col-resize md:block" />}
    </div>
  );
}
