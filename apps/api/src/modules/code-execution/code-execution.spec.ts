import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CodeExecutionController, CodeExecutionService } from './code-execution.service.js';
import { FixtureCodeExecutionProvider } from './providers/fixture.provider.js';
import { Judge0CodeExecutionProvider } from './providers/judge0.provider.js';
import { OnlineCompilerCodeExecutionProvider } from './providers/onlinecompiler.provider.js';
import { PistonCodeExecutionProvider } from './providers/piston.provider.js';

const UNIT_ID = '11111111-1111-4111-8111-111111111111';
const COURSE_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';

function createMockAdmin(unitRow: Record<string, unknown> | null) {
  const upserts: Array<{ payload: Record<string, unknown>; options: unknown }> = [];

  const from = vi.fn((table: string) => {
    if (table === 'course_units') {
      const chain = {
        select: vi.fn(),
        eq: vi.fn(),
        maybeSingle: vi.fn().mockResolvedValue({ data: unitRow, error: null }),
      };
      chain.select.mockReturnValue(chain);
      chain.eq.mockReturnValue(chain);
      return chain;
    }
    if (table === 'unit_completions') {
      return {
        upsert: vi.fn(async (payload: Record<string, unknown>, options: unknown) => {
          upserts.push({ payload, options });
          return { error: null };
        }),
      };
    }
    return {};
  });

  return { admin: { from }, upserts };
}

function buildService() {
  return new CodeExecutionService(
    new OnlineCompilerCodeExecutionProvider(),
    new Judge0CodeExecutionProvider(),
    new PistonCodeExecutionProvider(),
    new FixtureCodeExecutionProvider(),
  );
}

describe('CodeExecutionService.submitUnit', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('executes authoritative visible and hidden test cases, masks hidden details, and upserts unit_completions for UUID actors', async () => {
    const service = buildService();
    const mock = createMockAdmin({
      id: UNIT_ID,
      course_id: COURSE_ID,
      kind: 'CODE',
      status: 'published',
      content: {
        blocks: [
          {
            id: 'code-1',
            type: 'code',
            language: 'python',
            starterCode: 'print(input())',
            expectedStdout: '',
            testCases: [
              { id: 'tc-1', name: 'Public Case', stdin: 'alpha', expectedStdout: 'alpha', hidden: false, weight: 1 },
              { id: 'tc-2', name: 'Secret Edge Case', stdin: 'secret-input', expectedStdout: 'secret-output', hidden: true, weight: 1 },
            ],
          },
        ],
      },
      draft_content: null,
    });
    vi.spyOn(service as unknown as { getAdminClient: () => unknown }, 'getAdminClient').mockReturnValue(mock.admin);

    const controller = new CodeExecutionController(service);
    const result = await controller.submitUnit(
      {
        unitId: UNIT_ID,
        language: 'python',
        code: 'print(input())',
        providerOverride: 'fixture',
      },
      { principal: { sub: USER_ID, role: 'authenticated' } },
    );

    expect(result.verdict).toBe('ACCEPTED');
    expect(result.passedCount).toBe(2);
    expect(result.totalCount).toBe(2);
    expect(result.scorePercent).toBe(100);
    expect(result.persisted).toBe(true);
    expect(result.tests).toHaveLength(2);
    expect(result.tests?.[0]).toMatchObject({
      name: 'Public Case',
      passed: true,
      hidden: false,
      actualStdout: 'alpha',
    });
    expect(result.tests?.[1]).toEqual({
      name: 'Hidden test 2',
      passed: true,
      hidden: true,
    });
    expect(JSON.stringify(result.tests?.[1])).not.toContain('secret-input');
    expect(JSON.stringify(result.tests?.[1])).not.toContain('secret-output');

    expect(mock.upserts).toHaveLength(1);
    expect(mock.upserts[0]?.payload).toMatchObject({
      unit_id: UNIT_ID,
      user_id: USER_ID,
      score: 100,
      responses: {
        code: 'print(input())',
        language: 'python',
        passedCount: 2,
        totalCount: 2,
      },
    });
  });

  it('skips unit_completions upsert when principal.sub is not a UUID', async () => {
    const service = buildService();
    const mock = createMockAdmin({
      id: UNIT_ID,
      course_id: COURSE_ID,
      kind: 'CODE',
      status: 'draft',
      content: {},
      draft_content: {
        blocks: [
          {
            id: 'code-1',
            type: 'code',
            language: 'python',
            starterCode: 'print(1)',
            expectedStdout: '1',
          },
        ],
      },
    });
    vi.spyOn(service as unknown as { getAdminClient: () => unknown }, 'getAdminClient').mockReturnValue(mock.admin);

    const result = await service.submitUnit(
      { unitId: UNIT_ID, language: 'python', code: 'print(1)', providerOverride: 'fixture' },
      { sub: 'dev-preview', role: 'instructor', isDevPreview: true },
    );

    expect(result.verdict).toBe('ACCEPTED');
    expect(result.persisted).toBe(false);
    expect(mock.upserts).toHaveLength(0);
  });

  it('rejects missing units and units without code blocks', async () => {
    const service = buildService();
    const missingMock = createMockAdmin(null);
    vi.spyOn(service as unknown as { getAdminClient: () => unknown }, 'getAdminClient').mockReturnValue(missingMock.admin);

    await expect(
      service.submitUnit({ unitId: UNIT_ID, language: 'python', code: 'print(1)' }),
    ).rejects.toThrow(NotFoundException);

    const noCodeMock = createMockAdmin({
      id: UNIT_ID,
      course_id: COURSE_ID,
      kind: 'TEXT',
      status: 'published',
      content: { blocks: [{ id: 't1', type: 'text', html: '<p>Hello</p>' }] },
      draft_content: null,
    });
    vi.spyOn(service as unknown as { getAdminClient: () => unknown }, 'getAdminClient').mockReturnValue(noCodeMock.admin);

    await expect(
      service.submitUnit({ unitId: UNIT_ID, language: 'python', code: 'print(1)' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('enforces labs:execute scope only for api_key principals while keeping browser users unaffected', async () => {
    const service = buildService();
    const controller = new CodeExecutionController(service);

    const wrongScopeKey = {
      principal: { sub: 'k1', role: 'api_key', orgId: COURSE_ID, workspaceRole: 'api_key', scopes: ['courses:read'] },
    };
    const labScopeKey = {
      principal: { sub: 'k2', role: 'api_key', orgId: COURSE_ID, workspaceRole: 'api_key', scopes: ['labs:execute'] },
    };

    expect(() =>
      controller.runCode({ language: 'python', code: 'print(1)', timeLimitSeconds: 5, providerOverride: 'fixture' }, wrongScopeKey),
    ).toThrow(ForbiddenException);
    expect(() =>
      controller.runSuite(
        {
          language: 'python',
          code: 'print(1)',
          timeLimitSeconds: 5,
          providerOverride: 'fixture',
          testCases: [{ name: 't1', stdin: '', expectedStdout: '1', hidden: false, weight: 1 }],
        },
        wrongScopeKey,
      ),
    ).toThrow(ForbiddenException);
    expect(() => controller.submitUnit({ unitId: UNIT_ID, language: 'python', code: 'print(1)' }, wrongScopeKey)).toThrow(
      ForbiddenException,
    );

    const runRes = await controller.runCode(
      { language: 'python', code: 'print(1)', timeLimitSeconds: 5, providerOverride: 'fixture' },
      labScopeKey,
    );
    expect(runRes.verdict).toBe('ACCEPTED');

    const browserRes = await controller.runCode(
      { language: 'python', code: 'print(1)', timeLimitSeconds: 5, providerOverride: 'fixture' },
      { principal: { sub: USER_ID, role: 'authenticated' } },
    );
    expect(browserRes.verdict).toBe('ACCEPTED');
  });
});
