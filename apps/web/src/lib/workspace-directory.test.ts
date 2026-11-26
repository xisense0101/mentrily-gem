import { describe, expect, it } from 'vitest';
import {
  canAccessWorkspaceArea,
  directoryForEnvironment,
  findAccessibleWorkspace,
  mapMembershipRows,
} from './workspace-directory';

const ownMembership = {
  role: 'instructor',
  organizations: {
    id: '11111111-1111-4111-8111-111111111111',
    slug: 'creator-academy',
    name: 'Creator Academy',
    workspace_type: 'creator',
    custom_hostname: null,
    max_seats: 25,
  },
};

describe('workspace directory', () => {
  it('maps membership rows without inventing seat usage', () => {
    expect(mapMembershipRows([ownMembership])).toEqual([{
      organizationId: '11111111-1111-4111-8111-111111111111',
      slug: 'creator-academy',
      name: 'Creator Academy',
      workspaceType: 'creator',
      role: 'instructor',
      maxSeats: 25,
      usedSeats: null,
    }]);
  });

  it('only resolves slugs present in the RLS-filtered directory', () => {
    const directory = { mode: 'live' as const, workspaces: mapMembershipRows([ownMembership]) };
    expect(findAccessibleWorkspace(directory, 'creator-academy')?.role).toBe('instructor');
    expect(findAccessibleWorkspace(directory, 'university-alpha')).toBeNull();
    expect(findAccessibleWorkspace(directory, 'other-tenant')).toBeNull();
  });

  it('never falls back to demo tenants when configured or in production', () => {
    expect(directoryForEnvironment(true, false).workspaces).toEqual([]);
    expect(directoryForEnvironment(false, true).workspaces).toEqual([]);
    expect(directoryForEnvironment(false, false).mode).toBe('preview');
  });

  it('drops invalid or duplicate membership results', () => {
    expect(mapMembershipRows([ownMembership, ownMembership, { ...ownMembership, role: 'super-admin' }, null]))
      .toHaveLength(1);
  });

  it('gates builder and admin by organization role while keeping preview routes discoverable', () => {
    const workspace = mapMembershipRows([ownMembership])[0]!;
    expect(canAccessWorkspaceArea(workspace, 'builder')).toBe(true);
    expect(canAccessWorkspaceArea(workspace, 'admin')).toBe(false);
    expect(canAccessWorkspaceArea({ ...workspace, role: 'member' }, 'builder')).toBe(false);
    expect(canAccessWorkspaceArea({ ...workspace, role: 'member' }, 'admin')).toBe(false);
    for (const role of ['owner', 'partner_admin', 'admin'] as const) {
      expect(canAccessWorkspaceArea({ ...workspace, role }, 'admin')).toBe(true);
      expect(canAccessWorkspaceArea({ ...workspace, role }, 'builder')).toBe(true);
    }
    expect(canAccessWorkspaceArea({ ...workspace, isPreview: true, role: 'member' }, 'admin')).toBe(true);
  });
});
