import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { verifyBearerJwt } from '../../common/api-auth.guard.js';
import { ProctoringController, ProctoringPolicyService } from './proctoring.service.js';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = 'bbbbbbbb-0000-4000-8000-000000000001';

describe('ProctoringController scope enforcement', () => {
  it('enforces proctoring:write, analytics:read, and courses:read/proctoring:write scopes across endpoints', async () => {
    const controller = new ProctoringController(new ProctoringPolicyService());

    const analyticsKey = {
      principal: { sub: 'k1', role: 'api_key', orgId: ORG_A, workspaceRole: 'api_key', scopes: ['analytics:read'] },
    };
    const coursesReadKey = {
      principal: { sub: 'k2', role: 'api_key', orgId: ORG_A, workspaceRole: 'api_key', scopes: ['courses:read'] },
    };
    const proctorWriteKey = {
      principal: { sub: 'k3', role: 'api_key', orgId: ORG_A, workspaceRole: 'api_key', scopes: ['proctoring:write'] },
    };

    // events, verify-seb, terminate require proctoring:write
    await expect(
      controller.recordEvent(
        {
          tier: 'BASIC_EVENT_MONITORING',
          event: {
            sessionId: SESSION_ID,
            signalSource: 'SKILIQ_SDK',
            eventType: 'EXIT_FULLSCREEN',
            severity: 'warning',
            metadata: {},
          },
        },
        analyticsKey,
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(() =>
      controller.verifySeb(
        { requestUrl: 'https://app.mentrily.com/w/acme/exam', providedHashHex: '0'.repeat(64) },
        analyticsKey,
      ),
    ).toThrow(ForbiddenException);

    await expect(controller.terminateSession(SESSION_ID, {}, analyticsKey)).rejects.toThrow(ForbiddenException);

    const okEvent = await controller.recordEvent(
      {
        tier: 'BASIC_EVENT_MONITORING',
        skipPersist: true,
        event: {
          sessionId: SESSION_ID,
          signalSource: 'SKILIQ_SDK',
          eventType: 'EXIT_FULLSCREEN',
          severity: 'warning',
          metadata: {},
        },
      },
      proctorWriteKey,
    );
    expect(okEvent.accepted).toBe(true);
    expect(
      controller.verifySeb(
        { requestUrl: 'https://app.mentrily.com/w/acme/exam', providedHashHex: '0'.repeat(64) },
        proctorWriteKey,
      ),
    ).toEqual({ configured: false, verified: false });

    // sessions and audit require analytics:read
    await expect(controller.listSessions(ORG_A, proctorWriteKey)).rejects.toThrow(ForbiddenException);
    await expect(controller.auditSession(ORG_A, SESSION_ID, proctorWriteKey)).rejects.toThrow(ForbiddenException);

    await expect(controller.listSessions(ORG_A, analyticsKey)).resolves.toMatchObject({ sessions: [] });
    await expect(controller.auditSession(ORG_A, SESSION_ID, analyticsKey)).resolves.toMatchObject({ events: [] });

    // tickets: member allows courses:read or proctoring:write; proctor requires proctoring:write
    await expect(
      controller.createTicket({ principal: analyticsKey.principal }, { sessionId: SESSION_ID, role: 'member' }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.createTicket(
        { principal: coursesReadKey.principal },
        { sessionId: SESSION_ID, organizationId: ORG_A, role: 'proctor' },
      ),
    ).rejects.toThrow(ForbiddenException);

    const memberTicket = await controller.createTicket(
      { principal: coursesReadKey.principal },
      { sessionId: SESSION_ID, organizationId: ORG_A, role: 'member' },
    );
    expect(verifyBearerJwt(memberTicket.token, 'dev-proctoring-secret-change-me')?.role).toBe('member');

    const proctorTicket = await controller.createTicket(
      { principal: proctorWriteKey.principal },
      { sessionId: SESSION_ID, organizationId: ORG_A, role: 'proctor' },
    );
    expect(verifyBearerJwt(proctorTicket.token, 'dev-proctoring-secret-change-me')?.role).toBe('proctor');
  });
});
