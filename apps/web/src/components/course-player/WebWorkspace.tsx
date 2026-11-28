'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { LessonBlock } from '@mentrily/contracts';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowCounterClockwise';
import { TerminalWindowIcon } from '@phosphor-icons/react/dist/ssr/TerminalWindow';
import { MonacoCodeEditor } from './MonacoCodeEditor';
import { ResizableLearnerSplit } from './ResizableLearnerSplit';

type WebFileKey = 'html' | 'css' | 'javascript';

interface ConsoleEntry {
  id: string;
  level: 'log' | 'info' | 'warn' | 'error';
  text: string;
}

const FILE_META: Record<WebFileKey, { label: string; monacoLang: string }> = {
  html: { label: 'index.html', monacoLang: 'html' },
  css: { label: 'index.css', monacoLang: 'css' },
  javascript: { label: 'index.js', monacoLang: 'javascript' },
};

function buildSafeSrcDoc(html: string, css: string, javascript: string, channelToken: string): string {
  const safeCss = css.replace(/<\/style/gi, '<\\/style');
  const safeJs = javascript.replace(/<\/script/gi, '<\\/script');
  const consoleBridge = `<script>
(function(){
  var token = ${JSON.stringify(channelToken)};
  function emit(level, args){
    try {
      var text = Array.prototype.slice.call(args).map(function(a){
        if (typeof a === 'string') return a;
        try { return JSON.stringify(a); } catch(e) { return String(a); }
      }).join(' ');
      window.parent.postMessage({ source: 'mentrily-web-sandbox', channelToken: token, level: level, text: text }, '*');
    } catch(e) {}
  }
  ['log','info','warn','error'].forEach(function(lvl){
    var orig = console[lvl];
    console[lvl] = function(){ emit(lvl, arguments); if (orig) orig.apply(console, arguments); };
  });
  window.addEventListener('error', function(evt){ emit('error', [evt.message || 'Script error']); });
})();
<\/script>`;
  return `<!doctype html><html><head><meta charset="utf-8" /><style>${safeCss}</style>${consoleBridge}</head><body>${html}<script>${safeJs}<\/script></body></html>`;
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

  const channelToken = useId();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [activeFile, setActiveFile] = useState<WebFileKey>(visibleFiles[0] ?? 'html');
  const [files, setFiles] = useState({
    html: block.html,
    css: block.css,
    javascript: block.javascript,
  });
  const [consoleLogs, setConsoleLogs] = useState<ConsoleEntry[]>([]);

  useEffect(() => {
    setFiles({ html: block.html, css: block.css, javascript: block.javascript });
    setActiveFile(visibleFiles[0] ?? 'html');
    setConsoleLogs([]);
  }, [block.id, block.html, block.css, block.javascript, visibleFiles]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as {
        source?: string;
        channelToken?: string;
        level?: ConsoleEntry['level'];
        text?: string;
      } | null;
      if (!data || data.source !== 'mentrily-web-sandbox' || data.channelToken !== channelToken) return;
      const level: ConsoleEntry['level'] =
        data.level === 'warn' || data.level === 'error' || data.level === 'info' ? data.level : 'log';
      setConsoleLogs((prev) => [
        ...prev.slice(-49),
        { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, level, text: String(data.text ?? '') },
      ]);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [channelToken]);

  const currentFile = visibleFiles.includes(activeFile) ? activeFile : visibleFiles[0] ?? 'html';
  const srcDoc = useMemo(
    () => buildSafeSrcDoc(files.html, files.css, files.javascript, channelToken),
    [channelToken, files.html, files.css, files.javascript],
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
          onClick={() => {
            setFiles({ html: block.html, css: block.css, javascript: block.javascript });
            setConsoleLogs([]);
          }}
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
        ref={iframeRef}
        title="Web project preview"
        sandbox="allow-scripts"
        srcDoc={srcDoc}
        className="min-h-[260px] w-full flex-1 bg-white"
      />
      <div className="border-t border-border bg-[#17121f] text-[#f5efff]">
        <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-white/70">
          <span className="inline-flex items-center gap-1.5">
            <TerminalWindowIcon className="size-3.5" />
            Console ({consoleLogs.length})
          </span>
          {consoleLogs.length > 0 && (
            <button
              type="button"
              onClick={() => setConsoleLogs([])}
              className="rounded px-1.5 py-0.5 text-[10px] text-white/60 hover:bg-white/10 hover:text-white"
            >
              Clear
            </button>
          )}
        </div>
        <div className="max-h-28 overflow-y-auto px-3 py-2 font-mono text-[11px] leading-relaxed">
          {consoleLogs.length === 0 ? (
            <span className="text-white/40">console.log() output and runtime errors appear here.</span>
          ) : (
            consoleLogs.map((entry) => (
              <div
                key={entry.id}
                className={
                  entry.level === 'error'
                    ? 'text-rose-300'
                    : entry.level === 'warn'
                      ? 'text-amber-300'
                      : 'text-[#f5efff]'
                }
              >
                [{entry.level}] {entry.text}
              </div>
            ))
          )}
        </div>
      </div>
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
