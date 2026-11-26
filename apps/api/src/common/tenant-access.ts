import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { WorkspaceRole } from '@mentrily/contracts';
import type { RequestPrincipal } from './api-auth.guard.js';
import { getSupabaseAdminClient } from './supabase-admin.js';

export const AUTHOR_WORKSPACE_ROLES: readonly WorkspaceRole[] = [
  'owner',
  'partner_admin',
  'admin',
  'instructor',
];

export const MANAGER_WORKSPACE_ROLES: readonly WorkspaceRole[] = [
  'owner',
  'partner_admin',
  'admin',
];

export const STAFF_AND_HR_ROLES: readonly WorkspaceRole[] = [
  'owner',
  'partner_admin',
  'admin',
  'instructor',
  'hr_interviewer',
  'proctor',
];

export const ALL_MEMBER_ROLES: readonly WorkspaceRole[] = [
  'owner',
  'partner_admin',
  'admin',
  'instructor',
  'hr_interviewer',
  'proctor',
  'member',
];

/** Synchronously enforces tenant & role bounds when caller JWT carries workspace claims. */
export function assertWorkspaceAccess(
  principal: RequestPrincipal | undefined,
  targetOrganizationId: string,
  allowedRoles: readonly WorkspaceRole[],
): void {
  if (!principal) {
    throw new UnauthorizedException('Authentication required');
  }

  if (principal.role === 'admin' || principal.isDevPreview) {
    return;
  }

  if (!principal.orgId || principal.orgId !== targetOrganizationId) {
    throw new ForbiddenException('Caller does not belong to the target workspace');
  }

  const effectiveRole = (principal.workspaceRole ?? principal.role) as WorkspaceRole | undefined;
  if (!effectiveRole || !allowedRoles.includes(effectiveRole)) {
    throw new ForbiddenException('Insufficient workspace role permissions for this operation');
  }
}

/** Verifies organization membership via JWT claims first, falling back cleanly to Supabase RLS admin lookup. */
export async function verifyWorkspaceAccess(
  principal: RequestPrincipal | undefined,
  targetOrganizationId: string,
  allowedRoles: readonly WorkspaceRole[],
): Promise<void> {
  if (!principal) {
    throw new UnauthorizedException('Authentication required');
  }

  if (principal.role === 'admin' || principal.isDevPreview) {
    return;
  }

  if (principal.orgId) {
    assertWorkspaceAccess(principal, targetOrganizationId, allowedRoles);
    return;
  }

  const admin = getSupabaseAdminClient();
  if (admin) {
    const { data, error } = await admin
      .from('organization_memberships')
      .select('role')
      .eq('organization_id', targetOrganizationId)
      .eq('user_id', principal.sub)
      .maybeSingle();

    const membershipRole = !error ? (data?.role as WorkspaceRole | undefined) : undefined;
    if (membershipRole && allowedRoles.includes(membershipRole)) {
      return;
    }
  }

  throw new ForbiddenException('Caller does not belong to the target workspace');
}

