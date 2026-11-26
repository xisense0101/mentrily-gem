import { describe, expect, it } from 'vitest';
import { DEFAULT_WORKSPACES, resolveWorkspaceContext } from './workspace-context';

describe('workspace context resolver', () => {
  it('resolves known workspaces and rejects unknown slugs with null', () => {
    const partner = resolveWorkspaceContext('university-alpha');
    expect(partner?.role).toBe('partner_admin');
    expect(partner?.customHostname).toBe('learn.university-alpha.edu');

    expect(resolveWorkspaceContext('unknown-spoof-org')).toBeNull();
    expect(DEFAULT_WORKSPACES.length).toBeGreaterThanOrEqual(4);
  });
});
