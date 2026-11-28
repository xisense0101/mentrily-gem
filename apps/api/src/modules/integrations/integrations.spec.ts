import { BadRequestException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IS_PUBLIC_KEY } from '../../common/api-auth.guard.js';
import { FlagsService } from '../flags/flags.service.js';
import { IntegrationsController, IntegrationsService } from './integrations.service.js';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';

describe('IntegrationsController & IntegrationsService (Workstream D)', () => {
  let service: IntegrationsService;
  let flags: FlagsService;
  let controller: IntegrationsController;

  beforeEach(() => {
    vi.restoreAllMocks();
    delete process.env.LINEAR_API_KEY;
    delete process.env.SVIX_AUTH_TOKEN;
    delete process.env.NOTION_API_KEY;
    delete process.env.DISCORD_WEBHOOK_URL;
    service = new IntegrationsService();
    flags = new FlagsService();
    controller = new IntegrationsController(service, flags);
  });

  it('enforces STAFF_AND_HR_ROLES on notion/query, discord/alert, flags/evaluate, linear/issues, and connectors/:orgId', async () => {
    const crossTenantPrincipal = { sub: 'u-1', role: 'authenticated', orgId: ORG_A, workspaceRole: 'owner' };
    const memberPrincipal = { sub: 'u-2', role: 'authenticated', orgId: ORG_A, workspaceRole: 'member' };
    const staffPrincipal = { sub: 'u-3', role: 'authenticated', orgId: ORG_A, workspaceRole: 'hr_interviewer' };

    await expect(
      controller.queryNotion({ organizationId: ORG_B, databaseId: 'db_12345678' }, { principal: crossTenantPrincipal }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.queryNotion({ organizationId: ORG_A, databaseId: 'db_12345678' }, { principal: memberPrincipal }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.queryNotion({ organizationId: ORG_A, databaseId: 'db_12345678' }, { principal: staffPrincipal }),
    ).resolves.toEqual({ configured: false, items: [] });

    await expect(
      controller.sendDiscordAlert(
        { organizationId: ORG_A, title: 'Alert', description: 'Test alert' },
        { principal: memberPrincipal },
      ),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.sendDiscordAlert(
        { organizationId: ORG_A, title: 'Alert', description: 'Test alert' },
        { principal: staffPrincipal },
      ),
    ).resolves.toMatchObject({ delivered: false });

    await expect(
      controller.evaluateFlag(
        { organizationId: ORG_B, flagKey: 'demo.flag', defaultValue: true },
        { principal: crossTenantPrincipal },
      ),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.evaluateFlag(
        { organizationId: ORG_A, flagKey: 'demo.flag', defaultValue: true },
        { principal: staffPrincipal },
      ),
    ).resolves.toMatchObject({ flagKey: 'demo.flag', organizationId: ORG_A, value: true });

    await expect(
      controller.listConnectors(ORG_A, { principal: memberPrincipal }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.listConnectors(ORG_A, { principal: staffPrincipal }),
    ).resolves.toMatchObject({ organizationId: ORG_A });

    await expect(
      controller.createLinearIssue(
        { organizationId: ORG_A, teamId: 'ENG', title: 'Test Escalation', description: 'Details' },
        { principal: undefined },
      ),
    ).rejects.toThrow(UnauthorizedException);
    await expect(
      controller.createLinearIssue(
        { organizationId: ORG_A, teamId: 'ENG', title: 'Test Escalation', description: 'Details' },
        { principal: staffPrincipal },
      ),
    ).resolves.toMatchObject({ configured: false, mode: 'preview_simulated' });
  });

  it('enforces MANAGER_WORKSPACE_ROLES on upsertConnector, svix/portal, and outbox/dispatch', async () => {
    const instructorPrincipal = { sub: 'u-4', role: 'authenticated', orgId: ORG_A, workspaceRole: 'instructor' };
    const partnerAdminPrincipal = { sub: 'u-5', role: 'authenticated', orgId: ORG_A, workspaceRole: 'partner_admin' };

    await expect(
      controller.upsertConnector(
        ORG_A,
        { provider: 'linear', externalRef: 'ENG', status: 'connected' },
        { principal: instructorPrincipal },
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      controller.upsertConnector(
        ORG_A,
        { provider: 'linear', externalRef: 'ENG', status: 'connected' },
        { principal: partnerAdminPrincipal },
      ),
    ).resolves.toMatchObject({
      connector: { organizationId: ORG_A, provider: 'linear', externalRef: 'ENG', status: 'connected' },
    });

    await expect(
      controller.createSvixPortal({ organizationId: ORG_A }, { principal: instructorPrincipal }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.createSvixPortal({ organizationId: ORG_A }, { principal: partnerAdminPrincipal }),
    ).resolves.toMatchObject({ configured: false, mode: 'preview_simulated' });

    await expect(
      controller.dispatchOutbox({ organizationId: ORG_A }, { principal: instructorPrincipal }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.dispatchOutbox({ organizationId: ORG_A }, { principal: partnerAdminPrincipal }),
    ).resolves.toMatchObject({ persisted: false, dispatchedCount: 0 });
  });

  it('provides dynamic LTI config, RS256 JWKS, and OIDC login initiation', () => {
    const config = controller.getLtiConfig('mit-cs');
    expect(config.target_link_uri).toMatch(/\/w\/mit-cs$/);
    expect(config.oidc_initiation_url).toMatch(/\/v1\/integrations\/lti\/login$/);
    expect(config.public_jwk_url).toMatch(/\/v1\/integrations\/lti\/jwks$/);

    const jwks = controller.getLtiJwks();
    expect(jwks.keys).toHaveLength(1);
    expect(jwks.keys[0]).toMatchObject({ kty: 'RSA', alg: 'RS256', use: 'sig', kid: 'mentrily-lti-1' });

    expect(() => controller.handleLtiLogin({})).toThrow(BadRequestException);
    const login = controller.handleLtiLogin({
      iss: 'https://canvas.instructure.com',
      login_hint: 'user_42',
      workspaceSlug: 'mit-cs',
    });
    expect(login.oidcStep).toBe('auth_request_prepared');
    expect(login.target_link_uri).toMatch(/\/w\/mit-cs$/);
    expect(login.state).toBeTruthy();
    expect(login.nonce).toBeTruthy();
  });

  it('enforces analytics:read on GET connectors / flags/evaluate and courses:write on integration mutations for API keys', async () => {
    const readKey = {
      principal: { sub: 'k1', role: 'api_key', orgId: ORG_A, workspaceRole: 'api_key', scopes: ['analytics:read'] },
    };
    const writeKey = {
      principal: { sub: 'k2', role: 'api_key', orgId: ORG_A, workspaceRole: 'api_key', scopes: ['courses:write'] },
    };

    await expect(controller.listConnectors(ORG_A, readKey)).resolves.toMatchObject({ organizationId: ORG_A });
    await expect(
      controller.evaluateFlag({ organizationId: ORG_A, flagKey: 'demo.flag', defaultValue: true }, readKey),
    ).resolves.toMatchObject({ flagKey: 'demo.flag', value: true });

    await expect(
      controller.upsertConnector(ORG_A, { provider: 'linear', externalRef: 'ENG', status: 'connected' }, readKey),
    ).rejects.toThrow(ForbiddenException);
    await expect(controller.dispatchOutbox({ organizationId: ORG_A }, readKey)).rejects.toThrow(ForbiddenException);
    await expect(controller.createSvixPortal({ organizationId: ORG_A }, readKey)).rejects.toThrow(ForbiddenException);
    await expect(
      controller.createLinearIssue(
        { organizationId: ORG_A, teamId: 'ENG', title: 'Issue', description: 'Details' },
        readKey,
      ),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.queryNotion({ organizationId: ORG_A, databaseId: 'db_12345678' }, readKey),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.sendDiscordAlert({ organizationId: ORG_A, title: 'Hi', description: 'Body' }, readKey),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.createKomboOrder(
        {
          organizationId: ORG_A,
          assessmentPackageId: 'pkg_1',
          candidateName: 'Ada',
          candidateEmail: 'ada@example.org',
        },
        readKey,
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      controller.upsertConnector(ORG_A, { provider: 'linear', externalRef: 'ENG', status: 'connected' }, writeKey),
    ).resolves.toMatchObject({ connector: { organizationId: ORG_A, provider: 'linear' } });
    await expect(controller.dispatchOutbox({ organizationId: ORG_A }, writeKey)).resolves.toMatchObject({
      dispatchedCount: 0,
    });
  });

  it('validates LTI 1.3 launch callback state, id_token claims, JSON output, and HTML redirect', () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, IntegrationsController.prototype.handleLtiLaunch)).toBe(true);

    expect(() => controller.handleLtiLaunch({})).toThrow(BadRequestException);
    expect(() => controller.handleLtiLaunch({ state: '', id_token: 'a.b.c' })).toThrow(BadRequestException);
    expect(() => controller.handleLtiLaunch({ state: 'state_1', id_token: 'not-a-jwt' })).toThrow(BadRequestException);

    const makeJwt = (payload: Record<string, unknown>) => {
      const h = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
      const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
      return `${h}.${p}.sig_stub`;
    };

    const missingContextToken = makeJwt({
      sub: 'user-lti-1',
      iss: 'https://canvas.instructure.com',
      'https://purl.imsglobal.org/spec/lti/claim/target_link_uri': 'https://mentrily.com/w/mit-cs',
    });
    expect(() =>
      controller.handleLtiLaunch({ state: 'state_1', id_token: missingContextToken }),
    ).toThrow(BadRequestException);

    const expiredToken = makeJwt({
      sub: 'user-lti-1',
      iss: 'https://canvas.instructure.com',
      exp: Math.floor(Date.now() / 1000) - 60,
      'https://purl.imsglobal.org/spec/lti/claim/target_link_uri': 'https://mentrily.com/w/mit-cs',
      'https://purl.imsglobal.org/spec/lti/claim/context': { id: 'ctx-1', title: 'CS 101' },
    });
    expect(() =>
      controller.handleLtiLaunch({ state: 'state_1', id_token: expiredToken }),
    ).toThrow(BadRequestException);

    const validToken = makeJwt({
      sub: 'user-lti-42',
      iss: 'https://canvas.instructure.com',
      exp: Math.floor(Date.now() / 1000) + 300,
      'https://purl.imsglobal.org/spec/lti/claim/target_link_uri': 'https://mentrily.com/w/mit-cs',
      'https://purl.imsglobal.org/spec/lti/claim/context': { id: 'ctx-42', title: 'Distributed Systems 6.824' },
      'https://purl.imsglobal.org/spec/lti/claim/roles': [
        'http://purl.imsglobal.org/vocab/lis/v2/membership#Learner',
      ],
    });

    const jsonResult = controller.handleLtiLaunch(
      { state: 'state_42', id_token: validToken },
      'application/json',
    );
    expect(jsonResult).toEqual({
      launched: true,
      subject: 'user-lti-42',
      targetLinkUri: 'https://mentrily.com/w/mit-cs',
      contextTitle: 'Distributed Systems 6.824',
      roles: ['http://purl.imsglobal.org/vocab/lis/v2/membership#Learner'],
    });

    const mockRes = {
      status: vi.fn(),
      header: vi.fn(),
      send: vi.fn(),
    };
    const htmlResult = controller.handleLtiLaunch(
      { state: 'state_42', id_token: validToken },
      'text/html,application/xhtml+xml',
      mockRes,
    );
    expect(htmlResult).toBeUndefined();
    expect(mockRes.status).toHaveBeenCalledWith(302);
    expect(mockRes.header).toHaveBeenCalledWith('Location', 'https://mentrily.com/w/mit-cs');
    expect(mockRes.send).toHaveBeenCalledWith('');
  });

  it('emits xAPI 1.0.3 statements, exports multi-tenant BI JSON/CSV, pushes Kombo scorecards, and imports Notion units', async () => {
    const writeKey = {
      principal: {
        sub: 'k2',
        role: 'api_key',
        orgId: ORG_A,
        workspaceRole: 'api_key',
        scopes: ['courses:write', 'analytics:read'],
      },
    };

    const xapi = await controller.emitXapiStatement(
      {
        organizationId: ORG_A,
        actorEmail: 'ada@example.org',
        objectId: 'https://mentrily.com/courses/ds-101',
        objectName: 'Distributed Systems 101',
        scoreScaled: 0.95,
      },
      writeKey,
    );
    expect(xapi.emitted).toBe(true);
    expect(xapi.statement.version).toBe('1.0.3');
    expect(xapi.statement.actor.mbox).toBe('mailto:ada@example.org');

    const biCsv = await controller.exportBi(ORG_A, 'csv', writeKey);
    expect(biCsv.format).toBe('csv');
    if ('csv' in biCsv) {
      expect(biCsv.csv).toContain('organizationId');
      expect(biCsv.csv).toContain(ORG_A);
    }

    const kombo = await controller.submitKomboOrderResult(
      'kmb_ord_test_1',
      {
        organizationId: ORG_A,
        status: 'COMPLETED',
        score: 88,
        recommendation: 'strong_hire',
        rubricScores: { problemSolving: 90 },
      },
      writeKey,
    );
    expect(kombo.orderId).toBe('kmb_ord_test_1');
    expect(kombo.mode).toBe('sandbox_simulated');

    const notion = await controller.importNotionCourse(
      {
        organizationId: ORG_A,
        title: 'Async Rust Notes',
        markdown: '## Intro\n\nHello world\n\n```rust\nfn main() {}\n```',
      },
      writeKey,
    );
    expect(notion.imported).toBe(true);
    expect(notion.blockCount).toBe(2);
    expect(notion.blocks[0]).toMatchObject({ type: 'text' });
    expect(notion.blocks[1]).toMatchObject({ type: 'code', language: 'rust' });

    const scorm = await controller.exportScormManifest(ORG_A, 'mit-cs', 'Systems 101', 'course-1', {
      principal: {
        sub: 'k3',
        role: 'api_key',
        orgId: ORG_A,
        workspaceRole: 'api_key',
        scopes: ['courses:read'],
      },
    });
    expect(scorm.filename).toBe('imsmanifest-mit-cs.xml');
    expect(scorm.xml).toContain('<schema>ADL SCORM</schema>');
    expect(scorm.xml).toContain('/w/mit-cs/courses/course-1');

    const roster = await controller.exportOneRoster(ORG_A, writeKey);
    expect(roster.specVersion).toBe('1.1');
    expect(roster.organizationId).toBe(ORG_A);
    expect(Array.isArray(roster.users)).toBe(true);

    const linkedRoles = await controller.syncDiscordLinkedRoles(
      {
        organizationId: ORG_A,
        discordUserId: '9988776655',
        metadata: {
          courses_completed: 3,
          exam_passed: 1,
          proctor_verified: 1,
          cohort_streak: 14,
          mentor_badge: 0,
        },
      },
      writeKey,
    );
    expect(linkedRoles.synced).toBe(true);
    expect(linkedRoles.metadataKeysCount).toBe(5);
  });
});
