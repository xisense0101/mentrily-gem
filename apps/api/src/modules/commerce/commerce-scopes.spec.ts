import { ForbiddenException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommerceController, CommerceService } from './commerce.service.js';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const COURSE_A = '22222222-2222-4222-8222-222222222221';

describe('CommerceController scope enforcement', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('enforces courses:read on GET video/sessions and courses:write on video/plan, room token, and checkout', async () => {
    const controller = new CommerceController(new CommerceService());

    const readKey = {
      principal: { sub: 'k1', role: 'api_key', orgId: ORG_A, workspaceRole: 'api_key', scopes: ['courses:read'] },
    };
    const writeKey = {
      principal: { sub: 'k2', role: 'api_key', orgId: ORG_A, workspaceRole: 'api_key', scopes: ['courses:write'] },
    };
    const analyticsKey = {
      principal: { sub: 'k3', role: 'api_key', orgId: ORG_A, workspaceRole: 'api_key', scopes: ['analytics:read'] },
    };

    await expect(controller.listVideoSessions(ORG_A, analyticsKey)).rejects.toThrow(ForbiddenException);
    await expect(controller.listVideoSessions(ORG_A, readKey)).resolves.toMatchObject({ sessions: [] });

    await expect(
      controller.planVideo(
        { organizationId: ORG_A, mode: 'cohort_breakout', title: 'Lab Room', roomId: 'lab-room-1' },
        readKey,
      ),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.mintRoomToken('lab-room-1', { organizationId: ORG_A }, readKey),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.checkoutMarketplace({ courseIds: [COURSE_A], confirmSandbox: true }, readKey),
    ).rejects.toThrow(ForbiddenException);

    const planned = await controller.planVideo(
      { organizationId: ORG_A, mode: 'cohort_breakout', title: 'Lab Room', roomId: 'lab-room-1' },
      writeKey,
    );
    expect(planned.stageEngine).toBe('livekit_webrtc');

    const minted = await controller.mintRoomToken('lab-room-1', { organizationId: ORG_A }, writeKey);
    expect(minted.roomId).toBe('lab-room-1');
  });
});
