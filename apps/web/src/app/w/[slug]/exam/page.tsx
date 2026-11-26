import { notFound } from 'next/navigation';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { AppShell } from '@/components/shell/AppShell';
import {
  ProctoringSandboxWorkspace,
  type PersistedAuditRow,
  type PersistedProctoringSession,
} from '@/components/proctoring/ProctoringSandboxWorkspace';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import { AppIcon } from '@/components/icons/AppIcon';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import { findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';

export default async function WorkspaceExamPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const directory = await getWorkspaceDirectory();
  const workspace = findAccessibleWorkspace(directory, slug);
  if (!workspace) notFound();

  let userId: string | undefined;
  let initialSession: PersistedProctoringSession | null = null;
  let initialAuditEvents: PersistedAuditRow[] = [];

  if (directory.mode === 'live' && workspace.organizationId && getSupabaseConfig()) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data: userData } = await supabase.auth.getUser();
      userId = userData.user?.id;

      if (userId) {
        const { data: sessRows } = await supabase
          .from('proctoring_sessions')
          .select('id, assessment_id, status, warning_count, started_at')
          .eq('organization_id', workspace.organizationId)
          .eq('user_id', userId)
          .order('started_at', { ascending: false })
          .limit(1);

        if (Array.isArray(sessRows) && sessRows[0]) {
          const s = sessRows[0] as Record<string, unknown>;
          initialSession = {
            id: String(s.id),
            assessmentId: String(s.assessment_id),
            status: String(s.status),
            warningCount: Number(s.warning_count ?? 0),
          };
          const { data: eventRows } = await supabase
            .from('proctoring_events')
            .select('id, signal_source, event_type, severity, created_at')
            .eq('session_id', initialSession.id)
            .order('created_at', { ascending: false })
            .limit(12);
          if (Array.isArray(eventRows)) {
            initialAuditEvents = eventRows.map((row) => {
              const r = row as Record<string, unknown>;
              return {
                id: String(r.id),
                signalSource: String(r.signal_source),
                eventType: String(r.event_type),
                severity: String(r.severity),
                createdAt: String(r.created_at),
              };
            });
          }
        }
      }
    } catch {
      // Non-fatal fallback to interactive exam console without blocking render
    }
  }

  return (
    <AppShell workspace={workspace} workspaces={directory.workspaces}>
      <div className="space-y-5">
        <div className="glass-card grid gap-6 p-6 md:grid-cols-[1fr_auto] md:items-center">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-peach px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-accent-warm">
              <ShieldCheckIcon weight="duotone" className="size-3.5" /> Hybrid Realtime Proctoring &amp; Code Room
            </span>
            <h1 className="mt-2.5 font-display text-3xl font-bold">{workspace.name} · Assessment Room</h1>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-ink">
              Streams @skilliq/proctoring-sdk, clipboard guards, and staggered vision/audio events over Supabase
              Realtime Broadcast + Presence (hub-and-spoke channels) with automatic Go WebSocket backup failover and
              Postgres audit logs.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {['skill-icons:python-light', 'skill-icons:nodejs-light', 'skill-icons:golang', 'skill-icons:postgresql-light'].map(
                (badge) => (
                  <AppIcon key={badge} icon={badge} className="size-6" />
                ),
              )}
            </div>
          </div>
          <EditorialIllustration name="online-test" accent="warm" className="h-36 w-auto shrink-0 sm:h-40" />
        </div>
        <ProctoringSandboxWorkspace
          workspaceSlug={workspace.slug}
          organizationId={workspace.organizationId}
          userId={userId}
          userRole={workspace.role}
          isLiveWorkspace={directory.mode === 'live'}
          initialSession={initialSession}
          initialAuditEvents={initialAuditEvents}
        />
      </div>
    </AppShell>
  );
}
