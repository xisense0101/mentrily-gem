import { DEFAULT_WORKSPACES, type WorkspaceNavContext } from './workspace-context';

export interface WorkspaceDirectory {
  mode: 'preview' | 'live' | 'unconfigured' | 'unauthenticated';
  workspaces: WorkspaceNavContext[];
}

const WORKSPACE_TYPES = new Set<WorkspaceNavContext['workspaceType']>([
  'personal', 'creator', 'institution', 'partner', 'enterprise',
]);
const WORKSPACE_ROLES = new Set<WorkspaceNavContext['role']>([
  'owner', 'partner_admin', 'admin', 'instructor', 'proctor', 'hr_interviewer', 'member',
]);

/** Maps only the signed-in user's RLS-filtered membership rows to navigation data. */
export function mapMembershipRows(
  rows: unknown,
  seatCountsByOrg?: Readonly<Record<string, number>>,
): WorkspaceNavContext[] {
  if (!Array.isArray(rows)) return [];

  const workspaces: WorkspaceNavContext[] = [];
  const seen = new Set<string>();
  for (const item of rows) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const org = row.organizations;
    if (!org || Array.isArray(org) || typeof org !== 'object') continue;
    const organization = org as Record<string, unknown>;
    if (
      typeof organization.id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(organization.id) ||
      typeof organization.slug !== 'string' ||
      typeof organization.name !== 'string' ||
      typeof organization.workspace_type !== 'string' ||
      !WORKSPACE_TYPES.has(organization.workspace_type as WorkspaceNavContext['workspaceType']) ||
      typeof row.role !== 'string' ||
      !WORKSPACE_ROLES.has(row.role as WorkspaceNavContext['role']) ||
      typeof organization.max_seats !== 'number' ||
      !Number.isSafeInteger(organization.max_seats) ||
      organization.max_seats < 1 ||
      seen.has(organization.slug)
    ) continue;

    seen.add(organization.slug);
    const hydratedCount = seatCountsByOrg?.[organization.id];
    const usedSeats =
      typeof hydratedCount === 'number' && Number.isSafeInteger(hydratedCount) && hydratedCount >= 0
        ? hydratedCount
        : null;

    workspaces.push({
      organizationId: organization.id,
      slug: organization.slug,
      name: organization.name,
      workspaceType: organization.workspace_type as WorkspaceNavContext['workspaceType'],
      role: row.role as WorkspaceNavContext['role'],
      maxSeats: organization.max_seats,
      usedSeats,
      ...(typeof organization.custom_hostname === 'string' && organization.custom_hostname
        ? { customHostname: organization.custom_hostname }
        : {}),
    });
  }

  return workspaces;
}

export function directoryForEnvironment(configured: boolean, production: boolean): WorkspaceDirectory {
  if (configured) return { mode: 'unauthenticated', workspaces: [] };
  if (production) return { mode: 'unconfigured', workspaces: [] };
  return { mode: 'preview', workspaces: DEFAULT_WORKSPACES };
}

export function findAccessibleWorkspace(directory: WorkspaceDirectory, slug: string): WorkspaceNavContext | null {
  return directory.workspaces.find((workspace) => workspace.slug === slug) ?? null;
}

export type WorkspaceArea = 'builder' | 'admin';

export function canAccessWorkspaceArea(workspace: WorkspaceNavContext, area: WorkspaceArea): boolean {
  if (workspace.isPreview) return true;
  if (area === 'admin') return ['owner', 'partner_admin', 'admin'].includes(workspace.role);
  return ['owner', 'partner_admin', 'admin', 'instructor'].includes(workspace.role);
}
