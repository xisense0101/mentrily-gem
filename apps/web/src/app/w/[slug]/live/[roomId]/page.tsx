import { notFound } from 'next/navigation';
import { AppShell } from '@/components/shell/AppShell';
import { LiveRoomStage, type LiveSessionDetail } from '@/components/live/LiveRoomStage';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import { canAccessWorkspaceArea, findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';

const ROOM_ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,64}$/;

export const dynamic = 'force-dynamic';

export default async function WorkspaceLiveRoomPage({
  params,
}: {
  params: Promise<{ slug: string; roomId: string }>;
}) {
  const { slug, roomId } = await params;
  if (!ROOM_ID_PATTERN.test(roomId)) {
    notFound();
  }

  const directory = await getWorkspaceDirectory();
  const workspace = findAccessibleWorkspace(directory, slug);
  if (!workspace) {
    notFound();
  }

  let initialSession: LiveSessionDetail | null = null;
  if (directory.mode === 'live' && workspace.organizationId && getSupabaseConfig()) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data } = await supabase
        .from('live_video_sessions')
        .select('id, organization_id, room_id, title, mode, stage_engine, broadcast_engine, playback_url, status')
        .eq('organization_id', workspace.organizationId)
        .eq('room_id', roomId)
        .maybeSingle();

      if (data && typeof data === 'object') {
        const r = data as Record<string, unknown>;
        const mode =
          r.mode === 'hr_interview' || r.mode === 'cohort_breakout' || r.mode === 'webinar_10k'
            ? r.mode
            : 'hr_interview';
        initialSession = {
          id: typeof r.id === 'string' ? r.id : undefined,
          organization_id: typeof r.organization_id === 'string' ? r.organization_id : undefined,
          room_id: typeof r.room_id === 'string' ? r.room_id : roomId,
          title: typeof r.title === 'string' ? r.title : roomId,
          mode,
          stage_engine: typeof r.stage_engine === 'string' ? r.stage_engine : 'livekit_webrtc',
          broadcast_engine: typeof r.broadcast_engine === 'string' ? r.broadcast_engine : 'none',
          playback_url: typeof r.playback_url === 'string' ? r.playback_url : null,
          status: typeof r.status === 'string' ? r.status : 'ready',
        };
      }
    } catch {
      // Non-fatal fallback to client room fetch
    }
  }

  const canHost = canAccessWorkspaceArea(workspace, 'builder') || workspace.role === 'hr_interviewer';

  return (
    <AppShell workspace={workspace} workspaces={directory.workspaces}>
      <LiveRoomStage
        workspaceSlug={workspace.slug}
        organizationId={workspace.organizationId}
        roomId={roomId}
        initialSession={initialSession}
        canHost={canHost}
      />
    </AppShell>
  );
}
