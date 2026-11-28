'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowsClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowsClockwise';
import { CpuIcon } from '@phosphor-icons/react/dist/ssr/Cpu';
import { RocketLaunchIcon } from '@phosphor-icons/react/dist/ssr/RocketLaunch';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { StopCircleIcon } from '@phosphor-icons/react/dist/ssr/StopCircle';
import { AppIcon } from '@/components/icons/AppIcon';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import { toast } from 'sonner';

export interface PersistedLabSession {
  id: string;
  provider: string;
  presetId: string;
  sandboxId: string;
  status: string;
  launchPath?: string | null;
  createdAt: string;
  unitId?: string | null;
}

const PRESET_ALIASES: Record<string, string> = {
  'cyber-network-triage': 'cyber-packet-triage',
  'ai-gpu-finetune': 'ai-lora-finetuning',
};

function resolvePresetId(rawPreset: string | undefined): string | null {
  if (!rawPreset) return null;
  const normalized = PRESET_ALIASES[rawPreset] ?? rawPreset;
  return PRESETS.some((p) => p.id === normalized) ? normalized : null;
}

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
  sessionId?: string;
  persisted?: boolean;
  sandboxId: string;
  presetId?: string;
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

export function LabsConsole({
  organizationId,
  initialPreset,
  initialSessions = [],
}: {
  organizationId?: string;
  initialPreset?: string;
  initialSessions?: PersistedLabSession[];
}) {
  const [selectedId, setSelectedId] = useState(() => resolvePresetId(initialPreset) ?? PRESETS[0]!.id);
  const [launching, setLaunching] = useState(false);
  const [launched, setLaunched] = useState<LaunchResult | null>(null);
  const [depotPlan, setDepotPlan] = useState<DepotBuildPlan | null>(null);
  const [sessions, setSessions] = useState<PersistedLabSession[]>(initialSessions);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [terminatingId, setTerminatingId] = useState<string | null>(null);

  const selected = PRESETS.find((p) => p.id === selectedId) ?? PRESETS[0]!;
  const targetOrgId = organizationId ?? '10000000-0000-4000-8000-000000000001';

  useEffect(() => {
    const queryPreset =
      initialPreset ??
      (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('preset') ?? undefined : undefined);
    const matched = resolvePresetId(queryPreset);
    if (matched) {
      setSelectedId(matched);
    }
  }, [initialPreset]);

  const refreshSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const res = await authorizedApiFetch(`/v1/labs/sessions/${encodeURIComponent(targetOrgId)}`);
      if (!res.ok) return;
      const data = (await res.json()) as { persisted?: boolean; sessions?: PersistedLabSession[] };
      if (Array.isArray(data.sessions) && (data.persisted || data.sessions.length > 0)) {
        setSessions(data.sessions);
      }
    } catch {
      // Preserve initial server-loaded sessions when API is offline
    } finally {
      setLoadingSessions(false);
    }
  }, [targetOrgId]);

  useEffect(() => {
    void refreshSessions();
  }, [refreshSessions]);

  const launchLab = async (preset: LabPreset) => {
    setLaunching(true);
    setSelectedId(preset.id);
    try {
      const res = await authorizedApiFetch('/v1/labs/launch', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: targetOrgId,
          presetId: preset.id,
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
      if (json.sessionId) {
        const now = new Date().toISOString();
        setSessions((prev) => [
          {
            id: json.sessionId!,
            provider: json.runtime,
            presetId: json.presetId ?? preset.id,
            sandboxId: json.sandboxId,
            status: json.status === 'provisioned' ? 'ready' : json.status,
            launchPath: json.launchPath ?? null,
            createdAt: now,
          },
          ...prev.filter((item) => item.id !== json.sessionId),
        ]);
      }
      void refreshSessions();
      toast.success(`Resolved runtime "${json.runtime}" (${json.sandboxId})`);
    } catch {
      toast.error('Start apps/api on :4000 to provision interactive lab runtimes.');
    } finally {
      setLaunching(false);
    }
  };

  const terminateSession = async (sessionId: string) => {
    setTerminatingId(sessionId);
    try {
      const res = await authorizedApiFetch(`/v1/labs/sessions/${encodeURIComponent(sessionId)}/terminate`, {
        method: 'POST',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setSessions((prev) =>
        prev.map((item) => (item.id === sessionId ? { ...item, status: 'terminated' } : item)),
      );
      toast.success('Lab session terminated.');
    } catch {
      toast.error('Unable to terminate lab session.');
    } finally {
      setTerminatingId(null);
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

      <section className="glass-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div className="text-xs font-bold uppercase tracking-wider text-primary">
            Persisted Lab Sessions ({sessions.length})
          </div>
          <button
            type="button"
            disabled={loadingSessions}
            onClick={() => void refreshSessions()}
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-bold hover:bg-surface-muted disabled:opacity-60"
          >
            <ArrowsClockwiseIcon className="size-3.5" />
            {loadingSessions ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
        {sessions.length === 0 ? (
          <p className="mt-4 text-xs text-muted-ink">
            No lab sessions recorded yet for this workspace. Launch any preset above to persist a session.
          </p>
        ) : (
          <div className="mt-4 space-y-2.5">
            {sessions.map((item) => {
              const isTerminated = item.status === 'terminated';
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-muted/60 px-4 py-3 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-foreground">{item.presetId}</span>
                      <span className="rounded-full bg-accent-lavender px-2 py-0.5 font-mono text-[10px] font-bold text-primary">
                        {item.provider}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          isTerminated
                            ? 'bg-surface text-muted-ink'
                            : 'bg-accent-sage text-foreground'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-muted-ink">
                      Sandbox: {item.sandboxId} · {new Date(item.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {item.launchPath && !isTerminated && (
                      <Link
                        href={item.launchPath}
                        className="rounded-lg bg-accent-warm px-2.5 py-1.5 text-[11px] font-bold text-white"
                      >
                        Open {item.launchPath}
                      </Link>
                    )}
                    <button
                      type="button"
                      disabled={isTerminated || terminatingId === item.id}
                      onClick={() => void terminateSession(item.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:bg-accent-peach disabled:opacity-45"
                    >
                      <StopCircleIcon weight="duotone" className="size-3.5 text-accent-warm" />
                      {terminatingId === item.id ? 'Terminating…' : isTerminated ? 'Terminated' : 'Terminate'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
