import { BadRequestException, ForbiddenException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AiCourseController, AiCourseService } from './ai-course.service.js';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';

describe('AiCourseController & AiCourseService', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    delete process.env.GROQ_API_KEY;
    delete process.env.OMNIROUTE_API_KEY;
    delete process.env.OPENAI_API_KEY;
  });

  it('allows outline & lesson requests without organizationId using local planner fallback when keys are unset', async () => {
    const controller = new AiCourseController(new AiCourseService());

    const outline = await controller.createBlueprint({
      topic: 'Zero-Trust Networking',
      category: 'cybersecurity',
      targetAudience: 'Engineers',
      pedagogicalStyle: 'deep_bootcamp',
      moduleCount: 3,
    });
    expect(outline.engine).toBe('local_template_planner');
    expect(outline.blueprint.modules).toHaveLength(3);

    const lesson = await controller.createModuleLesson({
      topic: 'Zero-Trust Networking',
      category: 'cybersecurity',
      moduleTitle: 'Packet Triage',
      moduleSummary: 'Inspect flows inside Firecracker.',
    });
    expect(lesson.engine).toBe('local_template_planner');
    expect(lesson.lesson.html).toContain('Packet Triage');
  });

  it('enforces AUTHOR_WORKSPACE_ROLES via verifyWorkspaceAccess when organizationId is provided', async () => {
    const controller = new AiCourseController(new AiCourseService());

    await expect(
      controller.createBlueprint(
        {
          organizationId: ORG_A,
          topic: 'Threat Modeling',
          category: 'cybersecurity',
        },
        {},
      ),
    ).rejects.toThrow(UnauthorizedException);

    await expect(
      controller.createBlueprint(
        {
          organizationId: ORG_A,
          topic: 'Threat Modeling',
          category: 'cybersecurity',
        },
        { principal: { sub: 'user-1', role: 'authenticated', orgId: ORG_A, workspaceRole: 'member' } },
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      controller.createModuleLesson(
        {
          organizationId: ORG_B,
          topic: 'Threat Modeling',
          category: 'cybersecurity',
          moduleTitle: 'Module 1',
          moduleSummary: 'Summary text.',
        },
        { principal: { sub: 'user-1', role: 'authenticated', orgId: ORG_A, workspaceRole: 'owner' } },
      ),
    ).rejects.toThrow(ForbiddenException);

    const allowedOutline = await controller.createBlueprint(
      {
        organizationId: ORG_A,
        topic: 'Threat Modeling',
        category: 'cybersecurity',
      },
      { principal: { sub: 'user-2', role: 'authenticated', orgId: ORG_A, workspaceRole: 'instructor' } },
    );
    expect(allowedOutline.blueprint.title).toBe('Threat Modeling');

    const allowedLesson = await controller.createModuleLesson(
      {
        organizationId: ORG_A,
        topic: 'Threat Modeling',
        category: 'cybersecurity',
        moduleTitle: 'Module 1',
        moduleSummary: 'Summary text.',
      },
      { principal: { sub: 'user-2', role: 'authenticated', orgId: ORG_A, workspaceRole: 'instructor' } },
    );
    expect(allowedLesson.lesson.html).toContain('Module 1');
  });

  it('throws clear BadRequestException on invalid input or malformed organizationId', async () => {
    const controller = new AiCourseController(new AiCourseService());

    await expect(
      controller.createBlueprint({
        organizationId: 'not-a-uuid',
        topic: 'Valid Topic',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      controller.createBlueprint({
        topic: 'x',
        moduleCount: 99,
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      controller.createModuleLesson({
        topic: 'Valid Topic',
        moduleTitle: 'x',
        moduleSummary: 'y',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('surfaces ServiceUnavailableException rather than hiding errors when a configured AI provider fails', async () => {
    process.env.OPENAI_API_KEY = 'sk-test-invalid';
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('upstream connection refused'));

    const service = new AiCourseService();
    await expect(
      service.generateBlueprint({
        topic: 'Cloud Hardening',
        category: 'cloud_devops',
        targetAudience: 'SREs',
        pedagogicalStyle: 'deep_bootcamp',
        moduleCount: 2,
      }),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('enforces courses:write API key scopes across blueprint, lesson, and open-ended grading endpoints', async () => {
    const controller = new AiCourseController(new AiCourseService());
    const readOnlyKey = {
      principal: { sub: 'k1', role: 'api_key', orgId: ORG_A, workspaceRole: 'api_key', scopes: ['courses:read'] },
    };
    const writeKey = {
      principal: { sub: 'k2', role: 'api_key', orgId: ORG_A, workspaceRole: 'api_key', scopes: ['courses:write'] },
    };

    await expect(
      controller.createBlueprint({ organizationId: ORG_A, topic: 'Zero Trust' }, readOnlyKey),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.createModuleLesson(
        { topic: 'Zero Trust', moduleTitle: 'Module 1', moduleSummary: 'Overview of policies.' },
        readOnlyKey,
      ),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.gradeOpenEnded(
        { organizationId: ORG_A, prompt: 'Explain TLS.', rubric: 'Certificates.', responseText: 'Uses certificates.' },
        readOnlyKey,
      ),
    ).rejects.toThrow(ForbiddenException);

    const bp = await controller.createBlueprint({ organizationId: ORG_A, topic: 'Zero Trust' }, writeKey);
    expect(bp.blueprint.title).toBe('Zero Trust');
    const lesson = await controller.createModuleLesson(
      { organizationId: ORG_A, topic: 'Zero Trust', moduleTitle: 'Module 1', moduleSummary: 'Overview of policies.' },
      writeKey,
    );
    expect(lesson.lesson.html).toContain('Module 1');
    const graded = await controller.gradeOpenEnded(
      { organizationId: ORG_A, prompt: 'Explain TLS.', rubric: 'Certificates.', responseText: 'Uses certificates.' },
      writeKey,
    );
    expect(graded.engine).toBe('local_rubric_evaluator');

    await expect(
      controller.createUnitBlocks(
        { organizationId: ORG_A, unitTitle: 'Rate Limiter', unitKind: 'code', topic: 'API Security' },
        readOnlyKey,
      ),
    ).rejects.toThrow(ForbiddenException);

    const unitBlocks = await controller.createUnitBlocks(
      { organizationId: ORG_A, unitTitle: 'Rate Limiter', unitKind: 'code', topic: 'API Security' },
      writeKey,
    );
    expect(unitBlocks.engine).toBe('local_template_planner');
    expect(unitBlocks.blocks).toHaveLength(2);
  });

  it('generates valid text + interactive blocks for code, quiz, open_ended, and notebook unitKinds', async () => {
    const controller = new AiCourseController(new AiCourseService());

    const codeRes = await controller.createUnitBlocks({
      unitTitle: 'Token Bucket',
      unitKind: 'code',
      topic: 'Distributed Rate Limiting',
      language: 'typescript',
    });
    expect(codeRes.engine).toBe('local_template_planner');
    expect(codeRes.blocks.map((b) => b.type)).toEqual(['text', 'code']);
    const codeBlock = codeRes.blocks[1];
    expect(codeBlock?.type).toBe('code');
    if (codeBlock?.type === 'code') {
      expect(codeBlock.language).toBe('typescript');
      expect(codeBlock.testCases?.filter((t) => !t.hidden)).toHaveLength(2);
      expect(codeBlock.testCases?.filter((t) => t.hidden)).toHaveLength(1);
    }

    const quizRes = await controller.createUnitBlocks({
      unitTitle: 'Zero Trust Boundaries',
      unitKind: 'quiz',
      topic: 'Network Security',
    });
    expect(quizRes.blocks.map((b) => b.type)).toEqual(['text', 'quiz']);
    const quizBlock = quizRes.blocks[1];
    if (quizBlock?.type === 'quiz') {
      expect(quizBlock.selectionMode).toBe('multiple');
      expect(quizBlock.correctIndexes?.length).toBeGreaterThanOrEqual(2);
    }

    const openRes = await controller.createUnitBlocks({
      unitTitle: 'Incident Triage Postmortem',
      unitKind: 'open_ended',
      topic: 'SRE Operations',
    });
    expect(openRes.blocks.map((b) => b.type)).toEqual(['text', 'open_ended']);
    const openBlock = openRes.blocks[1];
    if (openBlock?.type === 'open_ended') {
      expect(openBlock.prompt.length).toBeGreaterThan(10);
      expect(openBlock.rubric.length).toBeGreaterThan(10);
    }

    const notebookRes = await controller.createUnitBlocks({
      unitTitle: 'Latency Percentiles',
      unitKind: 'notebook',
      topic: 'Observability',
    });
    expect(notebookRes.blocks.map((b) => b.type)).toEqual(['text', 'notebook']);
    const notebookBlock = notebookRes.blocks[1];
    if (notebookBlock?.type === 'notebook') {
      expect(notebookBlock.objective.length).toBeGreaterThan(5);
      expect(notebookBlock.starterPython).toContain('print(');
    }
  });

  it('enforces workspace roles and BadRequest validation on generateUnitBlocks', async () => {
    const controller = new AiCourseController(new AiCourseService());

    await expect(
      controller.createUnitBlocks(
        { organizationId: ORG_A, unitTitle: 'Rate Limiter', unitKind: 'code', topic: 'API Security' },
        {},
      ),
    ).rejects.toThrow(UnauthorizedException);

    await expect(
      controller.createUnitBlocks(
        { organizationId: ORG_A, unitTitle: 'Rate Limiter', unitKind: 'code', topic: 'API Security' },
        { principal: { sub: 'u1', role: 'authenticated', orgId: ORG_A, workspaceRole: 'member' } },
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      controller.createUnitBlocks({ unitTitle: 'x', unitKind: 'code', topic: 'API Security' }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      controller.createUnitBlocks({ unitTitle: 'Rate Limiter', unitKind: 'unknown_kind', topic: 'API Security' }),
    ).rejects.toThrow(BadRequestException);

    process.env.GROQ_API_KEY = 'gsk-test-invalid';
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('groq unreachable'));
    await expect(
      controller.createUnitBlocks({ unitTitle: 'Rate Limiter', unitKind: 'code', topic: 'API Security' }),
    ).rejects.toThrow(ServiceUnavailableException);
  });
});
