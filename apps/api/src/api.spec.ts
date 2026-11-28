import { createHmac } from 'node:crypto';
import {
  BadRequestException,
  type ExecutionContext,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ApiAuthGuard, verifyBearerJwt } from './common/api-auth.guard.js';
import * as supabaseAdmin from './common/supabase-admin.js';
import { CodeExecutionService } from './modules/code-execution/code-execution.service.js';
import { OnlineCompilerCodeExecutionProvider } from './modules/code-execution/providers/onlinecompiler.provider.js';
import { Judge0CodeExecutionProvider } from './modules/code-execution/providers/judge0.provider.js';
import { PistonCodeExecutionProvider } from './modules/code-execution/providers/piston.provider.js';
import { FixtureCodeExecutionProvider } from './modules/code-execution/providers/fixture.provider.js';
import { LabsController, LabsService } from './modules/labs/labs.service.js';
import { ProctoringController, ProctoringPolicyService } from './modules/proctoring/proctoring.service.js';
import { AiCourseService } from './modules/ai/ai-course.service.js';
import { CommerceController, CommerceService } from './modules/commerce/commerce.service.js';
import { EcosystemController, EcosystemService } from './modules/ecosystem/ecosystem.service.js';
import { IntegrationsService } from './modules/integrations/integrations.service.js';
import { buildProtectedResourceMetadata } from './modules/mcp/mcp.controller.js';

describe('@mentrily/api domain services', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    delete process.env.ONLINECOMPILER_API_KEY;
    delete process.env.JUDGE0_URL;
    delete process.env.PISTON_URL;
    delete process.env.KOMBO_API_KEY;
    delete process.env.SEB_BROWSER_EXAM_KEY;
  });

  it('toggles between OnlineCompiler, Judge0, Piston, and Fixture execution providers cleanly', async () => {
    const service = new CodeExecutionService(
      new OnlineCompilerCodeExecutionProvider(),
      new Judge0CodeExecutionProvider(),
      new PistonCodeExecutionProvider(),
      new FixtureCodeExecutionProvider(),
    );

    const fixtureResult = await service.executeCode({
      language: 'python',
      code: 'print("hello")',
      timeLimitSeconds: 5,
      providerOverride: 'fixture',
    });
    expect(fixtureResult.provider).toBe('fixture');
    expect(fixtureResult.verdict).toBe('ACCEPTED');

    const unconfiguredOnlineCompiler = await service.executeCode({
      language: 'python',
      code: 'print(1)',
      timeLimitSeconds: 5,
      providerOverride: 'onlinecompiler',
    });
    expect(unconfiguredOnlineCompiler.verdict).toBe('PROVIDER_UNAVAILABLE');
  });

  it('executes single-call batch /api/run-tests/ on OnlineCompiler.io when API key is set', async () => {
    process.env.ONLINECOMPILER_API_KEY = 'oc_test_key';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          verdict: 'accepted',
          score: 100,
          passed: 2,
          total: 2,
          tests: [
            { verdict: 'accepted', hidden: false, output: '5', error: '', time: '0.019', memory: '4096' },
            { verdict: 'accepted', hidden: true },
          ],
          summary: '1 of 1 sample test passed. 1 of 1 hidden test passed.',
        }),
        { status: 200 },
      ),
    );

    const provider = new OnlineCompilerCodeExecutionProvider();
    const res = await provider.executeTestSuite({
      language: 'python',
      code: 'print(int(input()) + int(input()))',
      suitePreset: 'pytest',
      timeLimitSeconds: 10,
      testCases: [
        { name: 'adds positive', stdin: '2\n3', expectedStdout: '5', hidden: false, weight: 1 },
        { name: 'adds negative', stdin: '-1\n1', expectedStdout: '0', hidden: true, weight: 1 },
      ],
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.verdict).toBe('ACCEPTED');
    expect(res.passedCount).toBe(2);
  });

  it('routes labs, verifies SEB hashes & Kombo signatures, and builds RFC 9728 MCP metadata', async () => {
    const labs = new LabsService();
    expect(labs.describeRuntime({ track: 'frontend_node', requiresGpu: false, requiresRawSockets: false, requiresMultiNodeNetwork: false }).isolationHeadersRequired).toHaveProperty(
      'Cross-Origin-Opener-Policy',
      'same-origin',
    );

    const proctoring = new ProctoringPolicyService();
    const invalidBasicSignal = proctoring.validateSignal('BASIC_EVENT_MONITORING', {
      sessionId: 'bbbbbbbb-0000-4000-8000-000000000001',
      signalSource: 'MEDIAPIPE_VISION',
      eventType: 'NO_FACE',
      severity: 'warning',
      metadata: {},
    });
    expect(invalidBasicSignal.accepted).toBe(false);

    const validSeb = proctoring.verifySebHash(
      'https://app.mentrily.com/exam/1',
      'secret-bek',
      '1234',
    );
    expect(validSeb).toBe(false);

    const ai = new AiCourseService();
    const blueprint = await ai.generateBlueprint({
      topic: 'Blue Team Detection',
      category: 'cybersecurity',
      targetAudience: 'Security Engineers',
      pedagogicalStyle: 'deep_bootcamp',
      moduleCount: 3,
    });
    expect(blueprint.blueprint.modules).toHaveLength(3);

    const integrations = new IntegrationsService();
    process.env.KOMBO_WEBHOOK_SECRET = 'kombo_sec';
    const raw = Buffer.from('{"type":"assessment:order-received"}');
    const sig = createHmac('sha256', 'kombo_sec').update(raw).digest('hex');
    expect(integrations.verifyKomboSignature(raw, sig)).toBe(true);
    expect(integrations.chunkRichText('a'.repeat(4500))).toHaveLength(3);

    const meta = buildProtectedResourceMetadata();
    expect(meta.resource).toContain('/mcp');
  });

  it('enforces ApiAuthGuard, JWT HS256 checks, BadRequestException parsing, and safe Linear verify', async () => {
    process.env.MENTRILY_REQUIRE_AUTH = 'true';
    process.env.MENTRILY_INTERNAL_API_SECRET = 'internal-secret-value';
    process.env.SUPABASE_JWT_SECRET = 'jwt-test-secret';

    const guard = new ApiAuthGuard();
    const mkCtx = (authorization?: string) => {
      const req: { headers: Record<string, string | undefined>; principal?: { sub: string; role?: string } } = {
        headers: authorization ? { authorization } : {},
      };
      return {
        req,
        ctx: {
          getHandler: () => (() => {}),
          getClass: () => class Dummy {},
          switchToHttp: () => ({ getRequest: () => req }),
        } as unknown as ExecutionContext,
      };
    };

    expect(() => guard.canActivate(mkCtx().ctx)).toThrow(UnauthorizedException);

    const internalCall = mkCtx('Bearer internal-secret-value');
    expect(guard.canActivate(internalCall.ctx)).toBe(true);
    expect(internalCall.req.principal?.role).toBe('admin');

    const hdr = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ sub: 'user-42', role: 'member', exp: Math.floor(Date.now() / 1000) + 300 }),
    ).toString('base64url');
    const jwtSig = createHmac('sha256', 'jwt-test-secret').update(`${hdr}.${payload}`).digest('base64url');
    const token = `${hdr}.${payload}.${jwtSig}`;
    expect(verifyBearerJwt(token, 'jwt-test-secret')?.sub).toBe('user-42');

    const jwtCall = mkCtx(`Bearer ${token}`);
    expect(guard.canActivate(jwtCall.ctx)).toBe(true);
    expect(jwtCall.req.principal).toEqual({ sub: 'user-42', role: 'member' });
    delete process.env.MENTRILY_REQUIRE_AUTH;

    const labsService = new LabsService();
    expect(
      labsService.describeRuntime(
        { track: 'ai_gpu', requiresGpu: true, requiresRawSockets: false, requiresMultiNodeNetwork: false },
        'webcontainer',
      ).runtime,
    ).toBe('modal');

    const labsController = new LabsController(labsService);
    expect(() => labsController.resolveRuntime({ invalid: true })).toThrow(BadRequestException);

    const commerce = new CommerceService();
    expect(() => commerce.calculateMarketplaceTransfers({})).toThrow(BadRequestException);

    const proctoringController = new ProctoringController(new ProctoringPolicyService());
    expect(() => proctoringController.getPolicy('bogus_tier')).toThrow(BadRequestException);

    const minted = await proctoringController.createTicket(
      { principal: { sub: 'student-1', role: 'member' } },
      { sessionId: 'bbbbbbbb-0000-4000-8000-000000000001', role: 'proctor' },
    );
    const decoded = verifyBearerJwt(minted.token, 'dev-proctoring-secret-change-me');
    expect(decoded?.role).toBe('member');

    const instructorMinted = await proctoringController.createTicket(
      {
        principal: {
          sub: 'instructor-1',
          role: 'authenticated',
          orgId: '11111111-1111-4111-8111-111111111111',
          workspaceRole: 'instructor',
        },
      },
      {
        sessionId: 'bbbbbbbb-0000-4000-8000-000000000001',
        organizationId: '11111111-1111-4111-8111-111111111111',
        role: 'proctor',
      },
    );
    const decodedInstructor = verifyBearerJwt(instructorMinted.token, 'dev-proctoring-secret-change-me');
    expect(decodedInstructor?.role).toBe('proctor');

    const integrations = new IntegrationsService();
    process.env.LINEAR_WEBHOOK_SECRET = 'linear-sec';
    expect(integrations.verifyLinearSignature(Buffer.from('{}'), 'not-valid-hex')).toBe(false);
  });

  it('supports Piston execution, sandbox launching, AI lessons, ecosystem keys/plugins, proctoring events, LTI, and video plans', async () => {
    const piston = new PistonCodeExecutionProvider();
    const unconfiguredPiston = await piston.execute({
      language: 'python',
      code: 'print(42)',
      timeLimitSeconds: 5,
    });
    expect(unconfiguredPiston.provider).toBe('piston');
    expect(unconfiguredPiston.verdict).toBe('PROVIDER_UNAVAILABLE');

    process.env.PISTON_URL = 'https://piston.local.test';
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ run: { stdout: '42', stderr: '', code: 0 } }), { status: 200 }),
    );
    const pistonOk = await piston.execute({
      language: 'python',
      code: 'print(42)',
      timeLimitSeconds: 5,
    });
    expect(pistonOk.verdict).toBe('ACCEPTED');
    expect(pistonOk.stdout).toBe('42');

    const labs = new LabsService();
    const gpuLaunch = await labs.launchSandbox({
      organizationId: '11111111-1111-4111-8111-111111111111',
      unitId: '22222222-2222-4222-8222-222222222221',
      requirements: {
        track: 'ai_gpu',
        requiresGpu: true,
        requiresRawSockets: false,
        requiresMultiNodeNetwork: false,
      },
    });
    expect(gpuLaunch.runtime).toBe('modal');
    expect(gpuLaunch.status).toBe('preview_simulated');

    const webLaunch = await labs.launchSandbox({
      organizationId: '11111111-1111-4111-8111-111111111111',
      unitId: '22222222-2222-4222-8222-222222222222',
      requirements: {
        track: 'frontend_node',
        requiresGpu: false,
        requiresRawSockets: false,
        requiresMultiNodeNetwork: false,
      },
    });
    expect(webLaunch.runtime).toBe('webcontainer');
    expect(webLaunch.launchPath).toBe('/lab/web');
    await expect(labs.launchSandbox({ organizationId: 'not-a-uuid' })).rejects.toThrow(BadRequestException);

    const ai = new AiCourseService();
    const lesson = await ai.generateModuleLesson({
      topic: 'Zero-Trust Networking',
      category: 'cybersecurity',
      moduleTitle: 'Packet Triage',
      moduleSummary: 'Inspect live flows cleanly.',
    });
    expect(lesson.engine).toBe('local_template_planner');
    expect(lesson.lesson.html).toContain('Packet Triage');
    expect(lesson.lesson.quizChoices.length).toBeGreaterThanOrEqual(2);

    const ecosystem = new EcosystemService();
    const mintedKey = ecosystem.createScopedApiKey({
      organizationId: '11111111-1111-4111-8111-111111111111',
      name: 'CI Pipeline Key',
      scopes: ['courses:read', 'labs:execute'],
    });
    expect(mintedKey.plaintextKey).toMatch(/^mnt_live_/);
    const listedKeys = ecosystem.listApiKeys('11111111-1111-4111-8111-111111111111');
    expect(listedKeys).toHaveLength(1);
    expect('keyHashSha256' in (listedKeys[0] as Record<string, unknown>)).toBe(false);
    expect(ecosystem.verifyScopedApiKey(mintedKey.plaintextKey).valid).toBe(true);
    expect(ecosystem.verifyScopedApiKey('mnt_live_invalid_secret').valid).toBe(false);

    expect(() =>
      ecosystem.registerPlugin({
        id: 'acme.ssrf',
        name: 'Bad SSRF Plugin',
        version: '1.0.0',
        publisher: 'Untrusted',
        scopes: ['courses:read'],
        events: [],
        uiSlots: [],
        webhookUrl: 'http://127.0.0.1:8080/hook',
      }),
    ).toThrow(BadRequestException);

    const registeredPlugin = ecosystem.registerPlugin({
      id: 'university.banner',
      name: 'Banner Registrar Sync',
      version: '1.0.0',
      publisher: 'University Alpha',
      scopes: ['courses:read'],
      events: ['student.enrolled'],
      uiSlots: [
        {
          slot: 'admin.integrations.card',
          label: 'Banner Sync',
          iframeUrl: 'https://plugins.example.edu/banner',
        },
      ],
    });
    expect(registeredPlugin.registered).toBe(true);

    const proctoringController = new ProctoringController(new ProctoringPolicyService());
    const rejectedEvent = await proctoringController.recordEvent({
      tier: 'BASIC_EVENT_MONITORING',
      event: {
        sessionId: 'bbbbbbbb-0000-4000-8000-000000000001',
        signalSource: 'SILERO_VAD',
        eventType: 'SPEECH_DETECTED',
        severity: 'warning',
        metadata: {},
      },
    });
    expect(rejectedEvent.accepted).toBe(false);

    const acceptedEvent = await proctoringController.recordEvent({
      tier: 'BASIC_EVENT_MONITORING',
      event: {
        sessionId: 'bbbbbbbb-0000-4000-8000-000000000001',
        signalSource: 'SKILIQ_SDK',
        eventType: 'EXIT_FULLSCREEN',
        severity: 'warning',
        metadata: {},
      },
    });
    expect(acceptedEvent.accepted).toBe(true);
    expect(
      proctoringController.verifySeb({
        requestUrl: 'https://app.mentrily.com/w/acme/exam',
        providedHashHex: '0'.repeat(64),
      }),
    ).toEqual({ configured: false, verified: false });

    const integrations = new IntegrationsService();
    const komboOrder = await integrations.createKomboAssessmentOrder({
      organizationId: '11111111-1111-4111-8111-111111111111',
      assessmentPackageId: 'pkg_backend_01',
      candidateName: 'Ada Lovelace',
      candidateEmail: 'ada@example.org',
    });
    expect(komboOrder.mode).toBe('sandbox_simulated');
    expect(integrations.getLti13Config().scopes).toHaveLength(3);

    const commerceController = new CommerceController(new CommerceService());
    const videoPlan = await commerceController.planVideo({
      organizationId: '11111111-1111-4111-8111-111111111111',
      mode: 'webinar_10k',
      title: 'Zero-Trust Town Hall',
      roomId: 'zero-trust-launch',
    });
    expect(videoPlan.stageEngine).toBe('livekit_webrtc');
    expect(videoPlan.broadcastEngine).toBe('mux_ll_hls_dvr');
    expect(videoPlan.liveToVod).toBe(true);
  });

  it('enforces cross-tenant workspace membership and role boundaries plus Depot remote build descriptors', async () => {
    const orgA = '11111111-1111-4111-8111-111111111111';
    const orgB = '22222222-2222-4222-8222-222222222222';
    const ecoController = new EcosystemController(new EcosystemService());

    // Cross-tenant attempt by owner of orgA targeting orgB MUST fail with 403 ForbiddenException
    await expect(
      ecoController.createKey(
        { organizationId: orgB, name: 'Cross-Tenant Key', scopes: ['courses:read'] },
        { principal: { sub: 'user-1', role: 'authenticated', orgId: orgA, workspaceRole: 'owner' } },
      ),
    ).rejects.toThrow(ForbiddenException);

    // Same-tenant member lacks manager permission to issue API keys
    await expect(
      ecoController.createKey(
        { organizationId: orgA, name: 'Unauthorized Key', scopes: ['courses:read'] },
        { principal: { sub: 'user-2', role: 'authenticated', orgId: orgA, workspaceRole: 'member' } },
      ),
    ).rejects.toThrow(ForbiddenException);

    // Same-tenant partner_admin succeeds cleanly
    const minted = await ecoController.createKey(
      { organizationId: orgA, name: 'Partner Key', scopes: ['courses:read'] },
      { principal: { sub: 'user-3', role: 'authenticated', orgId: orgA, workspaceRole: 'partner_admin' } },
    );
    expect(minted.key.organizationId).toBe(orgA);

    // Depot Startup Plan descriptor returns bake configuration cleanly without fabricating live tokens
    const labsController = new LabsController(new LabsService());
    const depot = labsController.depotStatus();
    expect(depot.provider).toBe('depot.dev');
    expect(depot.plan).toBe('startup');
    expect(depot.configured).toBe(false);
    expect(depot.availableTargets).toContain('cyber-lab');
    expect(depot.availableTargets).toContain('ai-gpu-lab');

    const gpuBuild = await labsController.buildTemplate(
      { organizationId: orgA, target: 'ai-gpu-lab' },
      { principal: { sub: 'user-3', role: 'authenticated', orgId: orgA, workspaceRole: 'owner' } },
    );
    expect(gpuBuild.dockerfile).toBe('infra/labs/ai-gpu.Dockerfile');

    const depotLive = await labsController.depotBuilds();
    expect(depotLive.provider).toBe('depot.dev');
    expect(Array.isArray(depotLive.recentBuilds)).toBe(true);

    const policy = new ProctoringController(new ProctoringPolicyService()).getPolicy('AI_PROCTORED');
    expect(policy.backupTransport).toBe('go_proctoring_ws');
    expect(policy.channelPattern).toBe('proctor:room:{sessionId}');

    const ecoService = new EcosystemService();
    const keyRes = ecoService.createScopedApiKey({
      organizationId: orgA,
      name: 'Revokable Key',
      scopes: ['courses:read'],
    });
    expect(await ecoService.verifyScopedApiKeyWithDb(keyRes.plaintextKey)).toMatchObject({ valid: true });
    expect(await ecoService.revokeApiKey(orgA, keyRes.key.id)).toEqual({ revoked: true });
    expect(await ecoService.verifyScopedApiKeyWithDb(keyRes.plaintextKey)).toEqual({ valid: false });
  });

  it('preserves code and testCases when suitePreset is set without files, handles sql_postgres via sqlite-3, uses catalog E2B templateID, manages lab sessions, and auto-terminates proctoring sessions', async () => {
    process.env.ONLINECOMPILER_API_KEY = 'oc_test_key';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (String(_url).includes('/api/run-tests/')) {
        return new Response(
          JSON.stringify({
            verdict: 'accepted',
            passed: 1,
            total: 1,
            tests: [{ verdict: 'accepted', hidden: false, output: 'ok', error: '', time: '0.01', memory: '1024' }],
            summary: JSON.stringify(body),
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ sandboxID: 'e2b-live-123' }), { status: 200 });
    });

    const provider = new OnlineCompilerCodeExecutionProvider();
    const pyResult = await provider.executeTestSuite({
      language: 'python',
      code: 'print("ok")',
      suitePreset: 'pytest',
      timeLimitSeconds: 10,
      testCases: [{ name: 't1', stdin: '', expectedStdout: 'ok', hidden: false, weight: 1 }],
    });
    const pyPayload = JSON.parse(pyResult.stdout) as Record<string, unknown>;
    expect(pyPayload.code).toBe('print("ok")');
    expect(Array.isArray(pyPayload.tests)).toBe(true);
    expect(pyPayload.suite).toBeUndefined();

    const fileSuiteResult = await provider.executeTestSuite({
      language: 'python',
      files: [{ name: 'test_app.py', content: 'def test_ok(): assert True' }],
      suitePreset: 'pytest',
      timeLimitSeconds: 10,
      testCases: [{ name: 't1', stdin: '', expectedStdout: 'ok', hidden: false, weight: 1 }],
    });
    const filePayload = JSON.parse(fileSuiteResult.stdout) as Record<string, unknown>;
    expect(filePayload.suite).toEqual({ preset: 'pytest' });

    const sqlResult = await provider.executeTestSuite({
      language: 'sql_postgres',
      code: 'SELECT 1;',
      suitePreset: 'postgres',
      timeLimitSeconds: 10,
      testCases: [{ name: 'sql1', stdin: '', expectedStdout: '1', hidden: false, weight: 1 }],
    });
    const sqlPayload = JSON.parse(sqlResult.stdout) as Record<string, unknown>;
    expect(sqlPayload.compiler).toBe('sqlite-3');
    expect(sqlPayload.code).toBe('SELECT 1;');
    expect(Array.isArray(sqlPayload.tests)).toBe(true);
    expect(sqlPayload.suite).toBeUndefined();

    process.env.E2B_API_KEY = 'e2b_test_key';
    const labsController = new LabsController(new LabsService());
    const orgId = '11111111-1111-4111-8111-111111111111';
    const launched = await labsController.launchLab(
      {
        organizationId: orgId,
        presetId: 'cyber-packet-triage',
        requirements: {
          track: 'cyber_single_vm',
          requiresGpu: false,
          requiresRawSockets: true,
          requiresMultiNodeNetwork: false,
        },
      },
      { principal: { sub: 'member-1', role: 'authenticated', orgId, workspaceRole: 'member' } },
    );
    expect(launched.sandboxId).toBe('e2b-live-123');
    const e2bCall = fetchMock.mock.calls.find(([u]) => String(u).includes('api.e2b.dev/sandboxes'));
    expect(JSON.parse(String(e2bCall?.[1]?.body))).toMatchObject({ templateID: 'e2b-cyber-kali-lite' });

    const listed = await labsController.listSessions(orgId, {
      principal: { sub: 'member-1', role: 'authenticated', orgId, workspaceRole: 'member' },
    });
    expect(listed.sessions.some((s) => s.id === launched.sessionId)).toBe(true);

    const terminated = await labsController.terminateSession(launched.sessionId, {
      principal: { sub: 'member-1', role: 'authenticated', orgId, workspaceRole: 'member' },
    });
    expect(terminated.status).toBe('terminated');
    await expect(
      labsController.terminateSession('99999999-9999-4999-8999-999999999999'),
    ).rejects.toThrow(NotFoundException);

    delete process.env.E2B_API_KEY;

    // Mock Supabase admin client to verify ProctoringService.recordEvent awaits persistence and terminates at max_warnings
    const updates: Array<Record<string, unknown>> = [];
    const inserts: Array<{ table: string; payload: Record<string, unknown> }> = [];
    const fakeAdmin = {
      from: (table: string) => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => {
              if (table === 'proctoring_sessions') {
                return {
                  data: {
                    id: 'bbbbbbbb-0000-4000-8000-000000000001',
                    assessment_id: 'aaaaaaaa-0000-4000-8000-000000000001',
                    organization_id: orgId,
                    user_id: '33333333-3333-4333-8333-333333333333',
                    status: 'active',
                    warning_count: 4,
                  },
                  error: null,
                };
              }
              if (table === 'assessments') {
                return { data: { max_warnings: 5 }, error: null };
              }
              return { data: null, error: null };
            },
          }),
        }),
        insert: async (payload: Record<string, unknown>) => {
          inserts.push({ table, payload });
          return { data: null, error: null };
        },
        update: (payload: Record<string, unknown>) => ({
          eq: async () => {
            updates.push(payload);
            return { data: null, error: null };
          },
        }),
      }),
    };
    vi.spyOn(supabaseAdmin, 'getSupabaseAdminClient').mockReturnValue(fakeAdmin as never);

    const proctoringController = new ProctoringController(new ProctoringPolicyService());
    const persistedRes = await proctoringController.recordEvent(
      {
        tier: 'AI_PROCTORED',
        event: {
          sessionId: 'bbbbbbbb-0000-4000-8000-000000000001',
          signalSource: 'SKILIQ_SDK',
          eventType: 'TAB_SWITCH',
          severity: 'warning',
          metadata: {},
        },
      },
      { principal: { sub: '33333333-3333-4333-8333-333333333333', role: 'authenticated' } },
    );

    expect(persistedRes).toMatchObject({
      accepted: true,
      persisted: true,
      warningCount: 5,
      sessionStatus: 'terminated',
    });
    expect(updates[0]).toMatchObject({ warning_count: 5, status: 'terminated' });
    expect(inserts.some((item) => item.table === 'proctoring_events')).toBe(true);
  });
});
