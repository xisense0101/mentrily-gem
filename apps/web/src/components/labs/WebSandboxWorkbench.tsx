'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CodeExecutionResult } from '@mentrily/contracts';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowCounterClockwise';
import { CodeIcon } from '@phosphor-icons/react/dist/ssr/Code';
import { PlayIcon } from '@phosphor-icons/react/dist/ssr/Play';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { TerminalWindowIcon } from '@phosphor-icons/react/dist/ssr/TerminalWindow';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import { toast } from 'sonner';

type SandboxTab = 'html' | 'css' | 'js';

interface BrowserConsoleLine {
  id: string;
  level: 'log' | 'info' | 'warn' | 'error';
  text: string;
}

const DEFAULT_HTML = `<div class="card">
  <h2>Mentrily Interactive DOM Sandbox</h2>
  <p id="status">SharedArrayBuffer &amp; DOM Event Loop Ready</p>
  <button id="run-btn" type="button">Test Browser Sandbox</button>
</div>`;

const DEFAULT_CSS = `body {
  margin: 0;
  padding: 20px;
  font-family: system-ui, sans-serif;
  background: #fcfbf8;
  color: #352343;
}
.card {
  border: 1px solid #e5dcf2;
  border-radius: 14px;
  padding: 18px;
  background: #ffffff;
}
#status {
  color: #6f33f0;
  font-weight: 600;
}
button {
  padding: 8px 14px;
  border: 0;
  border-radius: 8px;
  background: #6f33f0;
  color: #fff;
  font-weight: 700;
  cursor: pointer;
}`;

const DEFAULT_JS = `const btn = document.getElementById('run-btn');
const status = document.getElementById('status');
if (btn && status) {
  btn.addEventListener('click', () => {
    const stamp = new Date().toLocaleTimeString();
    status.textContent = 'Event Loop Executed cleanly at ' + stamp;
    console.log('DOM sandbox click verified at', stamp);
  });
}
console.log('Sandbox initialized');`;

const DEFAULT_NODE = `const items = ['COOP: same-origin', 'COEP: require-corp', 'Node 24 Sandbox'];
console.log(JSON.stringify({ isolated: true, capabilities: items }, null, 2));`;

function buildSandboxSrcDoc(html: string, css: string, js: string, channelToken: string): string {
  const safeCss = css.replace(/<\/style/gi, '<\\/style');
  const safeJs = js.replace(/<\/script/gi, '<\\/script');
  const consoleBridge = `<script>
(function(){
  var token = ${JSON.stringify(channelToken)};
  function emit(level, args){
    try {
      var text = Array.prototype.slice.call(args).map(function(a){
        if (typeof a === 'string') return a;
        try { return JSON.stringify(a); } catch(e) { return String(a); }
      }).join(' ');
      window.parent.postMessage({ source: 'mentrily-lab-web', channelToken: token, level: level, text: text }, '*');
    } catch(e) {}
  }
  ['log','info','warn','error'].forEach(function(lvl){
    var orig = console[lvl];
    console[lvl] = function(){ emit(lvl, arguments); if (orig) orig.apply(console, arguments); };
  });
  window.addEventListener('error', function(evt){ emit('error', [evt.message || 'Runtime error']); });
})();
<\/script>`;
  return `<!doctype html><html><head><meta charset="utf-8" /><style>${safeCss}</style>${consoleBridge}</head><body>${html}<script>${safeJs}<\/script></body></html>`;
}

export function WebSandboxWorkbench() {
  const channelToken = useId();
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const [isolated, setIsolated] = useState<boolean | null>(null);
  const [hasSab, setHasSab] = useState<boolean | null>(null);
  const [activeTab, setActiveTab] = useState<SandboxTab>('html');
  const [htmlCode, setHtmlCode] = useState(DEFAULT_HTML);
  const [cssCode, setCssCode] = useState(DEFAULT_CSS);
  const [jsCode, setJsCode] = useState(DEFAULT_JS);
  const [previewKey, setPreviewKey] = useState(0);
  const [browserConsole, setBrowserConsole] = useState<BrowserConsoleLine[]>([]);

  const [nodeCode, setNodeCode] = useState(DEFAULT_NODE);
  const [nodeResult, setNodeResult] = useState<CodeExecutionResult | null>(null);
  const [nodeError, setNodeError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setIsolated(Boolean(window.crossOriginIsolated));
    setHasSab(typeof SharedArrayBuffer !== 'undefined');
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as {
        source?: string;
        channelToken?: string;
        level?: BrowserConsoleLine['level'];
        text?: string;
      } | null;
      if (!data || data.source !== 'mentrily-lab-web' || data.channelToken !== channelToken) return;
      const level: BrowserConsoleLine['level'] =
        data.level === 'warn' || data.level === 'error' || data.level === 'info' ? data.level : 'log';
      setBrowserConsole((prev) => [
        ...prev.slice(-49),
        { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, level, text: String(data.text ?? '') },
      ]);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [channelToken]);

  const srcDoc = useMemo(
    () => buildSandboxSrcDoc(htmlCode, cssCode, jsCode, channelToken),
    [channelToken, cssCode, htmlCode, jsCode],
  );

  const activeSourceValue = activeTab === 'html' ? htmlCode : activeTab === 'css' ? cssCode : jsCode;
  const setActiveSourceValue = (next: string) => {
    if (activeTab === 'html') setHtmlCode(next);
    else if (activeTab === 'css') setCssCode(next);
    else setJsCode(next);
  };

  const resetBrowserSandbox = () => {
    setHtmlCode(DEFAULT_HTML);
    setCssCode(DEFAULT_CSS);
    setJsCode(DEFAULT_JS);
    setBrowserConsole([]);
    setPreviewKey((k) => k + 1);
  };

  const runNodeSnippet = async () => {
    setRunning(true);
    setNodeError(null);
    try {
      const res = await authorizedApiFetch('/v1/code-execution/run', {
        method: 'POST',
        body: JSON.stringify({
          language: 'javascript',
          code: nodeCode,
          timeLimitSeconds: 10,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as CodeExecutionResult;
      setNodeResult(json);
    } catch (cause) {
      setNodeError(
        cause instanceof Error
          ? `${cause.message} — start apps/api on :4000 to execute Node 24 snippets.`
          : 'Start apps/api on :4000 to execute server-side Node 24 verification.',
      );
      toast.info('Start apps/api on :4000 to execute server-side Node 24 verification alongside browser DOM preview.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4 text-xs">
        <div className="flex flex-wrap items-center gap-3 font-bold">
          <ShieldCheckIcon weight="duotone" className="size-5 text-primary" />
          <span>
            Cross-Origin Isolation (<code>window.crossOriginIsolated</code>):{' '}
            <code
              className={`rounded px-2 py-0.5 font-mono ${
                isolated ? 'bg-accent-sage text-foreground' : 'bg-accent-peach text-accent-warm'
              }`}
            >
              {isolated === null ? 'Checking...' : String(isolated)}
            </code>
          </span>
          <span>
            SharedArrayBuffer:{' '}
            <code
              className={`rounded px-2 py-0.5 font-mono ${
                hasSab ? 'bg-accent-sage text-foreground' : 'bg-accent-peach text-accent-warm'
              }`}
            >
              {hasSab === null ? 'Checking...' : hasSab ? 'Available' : 'Unavailable'}
            </code>
          </span>
        </div>
        <span className="font-mono text-[11px] text-muted-ink">
          COOP: same-origin · COEP: require-corp
        </span>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="glass-card flex flex-col p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs font-bold uppercase tracking-wider text-muted-ink">
            <span className="inline-flex items-center gap-1.5">
              <CodeIcon weight="duotone" className="size-4 text-primary" /> Live HTML / CSS / JS Sandbox
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setBrowserConsole([]);
                  setPreviewKey((k) => k + 1);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-accent-lavender px-2.5 py-1 text-[11px] font-bold text-primary"
              >
                <PlayIcon weight="fill" className="size-3" /> Reload Preview
              </button>
              <button
                type="button"
                onClick={resetBrowserSandbox}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] font-bold text-muted-ink hover:text-foreground"
              >
                <ArrowCounterClockwiseIcon className="size-3" /> Reset
              </button>
            </div>
          </div>

          <div className="mb-2 flex gap-1" role="tablist" aria-label="Browser sandbox files">
            {(
              [
                { id: 'html', label: 'index.html' },
                { id: 'css', label: 'styles.css' },
                { id: 'js', label: 'app.js' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                  activeTab === tab.id
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-surface-muted text-muted-ink hover:text-foreground'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <textarea
            aria-label={`${activeTab.toUpperCase()} sandbox code`}
            rows={9}
            value={activeSourceValue}
            onChange={(e) => setActiveSourceValue(e.target.value)}
            className="w-full rounded-xl border border-border bg-[#22192f] p-3 font-mono text-xs leading-relaxed text-[#f6f1fc]"
          />

          <iframe
            key={previewKey}
            ref={iframeRef}
            title="WebContainer Isolated Preview"
            sandbox="allow-scripts"
            srcDoc={srcDoc}
            className="mt-4 h-44 w-full rounded-xl border border-border bg-white"
          />

          <div className="mt-3 overflow-hidden rounded-xl border border-border bg-[#17121f] text-[#f5efff]">
            <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-white/70">
              <span className="inline-flex items-center gap-1.5">
                <TerminalWindowIcon className="size-3.5" /> Browser Console ({browserConsole.length})
              </span>
              {browserConsole.length > 0 && (
                <button
                  type="button"
                  onClick={() => setBrowserConsole([])}
                  className="rounded px-1.5 py-0.5 text-[10px] text-white/60 hover:bg-white/10 hover:text-white"
                >
                  Clear
                </button>
              )}
            </div>
            <div className="max-h-28 overflow-y-auto px-3 py-2 font-mono text-[11px] leading-relaxed">
              {browserConsole.length === 0 ? (
                <span className="text-white/40">console.log() output and errors from the sandbox appear here.</span>
              ) : (
                browserConsole.map((line) => (
                  <div
                    key={line.id}
                    className={
                      line.level === 'error'
                        ? 'text-rose-300'
                        : line.level === 'warn'
                          ? 'text-amber-300'
                          : 'text-[#f5efff]'
                    }
                  >
                    [{line.level}] {line.text}
                  </div>
                ))
              )}
            </div>
          </div>
        </section>

        <section className="glass-card flex flex-col p-5">
          <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-muted-ink">
            <span>Node.js 24 Backend Runner</span>
            <div className="flex items-center gap-2">
              {nodeResult && (
                <button
                  type="button"
                  onClick={() => {
                    setNodeResult(null);
                    setNodeError(null);
                  }}
                  className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] font-bold text-muted-ink hover:text-foreground"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                disabled={running || !nodeCode.trim()}
                onClick={runNodeSnippet}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-bold text-primary-foreground disabled:opacity-50"
              >
                <PlayIcon weight="duotone" className="size-3.5" />
                {running ? 'Running...' : 'Execute Node Snippet'}
              </button>
            </div>
          </div>
          <textarea
            aria-label="Node.js snippet"
            rows={9}
            value={nodeCode}
            onChange={(e) => setNodeCode(e.target.value)}
            className="w-full rounded-xl border border-border bg-[#22192f] p-3 font-mono text-xs leading-relaxed text-[#f6f1fc]"
          />
          <div className="mt-4 flex flex-1 flex-col overflow-hidden rounded-xl border border-border bg-[#17121f] text-[#f5efff]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-3 py-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-white/75">
                <TerminalWindowIcon className="size-3.5" /> Node Console Output
              </span>
              {nodeResult && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                    nodeResult.verdict === 'ACCEPTED'
                      ? 'bg-emerald-400/20 text-emerald-300'
                      : 'bg-rose-400/20 text-rose-300'
                  }`}
                >
                  {nodeResult.provider} · {nodeResult.verdict} (exit {nodeResult.exitCode})
                </span>
              )}
            </div>
            <pre className="flex-1 overflow-y-auto p-3 font-mono text-xs whitespace-pre-wrap">
              {nodeError
                ? nodeError
                : nodeResult
                  ? [nodeResult.stdout, nodeResult.stderr].filter(Boolean).join('\n') || '(no output)'
                  : 'Click Execute Node Snippet to run server-side JavaScript via /v1/code-execution/run.'}
            </pre>
            {nodeResult && (
              <div className="border-t border-white/10 px-3 py-1.5 font-mono text-[10px] text-white/50">
                {nodeResult.executionTimeMs ?? '—'} ms · {nodeResult.memoryKb ?? '—'} KB
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
