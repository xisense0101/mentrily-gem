'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CpuIcon } from '@phosphor-icons/react/dist/ssr/Cpu';
import { RocketLaunchIcon } from '@phosphor-icons/react/dist/ssr/RocketLaunch';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { AppIcon } from '@/components/icons/AppIcon';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import { toast } from 'sonner';

interface LabPreset {
  id: string;
  title: string;
  domain: string;
  track: 'cyber_single_vm' | 'ai_gpu' | 'data_notebook' | 'frontend_node';
  requiresGpu: boolean;
  requiresRawSockets: boolean;
  summary: string;
  badges: string[];
}

const PRESETS: LabPreset[] = [
  {
    id: 'cyber-packet-triage',
    title: 'Cyber Defense: Packet Capture & Firewall Triage',
    domain: 'Cybersecurity · E2B Firecracker VM',
    track: 'cyber_single_vm',
    requiresGpu: false,
    requiresRawSockets: true,
    summary: 'Full Linux kernel with tcpdump, nmap, and iptables inside isolated <200ms microVM.',
    badges: ['skill-icons:linux-light', 'skill-icons:docker'],
  },
  {
    id: 'ai-lora-finetuning',
    title: 'AI Engineering: QLoRA Fine-Tuning on NVIDIA T4 GPU',
    domain: 'AI / ML · Modal GPU Sandbox',
    track: 'ai_gpu',
    requiresGpu: true,
    requiresRawSockets: false,
    summary: 'Run PyTorch & Transformer fine-tuning experiments on ephemeral NVIDIA T4–H100 workers.',
    badges: ['skill-icons:pytorch-light', 'skill-icons:python-light'],
  },
  {
    id: 'ds-pyodide-notebook',
    title: 'Data Science: Browser Pyodide Pandas Notebook',
    domain: 'Data Science · JupyterLite WASM ($0 compute)',
    track: 'data_notebook',
    requiresGpu: false,
    requiresRawSockets: false,
    summary: 'Execute Python/Pandas notebooks natively inside browser WebAssembly with postMessage grading.',
    badges: ['skill-icons:python-light'],
  },
  {
    id: 'web-react-container',
    title: 'Frontend Engineering: WebContainers Full-Stack Node',
    domain: 'Software · /lab/web COOP+COEP Isolated Route',
    track: 'frontend_node',
    requiresGpu: false,
    requiresRawSockets: false,
    summary: 'Boot Vite + Node 24 directly in browser memory on dedicated cross-origin isolated route.',
    badges: ['skill-icons:nodejs-light', 'skill-icons:react-light'],
  },
];

interface LaunchResult {
  sandboxId: string;
  status: string;
  runtime: string;
  executionMode: string;
  configured: boolean;
  notes: string;
  launchPath?: string;
}

interface DepotBuildPlan {
  provider: string;
  plan: string;
  configured: boolean;
  target: string;
  dockerfile: string;
  imageTag: string;
  cliCommand: string;
  runnerLabel: string;
  liveApiReachable?: boolean;
  project?: {
    projectId?: string;
    regionId?: string;
    hardware?: string;
    cachePolicy?: { keepGb?: number; keepDays?: number };
  } | null;
  recentBuilds?: Array<Record<string, unknown>>;
}

export function LabsConsole({ organizationId }: { organizationId?: string }) {
  const [selectedId, setSelectedId] = useState(PRESETS[0]!.id);
  const [launching, setLaunching] = useState(false);
  const [launched, setLaunched] = useState<LaunchResult | null>(null);
  const [depotPlan, setDepotPlan] = useState<DepotBuildPlan | null>(null);

  const selected = PRESETS.find((p) => p.id === selectedId) ?? PRESETS[0]!;
  const targetOrgId = organizationId ?? '10000000-0000-4000-8000-000000000001';

  const launchLab = async (preset: LabPreset) => {
    setLaunching(true);
    setSelectedId(preset.id);
    try {
      const res = await authorizedApiFetch('/v1/labs/launch', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: targetOrgId,
          unitId: '20000000-0000-4000-8000-000000000002',
          requirements: {
            track: preset.track,
            requiresGpu: preset.requiresGpu,
            requiresRawSockets: preset.requiresRawSockets,
            requiresMultiNodeNetwork: false,
          },
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as LaunchResult;
      setLaunched(json);
      toast.success(`Resolved runtime "${json.runtime}" (${json.sandboxId})`);
    } catch {
      toast.error('Start apps/api on :4000 to provision interactive lab runtimes.');
    } finally {
      setLaunching(false);
    }
  };

  const inspectDepotTemplate = async (target: 'cyber-lab' | 'ai-gpu-lab') => {
    try {
      const [tmplRes, liveRes] = await Promise.all([
        authorizedApiFetch('/v1/labs/build-template', {
          method: 'POST',
          body: JSON.stringify({ organizationId: targetOrgId, target }),
        }),
        authorizedApiFetch('/v1/labs/depot/builds'),
      ]);
      if (!tmplRes.ok) throw new Error(`HTTP ${tmplRes.status}`);
      const tmplJson = (await tmplRes.json()) as DepotBuildPlan;
      const liveJson = liveRes.ok ? ((await liveRes.json()) as Partial<DepotBuildPlan>) : {};
      setDepotPlan({
        ...tmplJson,
        liveApiReachable: liveJson.liveApiReachable,
        project: liveJson.project,
        recentBuilds: liveJson.recentBuilds,
      });
      toast.success(`Resolved live Depot Startup Bake plan for ${tmplJson.target}`);
    } catch {
      toast.error('Start apps/api on :4000 to inspect Depot Bake build templates.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        {PRESETS.map((preset) => {
          const active = preset.id === selectedId;
          return (
            <article
              key={preset.id}
              className={`mentori-pastel-card flex flex-col justify-between p-5 ${
                active ? 'bg-accent-lavender/85 ring-2 ring-primary/40' : 'bg-accent-peach/65'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-accent-warm">
                    {preset.domain}
                  </span>
                  <span className="flex items-center gap-1.5">
                    {preset.badges.map((b) => (
                      <AppIcon key={b} icon={b} className="size-5" />
                    ))}
                  </span>
                </div>
                <h2 className="mt-2 font-display text-xl font-bold">{preset.title}</h2>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-ink">{preset.summary}</p>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-2 font-mono text-[10px] font-semibold text-muted-ink">
                  {preset.requiresGpu && <span className="rounded bg-white/80 px-2 py-0.5">GPU REQUIRED</span>}
                  {preset.requiresRawSockets && <span className="rounded bg-white/80 px-2 py-0.5">RAW SOCKETS</span>}
                  {!preset.requiresGpu && !preset.requiresRawSockets && (
                    <span className="rounded bg-white/80 px-2 py-0.5">$0 WASM EDGE</span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={launching}
                  onClick={() => launchLab(preset)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-xs"
                >
                  <RocketLaunchIcon weight="duotone" className="size-4" /> Launch Runtime
                </button>
              </div>
            </article>
          );
        })}
      </div>

      <section className="glass-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-primary">
            <CpuIcon weight="duotone" className="size-4" /> Provisioned Sandbox Session ({selected.title})
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => inspectDepotTemplate(selected.track === 'ai_gpu' ? 'ai-gpu-lab' : 'cyber-lab')}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-bold hover:bg-surface-muted"
            >
              Depot Bake Template ({selected.track === 'ai_gpu' ? 'ai-gpu-lab' : 'cyber-lab'})
            </button>
            {launched?.launchPath && (
              <Link
                href={launched.launchPath}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-accent-warm px-3 text-xs font-bold text-white"
              >
                Open Isolated /lab/web Sandbox
              </Link>
            )}
          </div>
        </div>

        {depotPlan && (
          <div className="mt-4 space-y-2 rounded-xl border border-border bg-accent-lavender/45 p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
              <span>Depot.dev Startup Plan · {depotPlan.dockerfile}</span>
              <span className="rounded-full bg-surface px-2.5 py-0.5 text-[10px]">
                {depotPlan.liveApiReachable
                  ? `Live API (${depotPlan.project?.regionId ?? 'us-east-1'} · ${depotPlan.project?.hardware ?? '16x32'} · ${depotPlan.project?.cachePolicy?.keepGb ?? 50}GB cache)`
                  : depotPlan.configured
                    ? 'Token Ready'
                    : 'CI/CLI Ready (Tokens unset)'}
              </span>
            </div>
            <code className="block break-all rounded-lg bg-[#22192f] px-3 py-2 font-mono text-[11px] text-[#f6f1fc]">
              {depotPlan.cliCommand}
            </code>
            <div className="text-[11px] text-muted-ink">
              Recent remote Depot builds: {depotPlan.recentBuilds?.length ?? 0} recorded for target registry{' '}
              <span className="font-mono">{depotPlan.imageTag}</span>.
            </div>
          </div>
        )}

        {launched ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-4">
            <div className="rounded-xl bg-surface-muted p-3 text-xs">
              <div className="text-muted-ink">Sandbox ID</div>
              <div className="mt-1 font-mono font-bold text-foreground">{launched.sandboxId}</div>
            </div>
            <div className="rounded-xl bg-surface-muted p-3 text-xs">
              <div className="text-muted-ink">Runtime &amp; Mode</div>
              <div className="mt-1 font-bold text-primary">
                {launched.runtime} ({launched.executionMode})
              </div>
            </div>
            <div className="rounded-xl bg-surface-muted p-3 text-xs">
              <div className="text-muted-ink">Credential Mode</div>
              <div className="mt-1 inline-flex items-center gap-1 font-bold">
                <ShieldCheckIcon weight="duotone" className="size-4 text-primary" /> {launched.status}
              </div>
            </div>
            <div className="rounded-xl bg-surface-muted p-3 text-xs">
              <div className="text-muted-ink">Runtime Topology</div>
              <div className="mt-1 text-[11px] text-foreground">{launched.notes}</div>
            </div>
          </div>
        ) : (
          <p className="mt-4 text-xs text-muted-ink">
            Select any Cyber, AI GPU, or WASM preset above and click Launch Runtime to provision its isolated sandbox
            descriptor from <code className="font-mono">POST /v1/labs/launch</code>.
          </p>
        )}
      </section>
    </div>
  );
}
