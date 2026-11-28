import 'reflect-metadata';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IS_PUBLIC_KEY } from '../../common/api-auth.guard.js';
import * as supabaseAdmin from '../../common/supabase-admin.js';
import { EcosystemController, EcosystemService } from './ecosystem.service.js';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const KEY_ID = '33333333-3333-4333-8333-333333333333';

describe('EcosystemController & EcosystemService (Workstream D)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('requires auth + ALL_MEMBER_ROLES on GET /v1/ecosystem/plugins and enforces MANAGER_WORKSPACE_ROLES on DELETE', async () => {
    const isPublic = Reflect.getMetadata(IS_PUBLIC_KEY, EcosystemController.prototype.listPlugins);
    expect(isPublic).toBeUndefined();

    const controller = new EcosystemController(new EcosystemService());

    await expect(controller.listPlugins(ORG_A, { principal: undefined })).rejects.toThrow(UnauthorizedException);
    await expect(
      controller.listPlugins(ORG_B, {
        principal: { sub: 'u-1', role: 'authenticated', orgId: ORG_A, workspaceRole: 'member' },
      }),
    ).rejects.toThrow(ForbiddenException);

    const listed = await controller.listPlugins(ORG_A, {
      principal: { sub: 'u-1', role: 'authenticated', orgId: ORG_A, workspaceRole: 'member' },
    });
    expect(listed.plugins.length).toBeGreaterThanOrEqual(1);

    await expect(
      controller.uninstallPlugin('acme.canvas-sync', ORG_A, undefined, {
        principal: { sub: 'u-1', role: 'authenticated', orgId: ORG_A, workspaceRole: 'instructor' },
      }),
    ).rejects.toThrow(ForbiddenException);

    const removed = await controller.uninstallPlugin('acme.canvas-sync', ORG_A, undefined, {
      principal: { sub: 'u-2', role: 'authenticated', orgId: ORG_A, workspaceRole: 'admin' },
    });
    expect(removed.uninstalled).toBe(true);
  });

  it('returns revoked: false when DB update matches zero rows and revoked: true when a row is updated', async () => {
    const selectEmpty = vi.fn().mockResolvedValue({ data: [], error: null });
    const selectHit = vi.fn().mockResolvedValue({ data: [{ id: KEY_ID }], error: null });

    const mkSupabase = (selectFn: ReturnType<typeof vi.fn>) =>
      ({
        from: () => ({
          update: () => ({
            eq: () => ({
              eq: () => ({
                is: () => ({
                  select: selectFn,
                }),
              }),
            }),
          }),
        }),
      }) as never;

    const service = new EcosystemService();

    vi.spyOn(supabaseAdmin, 'getSupabaseAdminClient').mockReturnValue(mkSupabase(selectEmpty));
    expect(await service.revokeApiKey(ORG_A, KEY_ID)).toEqual({ revoked: false });

    vi.spyOn(supabaseAdmin, 'getSupabaseAdminClient').mockReturnValue(mkSupabase(selectHit));
    expect(await service.revokeApiKey(ORG_A, KEY_ID)).toEqual({ revoked: true });
  });

  it('rotates a key with a fresh one-time secret and rejects expired in-memory credentials', async () => {
    const service = new EcosystemService();
    const original = service.createScopedApiKey({
      organizationId: ORG_A,
      name: 'Short-lived integration',
      scopes: ['courses:read'],
      expiresInDays: 1,
    });
    expect(original.key.expiresAt).toBeTruthy();
    expect(await service.verifyScopedApiKeyWithDb(original.plaintextKey)).toMatchObject({ valid: true });

    const rotated = await service.rotateApiKey(ORG_A, original.key.id, undefined, 30);
    expect(rotated.rotated).toBe(true);
    if (!rotated.rotated) return;
    expect(rotated.plaintextKey).not.toBe(original.plaintextKey);
    expect(await service.verifyScopedApiKeyWithDb(original.plaintextKey)).toEqual({ valid: false });
    expect(await service.verifyScopedApiKeyWithDb(rotated.plaintextKey)).toMatchObject({ valid: true });

    const expired = service.createScopedApiKey({
      organizationId: ORG_A,
      name: 'Expired integration',
      scopes: ['courses:read'],
      expiresInDays: 1,
    });
    const expiredRecord = (service as unknown as { apiKeys: Array<{ id: string; expiresAt: string }> }).apiKeys.find(
      (entry) => entry.id === expired.key.id,
    );
    if (expiredRecord) expiredRecord.expiresAt = new Date(Date.now() - 1_000).toISOString();
    expect(await service.verifyScopedApiKeyWithDb(expired.plaintextKey)).toEqual({ valid: false });
  });

  it('isolates installed and uninstalled plugins per organizationId', async () => {
    const controller = new EcosystemController(new EcosystemService());
    const adminA = { sub: 'u-a', role: 'authenticated', orgId: ORG_A, workspaceRole: 'admin' };
    const memberB = { sub: 'u-b', role: 'authenticated', orgId: ORG_B, workspaceRole: 'member' };

    await controller.registerPlugin(
      {
        organizationId: ORG_A,
        id: 'acme.quiz-helper',
        name: 'Quiz Helper',
        version: '1.0.0',
        publisher: 'Acme',
        scopes: ['courses:read'],
        uiSlots: [
          {
            slot: 'creator.unit.inspector',
            label: 'Quiz Helper',
            iframeUrl: 'https://plugins.example.com/quiz',
          },
        ],
      },
      { principal: adminA },
    );

    const listA = await controller.listPlugins(ORG_A, { principal: adminA });
    const listB = await controller.listPlugins(ORG_B, { principal: memberB });

    expect(listA.plugins.some((p) => p.id === 'acme.quiz-helper')).toBe(true);
    expect(listB.plugins.some((p) => p.id === 'acme.quiz-helper')).toBe(false);
    expect(listB.plugins.some((p) => p.id === 'acme.canvas-sync')).toBe(true);

    await controller.uninstallPlugin('acme.canvas-sync', ORG_A, undefined, { principal: adminA });

    const listAAfterUninstall = await controller.listPlugins(ORG_A, { principal: adminA });
    const listBAfterUninstall = await controller.listPlugins(ORG_B, { principal: memberB });

    expect(listAAfterUninstall.plugins.some((p) => p.id === 'acme.canvas-sync')).toBe(false);
    expect(listBAfterUninstall.plugins.some((p) => p.id === 'acme.canvas-sync')).toBe(true);
  });

  it('enforces requiredScope on EcosystemController API key and plugin endpoints', async () => {
    const controller = new EcosystemController(new EcosystemService());
    const wrongScope = {
      sub: 'api-key:1',
      role: 'api_key',
      orgId: ORG_A,
      workspaceRole: 'admin',
      scopes: ['courses:read'],
    };
    const analyticsRead = {
      sub: 'api-key:2',
      role: 'api_key',
      orgId: ORG_A,
      workspaceRole: 'admin',
      scopes: ['analytics:read'],
    };
    const coursesWrite = {
      sub: 'api-key:3',
      role: 'api_key',
      orgId: ORG_A,
      workspaceRole: 'admin',
      scopes: ['courses:write'],
    };

    const validManifest = {
      organizationId: ORG_A,
      id: 'acme.scoped-plugin',
      name: 'Scoped Plugin',
      version: '1.0.0',
      publisher: 'Acme',
      scopes: ['courses:read'],
      uiSlots: [
        {
          slot: 'creator.course.sidebar',
          label: 'Scoped Slot',
          iframeUrl: 'https://plugins.example.com/scoped',
        },
      ],
    };

    await expect(controller.listKeys(ORG_A, { principal: wrongScope })).rejects.toThrow(ForbiddenException);
    await expect(controller.listPlugins(ORG_A, { principal: wrongScope })).rejects.toThrow(ForbiddenException);
    await expect(
      controller.createKey({ organizationId: ORG_A, name: 'Test Key', scopes: ['courses:read'] }, { principal: wrongScope }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.revokeKey(KEY_ID, { organizationId: ORG_A }, { principal: wrongScope }),
    ).rejects.toThrow(ForbiddenException);
    await expect(controller.registerPlugin(validManifest, { principal: wrongScope })).rejects.toThrow(ForbiddenException);
    await expect(
      controller.uninstallPlugin('acme.canvas-sync', ORG_A, undefined, { principal: wrongScope }),
    ).rejects.toThrow(ForbiddenException);

    const readKeys = await controller.listKeys(ORG_A, { principal: analyticsRead });
    expect(readKeys.keys).toEqual([]);
    const readPlugins = await controller.listPlugins(ORG_A, { principal: analyticsRead });
    expect(readPlugins.plugins.length).toBeGreaterThanOrEqual(1);
    await expect(
      controller.createKey({ organizationId: ORG_A, name: 'Test Key', scopes: ['courses:read'] }, { principal: analyticsRead }),
    ).rejects.toThrow(ForbiddenException);
    await expect(controller.registerPlugin(validManifest, { principal: analyticsRead })).rejects.toThrow(
      ForbiddenException,
    );

    const created = await controller.createKey(
      { organizationId: ORG_A, name: 'Writer Key', scopes: ['analytics:read'] },
      { principal: coursesWrite },
    );
    expect(created.key.organizationId).toBe(ORG_A);
    const revoked = await controller.revokeKey(created.key.id, { organizationId: ORG_A }, { principal: coursesWrite });
    expect(revoked.revoked).toBe(true);

    const registered = await controller.registerPlugin(validManifest, { principal: coursesWrite });
    expect(registered.registered).toBe(true);
    const uninstalled = await controller.uninstallPlugin('acme.scoped-plugin', ORG_A, undefined, {
      principal: coursesWrite,
    });
    expect(uninstalled.uninstalled).toBe(true);
  });
});
