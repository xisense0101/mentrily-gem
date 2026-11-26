'use client';

import { useEffect, useMemo, useState } from 'react';
import type { LessonBlock } from '@mentrily/contracts';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowCounterClockwise';
import { MonacoCodeEditor } from './MonacoCodeEditor';
import { ResizableLearnerSplit } from './ResizableLearnerSplit';

type WebFileKey = 'html' | 'css' | 'javascript';

const FILE_META: Record<WebFileKey, { label: string; monacoLang: string }> = {
  html: { label: 'index.html', monacoLang: 'html' },
  css: { label: 'index.css', monacoLang: 'css' },
  javascript: { label: 'index.js', monacoLang: 'javascript' },
};

function buildSafeSrcDoc(html: string, css: string, javascript: string): string {
  const safeCss = css.replace(/<\/style/gi, '<\\/style');
  const safeJs = javascript.replace(/<\/script/gi, '<\\/script');
  return `<!doctype html><html><head><meta charset="utf-8" /><style>${safeCss}</style></head><body>${html}<script>${safeJs}<\/script></body></html>`;
}

export function WebWorkspace({
  block,
}: {
  block: Extract<LessonBlock, { type: 'web' }>;
}) {
  const visibleFiles = useMemo(() => {
    const enabled = (['html', 'css', 'javascript'] as const).filter((f) => block.showFiles[f]);
    return enabled.length > 0 ? enabled : (['html', 'css', 'javascript'] as const);
  }, [block.showFiles]);

  const [activeFile, setActiveFile] = useState<WebFileKey>(visibleFiles[0] ?? 'html');
  const [files, setFiles] = useState({
    html: block.html,
    css: block.css,
    javascript: block.javascript,
  });

  useEffect(() => {
    setFiles({ html: block.html, css: block.css, javascript: block.javascript });
    setActiveFile(visibleFiles[0] ?? 'html');
  }, [block.id, block.html, block.css, block.javascript, visibleFiles]);

  const currentFile = visibleFiles.includes(activeFile) ? activeFile : visibleFiles[0] ?? 'html';
  const srcDoc = useMemo(
    () => buildSafeSrcDoc(files.html, files.css, files.javascript),
    [files.html, files.css, files.javascript],
  );

  const editorPane = (
    <div className="flex h-full min-h-[420px] flex-col bg-surface">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-muted/50 px-3 py-2">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Web project files">
          {visibleFiles.map((fileKey) => (
            <button
              key={fileKey}
              type="button"
              role="tab"
              aria-selected={currentFile === fileKey}
              onClick={() => setActiveFile(fileKey)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                currentFile === fileKey
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-ink hover:bg-surface hover:text-foreground'
              }`}
            >
              {FILE_META[fileKey].label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setFiles({ html: block.html, css: block.css, javascript: block.javascript })}
          aria-label="Reset web project files"
          className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-bold text-muted-ink hover:text-foreground"
        >
          <ArrowCounterClockwiseIcon className="size-3.5" />
          Reset
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        <MonacoCodeEditor
          value={files[currentFile]}
          onChange={(nextValue) =>
            setFiles((prev) => ({
              ...prev,
              [currentFile]: nextValue,
            }))
          }
          language={FILE_META[currentFile].monacoLang}
          ariaLabel={`${FILE_META[currentFile].label} editor`}
          height="100%"
        />
      </div>
    </div>
  );

  const previewPane = (
    <div className="flex h-full min-h-[420px] flex-col bg-white">
      <div className="flex items-center justify-between border-b border-border bg-surface-muted/40 px-3 py-2">
        <span className="text-[11px] font-black uppercase tracking-wider text-muted-ink">
          Live Sandboxed Preview
        </span>
        <span className="rounded-full bg-accent-sage px-2.5 py-0.5 text-[10px] font-bold text-foreground">
          sandbox=allow-scripts
        </span>
      </div>
      <iframe
        title="Web project preview"
        sandbox="allow-scripts"
        srcDoc={srcDoc}
        className="min-h-[360px] w-full flex-1 bg-white"
      />
    </div>
  );

  return (
    <ResizableLearnerSplit
      prompt={editorPane}
      workspace={previewPane}
      promptLabel="Code"
      workspaceLabel="Preview"
      initialPromptPercent={52}
    />
  );
}
