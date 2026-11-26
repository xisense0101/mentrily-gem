'use client';

import { useEffect, useState } from 'react';
import { CodeIcon } from '@phosphor-icons/react/dist/ssr/Code';
import { PlayIcon } from '@phosphor-icons/react/dist/ssr/Play';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import { toast } from 'sonner';

const DEFAULT_HTML = `<!doctype html>
<html>
  <body style="font-family:system-ui;padding:20px;background:#fcfbf8;color:#352343">
    <h2 style="margin:0 0 8px">Mentrily Interactive DOM Sandbox</h2>
    <p id="status" style="margin:0 0 12px;color:#6f33f0;font-weight:600">SharedArrayBuffer Ready Check</p>
    <button onclick="document.getElementById('status').textContent='Event Loop Executed cleanly at ' + new Date().toLocaleTimeString()" style="padding:8px 14px;border:0;border-radius:8px;background:#6f33f0;color:#fff;font-weight:700;cursor:pointer">
      Test Browser Sandbox
    </button>
  </body>
</html>`;

const DEFAULT_NODE = `const items = ['COOP: same-origin', 'COEP: require-corp', 'Node Sandbox'];
console.log(JSON.stringify({ isolated: true, capabilities: items }));`;

export function WebSandboxWorkbench() {
  const [isolated, setIsolated] = useState<boolean | null>(null);
  const [htmlCode, setHtmlCode] = useState(DEFAULT_HTML);
  const [nodeCode, setNodeCode] = useState(DEFAULT_NODE);
  const [nodeOutput, setNodeOutput] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    setIsolated(typeof window !== 'undefined' ? window.crossOriginIsolated : null);
  }, []);

  const runNodeSnippet = async () => {
    setRunning(true);
    try {
      const res = await authorizedApiFetch('/v1/code-execution/run', {
        method: 'POST',
        body: JSON.stringify({
          language: 'javascript',
          code: nodeCode,
          timeLimitSeconds: 10,
          providerOverride: 'onlinecompiler',
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { stdout?: string; stderr?: string; verdict?: string; provider?: string };
      setNodeOutput(`[${json.provider ?? 'sandbox'} · ${json.verdict ?? 'OK'}]\n${json.stdout || json.stderr || ''}`);
    } catch {
      toast.info('Start apps/api on :4000 to execute server-side Node 24 verification alongside browser DOM preview.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4 text-xs">
        <div className="flex items-center gap-2 font-bold">
          <ShieldCheckIcon weight="duotone" className="size-5 text-primary" />
          <span>
            Cross-Origin Isolation (`window.crossOriginIsolated`):{' '}
            <code className="rounded bg-accent-lavender px-2 py-0.5 font-mono text-primary">
              {isolated === null ? 'Checking...' : String(isolated)}
            </code>
          </span>
        </div>
        <span className="font-mono text-[11px] text-muted-ink">
          COOP: same-origin · COEP: require-corp
        </span>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="glass-card p-5">
          <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-muted-ink">
            <span className="inline-flex items-center gap-1.5">
              <CodeIcon weight="duotone" className="size-4 text-primary" /> Live HTML/JS Sandbox Source
            </span>
            <span>iframe sandbox=allow-scripts</span>
          </div>
          <textarea
            aria-label="HTML and JavaScript sandbox code"
            rows={10}
            value={htmlCode}
            onChange={(e) => setHtmlCode(e.target.value)}
            className="w-full rounded-xl border border-border bg-[#22192f] p-3 font-mono text-xs leading-relaxed text-[#f6f1fc]"
          />
          <iframe
            title="WebContainer Isolated Preview"
            sandbox="allow-scripts"
            srcDoc={htmlCode}
            className="mt-4 h-44 w-full rounded-xl border border-border bg-white"
          />
        </section>

        <section className="glass-card flex flex-col p-5">
          <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-muted-ink">
            <span>Node.js 24 Backend Runner</span>
            <button
              type="button"
              disabled={running}
              onClick={runNodeSnippet}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-bold text-primary-foreground"
            >
              <PlayIcon weight="duotone" className="size-3.5" />
              {running ? 'Running...' : 'Execute Node Snippet'}
            </button>
          </div>
          <textarea
            aria-label="Node.js snippet"
            rows={8}
            value={nodeCode}
            onChange={(e) => setNodeCode(e.target.value)}
            className="w-full rounded-xl border border-border bg-[#22192f] p-3 font-mono text-xs leading-relaxed text-[#f6f1fc]"
          />
          <pre className="mt-4 flex-1 rounded-xl border border-border bg-surface-muted p-3 font-mono text-xs whitespace-pre-wrap">
            {nodeOutput ?? 'Click Execute Node Snippet to run server-side JavaScript via /v1/code-execution/run.'}
          </pre>
        </section>
      </div>
    </div>
  );
}
