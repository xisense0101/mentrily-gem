import { notFound } from 'next/navigation';
import { VideoCameraIcon } from '@phosphor-icons/react/dist/ssr/VideoCamera';
import { AppShell } from '@/components/shell/AppShell';
import {
  VideoWebinarConsole,
  type PersistedVideoSessionSummary,
} from '@/components/live/VideoWebinarConsole';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import { findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';

export default async function WorkspaceLivePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const directory = await getWorkspaceDirectory();
  const workspace = findAccessibleWorkspace(directory, slug);
  if (!workspace) notFound();

  let initialSessions: PersistedVideoSessionSummary[] = [];
  if (directory.mode === 'live' && workspace.organizationId && getSupabaseConfig()) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data } = await supabase
        .from('live_video_sessions')
        .select('id, room_id, title, mode, stage_engine, broadcast_engine, created_at')
        .eq('organization_id', workspace.organizationId)
        .order('created_at', { ascending: false })
        .limit(10);
      if (Array.isArray(data)) {
        initialSessions = data.map((row) => {
          const r = row as Record<string, unknown>;
          return {
            id: String(r.id),
            roomId: String(r.room_id),
            title: String(r.title),
            mode: String(r.mode),
            stageEngine: String(r.stage_engine),
            broadcastEngine: r.broadcast_engine ? String(r.broadcast_engine) : 'none',
            createdAt: String(r.created_at),
          };
        });
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return (
    <AppShell workspace={workspace} workspaces={directory.workspaces}>
      <div className="space-y-5">
        <div className="glass-card grid gap-6 p-6 md:grid-cols-[1fr_auto] md:items-center">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-peach px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-accent-warm">
              <VideoCameraIcon weight="duotone" className="size-3.5" /> LiveKit Video Panels, Breakouts &amp; 10k Webinars
            </span>
            <h1 className="mt-2.5 font-display text-3xl font-bold">{workspace.name} · Video &amp; Webinars</h1>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-ink">
              Coordinate HR technical interviews with collaborative coding &amp; Excalidraw stages, Cloudflare
              RealtimeKit classroom breakouts, and LiveKit -&gt; Mux LL-HLS 10,000-attendee broadcasts.
            </p>
          </div>
          <EditorialIllustration name="video-call" accent="warm" className="h-36 w-auto shrink-0 sm:h-40" />
        </div>
        <VideoWebinarConsole
          workspaceSlug={workspace.slug}
          organizationId={workspace.organizationId}
          initialSessions={initialSessions}
        />
      </div>
    </AppShell>
  );
}
