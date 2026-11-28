import 'server-only';
import { createSupabaseServerClient, getSupabaseConfig } from './supabase/server';
import {
  directoryForEnvironment,
  mapMembershipRows,
  type WorkspaceDirectory,
} from './workspace-directory';

export async function getWorkspaceDirectory(): Promise<WorkspaceDirectory> {
  if (!getSupabaseConfig()) {
    return directoryForEnvironment(false, process.env.NODE_ENV === 'production');
  }

  const supabase = await createSupabaseServerClient();
  const { data: userData, error: authError } = await supabase.auth.getUser();
  if (authError || !userData.user) {
    return { mode: 'unauthenticated', workspaces: [] };
  }

  const { data, error } = await supabase
    .from('organization_memberships')
    .select('role, organizations!inner(id, slug, name, workspace_type, custom_hostname, max_seats)')
    .eq('user_id', userData.user.id);
  if (error) {
    // A failed RLS/read query must never make the preview workspaces appear.
    throw new Error('Unable to load workspaces');
  }

  const baseWorkspaces = mapMembershipRows(data);
  const orgIds = baseWorkspaces
    .map((ws) => ws.organizationId)
    .filter((id): id is string => Boolean(id));

  if (orgIds.length === 0) {
    return { mode: 'live', workspaces: baseWorkspaces };
  }

  const seatCountsByOrg: Record<string, number> = {};
  const seatCountResults = await Promise.all(
    orgIds.map(async (orgId) => {
      const { count, error: countError } = await supabase
        .from('organization_memberships')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('seat_consumed', true);
      return { orgId, count: !countError && typeof count === 'number' ? count : null };
    }),
  );

  for (const entry of seatCountResults) {
    if (entry.count !== null) {
      seatCountsByOrg[entry.orgId] = entry.count;
    }
  }

  return { mode: 'live', workspaces: mapMembershipRows(data, seatCountsByOrg) };
}
