import { notFound } from 'next/navigation';
import { TerminalWindowIcon } from '@phosphor-icons/react/dist/ssr/TerminalWindow';
import { AppShell } from '@/components/shell/AppShell';
import { LabsConsole, type PersistedLabSession } from '@/components/labs/LabsConsole';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import { findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';

export default async function WorkspaceLabsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ preset?: string }>;
}) {
  const { slug } = await params;
  const resolvedSearch = searchParams ? await searchParams : {};
  const directory = await getWorkspaceDirectory();
  const workspace = findAccessibleWorkspace(directory, slug);
  if (!workspace) notFound();

  let initialSessions: PersistedLabSession[] = [];
  if (directory.mode === 'live' && workspace.organizationId && getSupabaseConfig()) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data: rows } = await supabase
        .from('lab_sessions')
        .select('id, provider, preset_id, sandbox_id, status, launch_path, created_at, unit_id')
        .eq('organization_id', workspace.organizationId)
        .order('created_at', { ascending: false })
        .limit(20);
      if (Array.isArray(rows)) {
        initialSessions = rows.map((row) => {
          const r = row as Record<string, unknown>;
          return {
            id: String(r.id),
            provider: String(r.provider),
            presetId: String(r.preset_id),
            sandboxId: String(r.sandbox_id),
            status: String(r.status),
            launchPath: typeof r.launch_path === 'string' ? r.launch_path : null,
            createdAt: String(r.created_at),
            unitId: typeof r.unit_id === 'string' ? r.unit_id : null,
          };
        });
      }
    } catch {
      // Non-fatal fallback to client API fetch
    }
  }

  return (
    <AppShell workspace={workspace} workspaces={directory.workspaces}>
      <div className="space-y-5">
        <div className="glass-card grid gap-6 p-6 md:grid-cols-[1fr_auto] md:items-center">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-lavender px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-primary">
              <TerminalWindowIcon weight="duotone" className="size-3.5" /> Interactive Cyber, AI GPU &amp; WASM Labs
            </span>
            <h1 className="mt-2.5 font-display text-3xl font-bold">{workspace.name} · Interactive Lab Switcher</h1>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-ink">
              Automatically routes workloads across E2B Firecracker VMs (raw sockets &amp; cyber defense), Modal NVIDIA
              GPUs (PyTorch fine-tuning), JupyterLite Pyodide WASM notebooks, and /lab/web WebContainers.
            </p>
          </div>
          <EditorialIllustration name="server-cluster" accent="primary" className="h-36 w-auto shrink-0 sm:h-40" />
        </div>
        <LabsConsole
          organizationId={workspace.organizationId}
          initialPreset={typeof resolvedSearch.preset === 'string' ? resolvedSearch.preset : undefined}
          initialSessions={initialSessions}
        />
      </div>
    </AppShell>
  );
}
