import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as supabaseAdmin from '../../common/supabase-admin.js';
import { AiCourseController, AiCourseService } from './ai-course.service.js';
import { AiHiringController, AiHiringService } from './ai-hiring.service.js';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const USER_HR = '33333333-3333-4333-8333-333333333333';

describe('AiHiringController, AiHiringService & AiCourseController.gradeOpenEnded', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    delete process.env.GROQ_API_KEY;
    delete process.env.OMNIROUTE_API_KEY;
    delete process.env.OPENAI_API_KEY;
  });

  it('runs full hiring lifecycle (create -> list -> get -> turn -> evaluate) with deterministic fallback', async () => {
    const controller = new AiHiringController(new AiHiringService());
    const hrReq = {
      principal: {
        sub: USER_HR,
        role: 'authenticated',
        orgId: ORG_A,
        workspaceRole: 'hr_interviewer',
      },
    };

    const created = await controller.createSession(
      {
        organizationId: ORG_A,
        candidateName: 'Ada Lovelace',
        candidateEmail: 'ada@example.org',
        roleTitle: 'Staff Distributed Systems Engineer',
        roomId: 'acme-staff-ada-01',
        voiceProvider: 'livekit_browser_voice',
      },
      hrReq,
    );

    expect(created.engine).toBe('local_interviewer_fallback');
    expect(created.session.status).toBe('active');
    expect(created.session.roomId).toBe('acme-staff-ada-01');
    expect(created.openingTurn.turnIndex).toBe(0);
    expect(created.openingTurn.speaker).toBe('interviewer');
    expect(created.openingTurn.transcript).toContain('Ada Lovelace');

    const listed = await controller.listSessions(ORG_A, hrReq);
    expect(listed.sessions).toHaveLength(1);
    expect(listed.sessions[0]?.id).toBe(created.session.id);

    const turn1 = await controller.submitTurn(
      created.session.id,
      {
        transcript:
          'We reduced p99 latency by introducing a Redis read-through cache, idempotent queue retries with exponential backoff, and partitioning PostgreSQL tables by tenant schema.',
      },
      hrReq,
    );

    expect(turn1.candidateTurn.turnIndex).toBe(1);
    expect(turn1.candidateTurn.speaker).toBe('candidate');
    expect(turn1.candidateTurn.scoreDelta).toBeGreaterThanOrEqual(60);
    expect(turn1.interviewerTurn.turnIndex).toBe(2);
    expect(turn1.interviewerTurn.speaker).toBe('interviewer');
    expect(turn1.turns).toHaveLength(3);

    const fetched = await controller.getSession(ORG_A, created.session.id, hrReq);
    expect(fetched.turns.map((t) => t.turnIndex)).toEqual([0, 1, 2]);

    const evaluated = await controller.evaluateSession(created.session.id, {}, hrReq);
    expect(evaluated.session.status).toBe('completed');
    expect(evaluated.session.completedAt).toBeTruthy();
    expect(evaluated.evaluation.rubricScores.problemSolving).toBeGreaterThanOrEqual(0);
    expect(evaluated.evaluation.rubricScores.technicalDepth).toBeGreaterThanOrEqual(0);
    expect(evaluated.evaluation.rubricScores.communication).toBeGreaterThanOrEqual(0);
    expect(evaluated.evaluation.rubricScores.systemDesign).toBeGreaterThanOrEqual(0);
    expect(['strong_hire', 'hire', 'hold', 'no_hire']).toContain(evaluated.evaluation.recommendation);

    await expect(
      controller.submitTurn(created.session.id, { transcript: 'Late response' }, hrReq),
    ).rejects.toThrow(BadRequestException);
  });

  it('enforces STAFF_AND_HR_ROLES and tenant isolation across all hiring endpoints', async () => {
    const controller = new AiHiringController(new AiHiringService());
    const hrReqA = {
      principal: { sub: USER_HR, role: 'authenticated', orgId: ORG_A, workspaceRole: 'hr_interviewer' },
    };
    const memberReqA = {
      principal: { sub: USER_HR, role: 'authenticated', orgId: ORG_A, workspaceRole: 'member' },
    };
    const ownerReqB = {
      principal: { sub: USER_HR, role: 'authenticated', orgId: ORG_B, workspaceRole: 'owner' },
    };

    const created = await controller.createSession(
      {
        organizationId: ORG_A,
        candidateName: 'Grace Hopper',
        roleTitle: 'Compiler Engineer',
        roomId: 'compiler-stage-01',
      },
      hrReqA,
    );

    await expect(controller.listSessions(ORG_A, {})).rejects.toThrow(UnauthorizedException);
    await expect(controller.listSessions(ORG_A, memberReqA)).rejects.toThrow(ForbiddenException);
    await expect(controller.listSessions(ORG_A, ownerReqB)).rejects.toThrow(ForbiddenException);

    await expect(
      controller.createSession(
        {
          organizationId: ORG_A,
          candidateName: 'Blocked',
          roleTitle: 'Engineer',
          roomId: 'blocked-room-1',
        },
        memberReqA,
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(controller.getSession(ORG_A, created.session.id, ownerReqB)).rejects.toThrow(ForbiddenException);
    await expect(
      controller.submitTurn(created.session.id, { transcript: 'Answer' }, memberReqA),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.evaluateSession(created.session.id, {}, ownerReqB),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.getSession(ORG_A, '99999999-9999-4999-8999-999999999999', hrReqA),
    ).rejects.toThrow(NotFoundException);
  });

  it('persists sessions, turns, and ai_hiring.completed outbox_events when Supabase admin client is configured', async () => {
    const inserts: Array<{ table: string; payload: unknown }> = [];
    const updates: Array<{ table: string; payload: Record<string, unknown> }> = [];
    const storedSessions = new Map<string, Record<string, unknown>>();
    const storedTurns: Array<Record<string, unknown>> = [];

    const fakeAdmin = {
      from: (table: string) => ({
        insert: async (payload: unknown) => {
          inserts.push({ table, payload });
          if (table === 'ai_hiring_sessions' && payload && typeof payload === 'object') {
            const row = payload as Record<string, unknown>;
            storedSessions.set(String(row.id), row);
          }
          if (table === 'ai_hiring_turns') {
            const items = Array.isArray(payload) ? payload : [payload];
            storedTurns.push(...(items as Array<Record<string, unknown>>));
          }
          return { data: null, error: null };
        },
        update: (payload: Record<string, unknown>) => ({
          eq: async (col: string, val: string) => {
            updates.push({ table, payload });
            if (table === 'ai_hiring_sessions' && col === 'id') {
              const existing = storedSessions.get(val) ?? {};
              storedSessions.set(val, { ...existing, ...payload });
            }
            return { data: null, error: null };
          },
        }),
        select: () => {
          const filters: Record<string, string> = {};
          const builder = {
            eq: (col: string, val: string) => {
              filters[col] = val;
              return builder;
            },
            order: () => ({
              limit: async () => {
                if (table === 'ai_hiring_sessions') {
                  return {
                    data: Array.from(storedSessions.values()).filter(
                      (r) => !filters.organization_id || r.organization_id === filters.organization_id,
                    ),
                    error: null,
                  };
                }
                return { data: [], error: null };
              },
              then: (resolve: (value: { data: unknown[]; error: null }) => void) => {
                resolve({
                  data: storedTurns
                    .filter((t) => !filters.session_id || t.session_id === filters.session_id)
                    .sort((a, b) => Number(a.turn_index) - Number(b.turn_index)),
                  error: null,
                });
              },
            }),
            maybeSingle: async () => {
              if (table === 'ai_hiring_sessions' && filters.id) {
                const row = storedSessions.get(filters.id) ?? null;
                if (row && filters.organization_id && row.organization_id !== filters.organization_id) {
                  return { data: null, error: null };
                }
                return { data: row, error: null };
              }
              return { data: null, error: null };
            },
          };
          return builder;
        },
      }),
    };

    vi.spyOn(supabaseAdmin, 'getSupabaseAdminClient').mockReturnValue(fakeAdmin as never);

    const controller = new AiHiringController(new AiHiringService());
    const hrReq = {
      principal: { sub: USER_HR, role: 'authenticated', orgId: ORG_A, workspaceRole: 'owner' },
    };

    const created = await controller.createSession(
      {
        organizationId: ORG_A,
        candidateName: 'Linus Torvalds',
        roleTitle: 'Kernel Systems Architect',
        roomId: 'kernel-room-01',
      },
      hrReq,
    );
    expect(created.persistenceMode).toBe('supabase_db');

    await controller.submitTurn(
      created.session.id,
      { transcript: 'Lock-free ring buffers reduce cache-line bouncing across NUMA nodes with bounded latency.' },
      hrReq,
    );

    const evaluated = await controller.evaluateSession(created.session.id, {}, hrReq);
    expect(evaluated.persistenceMode).toBe('supabase_db');
    expect(evaluated.outboxRecorded).toBe(true);

    const outboxInsert = inserts.find((item) => item.table === 'outbox_events');
    expect(outboxInsert).toBeDefined();
    expect(outboxInsert?.payload).toMatchObject({
      organization_id: ORG_A,
      event_type: 'ai_hiring.completed',
    });
    expect(updates[0]).toMatchObject({
      table: 'ai_hiring_sessions',
      payload: expect.objectContaining({ status: 'completed' }),
    });
  });

  it('uses GROQ_API_KEY via AI SDK for hiring turns/rubric and open-ended grading when configured', async () => {
    process.env.GROQ_API_KEY = 'gsk_test_key';

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const bodyStr = init?.body ? String(init.body) : '';
      let content = 'Welcome! Tell me about a distributed consensus challenge you solved.';

      if (bodyStr.includes('scoreDelta') && bodyStr.includes('followUpQuestion')) {
        content = JSON.stringify({
          scoreDelta: 88,
          notes: 'Clear Raft leader election and split-brain mitigation explanation.',
          followUpQuestion: 'How do you benchmark fsync tail latency during log compaction?',
        });
      } else if (bodyStr.includes('rubricScores') && bodyStr.includes('recommendation')) {
        content = JSON.stringify({
          rubricScores: {
            problemSolving: 90,
            technicalDepth: 92,
            communication: 86,
            systemDesign: 91,
          },
          overallScore: 90,
          recommendation: 'strong_hire',
          summary: 'Exceptional distributed systems depth and crisp communication.',
        });
      } else if (bodyStr.includes('Learner Response')) {
        content = JSON.stringify({
          score: 94,
          feedback: 'Accurately explained idempotency keys and backoff jitter.',
          passed: true,
        });
      }

      return new Response(
        JSON.stringify({
          id: 'resp_groq_mock',
          object: 'response',
          model: 'openai/gpt-oss-20b',
          output: [
            {
              type: 'message',
              role: 'assistant',
              id: 'msg_1',
              status: 'completed',
              content: [{ type: 'output_text', text: content, annotations: [] }],
            },
          ],
          usage: { input_tokens: 50, output_tokens: 40, total_tokens: 90 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const hiringController = new AiHiringController(new AiHiringService());
    const hrReq = {
      principal: { sub: USER_HR, role: 'authenticated', orgId: ORG_A, workspaceRole: 'hr_interviewer' },
    };

    const created = await hiringController.createSession(
      {
        organizationId: ORG_A,
        candidateName: 'Leslie Lamport',
        roleTitle: 'Distributed Consensus Architect',
        roomId: 'consensus-stage-9',
      },
      hrReq,
    );
    expect(created.engine).toBe('groq_ai_sdk');
    expect(created.openingTurn.transcript).toContain('distributed consensus');

    const turn = await hiringController.submitTurn(
      created.session.id,
      { transcript: 'We bounded Raft election timeouts and persisted term votes before replying.' },
      hrReq,
    );
    expect(turn.engine).toBe('groq_ai_sdk');
    expect(turn.candidateTurn.scoreDelta).toBe(88);
    expect(turn.interviewerTurn.transcript).toContain('fsync tail latency');

    const evaluated = await hiringController.evaluateSession(created.session.id, {}, hrReq);
    expect(evaluated.engine).toBe('groq_ai_sdk');
    expect(evaluated.evaluation.recommendation).toBe('strong_hire');
    expect(evaluated.evaluation.overallScore).toBe(90);

    const courseController = new AiCourseController(new AiCourseService());
    const graded = await courseController.gradeOpenEnded({
      prompt: 'How do you make webhook consumers idempotent?',
      rubric: 'Mention idempotency keys, deduplication storage, and exponential backoff.',
      responseText: 'Store an idempotency key in Postgres with a unique constraint and retry with jitter.',
    });
    expect(graded.engine).toBe('groq_ai_sdk');
    expect(graded.score).toBe(94);
    expect(graded.passed).toBe(true);
  });

  it('grades open-ended responses deterministically when API keys are unset and enforces RBAC', async () => {
    const courseController = new AiCourseController(new AiCourseService());

    const strong = await courseController.gradeOpenEnded({
      prompt: 'Design a rate limiter for multi-tenant APIs.',
      rubric: 'Discuss token bucket, sliding window, Redis atomic scripts, tenant isolation, and burst handling.',
      responseText:
        'We implement a token bucket and sliding window rate limiter backed by Redis atomic Lua scripts. Each tenant gets isolated quota keys so noisy neighbors cannot exhaust shared burst handling capacity, and 429 responses return Retry-After headers.',
    });
    expect(strong.engine).toBe('local_rubric_evaluator');
    expect(strong.score).toBeGreaterThanOrEqual(60);
    expect(strong.passed).toBe(true);

    const weak = await courseController.gradeOpenEnded({
      prompt: 'Design a rate limiter for multi-tenant APIs.',
      rubric: 'Discuss token bucket, sliding window, Redis atomic scripts, tenant isolation, and burst handling.',
      responseText: 'Just block requests.',
    });
    expect(weak.score).toBeLessThan(60);
    expect(weak.passed).toBe(false);

    await expect(
      courseController.gradeOpenEnded(
        {
          organizationId: ORG_A,
          prompt: 'Explain TLS.',
          rubric: 'Mention handshake and certificates.',
          responseText: 'TLS encrypts traffic using certificates during the handshake.',
        },
        {},
      ),
    ).rejects.toThrow(UnauthorizedException);

    await expect(
      courseController.gradeOpenEnded({
        prompt: 'x',
        rubric: 'y',
        responseText: '',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('enforces analytics:read on hiring GET endpoints and courses:write on hiring POST endpoints for API keys', async () => {
    const controller = new AiHiringController(new AiHiringService());
    const analyticsKey = {
      principal: { sub: 'k1', role: 'api_key', orgId: ORG_A, workspaceRole: 'api_key', scopes: ['analytics:read'] },
    };
    const writeKey = {
      principal: { sub: 'k2', role: 'api_key', orgId: ORG_A, workspaceRole: 'api_key', scopes: ['courses:write'] },
    };

    const created = await controller.createSession(
      { organizationId: ORG_A, candidateName: 'Linus Torvalds', roleTitle: 'Kernel Engineer', roomId: 'kernel-room-1' },
      writeKey,
    );
    expect(created.session.status).toBe('active');

    await expect(
      controller.createSession(
        { organizationId: ORG_A, candidateName: 'Blocked', roleTitle: 'Engineer', roomId: 'blocked-room-2' },
        analyticsKey,
      ),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.submitTurn(created.session.id, { transcript: 'Turn text' }, analyticsKey),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.evaluateSession(created.session.id, {}, analyticsKey),
    ).rejects.toThrow(ForbiddenException);

    const listed = await controller.listSessions(ORG_A, analyticsKey);
    expect(listed.sessions.some((s) => s.id === created.session.id)).toBe(true);
    const fetched = await controller.getSession(ORG_A, created.session.id, analyticsKey);
    expect(fetched.session.id).toBe(created.session.id);

    await expect(controller.listSessions(ORG_A, writeKey)).rejects.toThrow(ForbiddenException);
  });
});
