import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { createOpenAI } from '@ai-sdk/openai';
import { Output, generateText } from 'ai';
import { z } from 'zod';
import type { RequestPrincipal } from '../../common/api-auth.guard.js';
import { getSupabaseAdminClient } from '../../common/supabase-admin.js';
import { STAFF_AND_HR_ROLES, verifyWorkspaceAccess } from '../../common/tenant-access.js';
import { parseWithBadRequest } from '../../common/zod-body.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROOM_ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,64}$/;

export type HiringRecommendation = 'strong_hire' | 'hire' | 'hold' | 'no_hire';
export type HiringVoiceProvider = 'livekit_browser_voice' | 'livekit_agents_worker';
export type HiringSessionStatus = 'active' | 'completed' | 'cancelled';

export interface RubricScores {
  problemSolving: number;
  technicalDepth: number;
  communication: number;
  systemDesign: number;
}

export interface AiHiringSessionRecord {
  id: string;
  organizationId: string;
  createdBy: string;
  candidateName: string;
  candidateEmail: string | null;
  roleTitle: string;
  roomId: string;
  voiceProvider: HiringVoiceProvider;
  status: HiringSessionStatus;
  rubricScores: Partial<RubricScores>;
  overallScore: number | null;
  recommendation: HiringRecommendation | null;
  summary: string | null;
  komboOrderId: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface AiHiringTurnRecord {
  id: string;
  sessionId: string;
  turnIndex: number;
  speaker: 'interviewer' | 'candidate';
  transcript: string;
  scoreDelta: number | null;
  notes: string | null;
  createdAt: string;
}

export const CreateHiringSessionSchema = z.object({
  organizationId: z.string().uuid(),
  candidateName: z.string().trim().min(1).max(120),
  candidateEmail: z
    .string()
    .trim()
    .email()
    .optional()
    .or(z.literal(''))
    .transform((val) => (val ? val : undefined)),
  roleTitle: z.string().trim().min(2).max(160),
  roomId: z.string().trim().regex(ROOM_ID_PATTERN, 'roomId must match ^[a-z0-9][a-z0-9-]{2,64}$'),
  voiceProvider: z.enum(['livekit_browser_voice', 'livekit_agents_worker']).default('livekit_browser_voice'),
  komboOrderId: z.string().trim().min(1).max(120).optional(),
});

export const SubmitHiringTurnSchema = z.object({
  organizationId: z.string().uuid().optional(),
  transcript: z.string().trim().min(1).max(10000),
});

export const EvaluateHiringSessionSchema = z.object({
  organizationId: z.string().uuid().optional(),
});

const TurnEvaluationOutputSchema = z.object({
  scoreDelta: z.number().int().min(0).max(100),
  notes: z.string().trim().min(1).max(1000),
  followUpQuestion: z.string().trim().min(5).max(2000),
});

const RubricEvaluationOutputSchema = z.object({
  rubricScores: z.object({
    problemSolving: z.number().int().min(0).max(100),
    technicalDepth: z.number().int().min(0).max(100),
    communication: z.number().int().min(0).max(100),
    systemDesign: z.number().int().min(0).max(100),
  }),
  overallScore: z.number().int().min(0).max(100),
  recommendation: z.enum(['strong_hire', 'hire', 'hold', 'no_hire']),
  summary: z.string().trim().min(10).max(2000),
});

const TECHNICAL_SIGNAL_TERMS = [
  'latency', 'throughput', 'cache', 'index', 'queue', 'idempotent', 'failover', 'sharding',
  'partition', 'replica', 'consistency', 'circuit', 'retry', 'backoff', 'monitor', 'telemetry',
  'observability', 'security', 'auth', 'rbac', 'encryption', 'scale', 'bottleneck', 'tradeoff',
  'trade-off', 'rollback', 'schema', 'migration', 'concurrency', 'async', 'test', 'benchmark',
];

const FOLLOW_UP_BANK = [
  'How would your design behave under a 10x traffic spike or partial region outage, and what backpressure mechanisms would you enforce?',
  'Walk through the data model, indexing strategy, and failure recovery path for edge cases such as duplicate requests or stale caches.',
  'If you had to validate correctness in production without slowing down deploys, what metrics, alerts, and automated tests would you ship first?',
  'What key security, tenant-isolation, or operational trade-offs did you deliberately defer, and how would you revisit them at the next scale tier?',
];

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function recommendationForScore(score: number): HiringRecommendation {
  if (score >= 85) return 'strong_hire';
  if (score >= 70) return 'hire';
  if (score >= 50) return 'hold';
  return 'no_hire';
}

function mapDbSession(row: Record<string, unknown>): AiHiringSessionRecord {
  const rawScores =
    row.rubric_scores && typeof row.rubric_scores === 'object' && !Array.isArray(row.rubric_scores)
      ? (row.rubric_scores as Partial<RubricScores>)
      : {};
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    createdBy: String(row.created_by),
    candidateName: String(row.candidate_name),
    candidateEmail: typeof row.candidate_email === 'string' ? row.candidate_email : null,
    roleTitle: String(row.role_title),
    roomId: String(row.room_id),
    voiceProvider: (row.voice_provider as HiringVoiceProvider) ?? 'livekit_browser_voice',
    status: (row.status as HiringSessionStatus) ?? 'active',
    rubricScores: rawScores,
    overallScore: typeof row.overall_score === 'number' ? row.overall_score : null,
    recommendation: (row.recommendation as HiringRecommendation | null) ?? null,
    summary: typeof row.summary === 'string' ? row.summary : null,
    komboOrderId: typeof row.kombo_order_id === 'string' ? row.kombo_order_id : null,
    createdAt: String(row.created_at),
    completedAt: typeof row.completed_at === 'string' ? row.completed_at : null,
  };
}

function mapDbTurn(row: Record<string, unknown>): AiHiringTurnRecord {
  return {
    id: String(row.id),
    sessionId: String(row.session_id),
    turnIndex: Number(row.turn_index ?? 0),
    speaker: row.speaker === 'candidate' ? 'candidate' : 'interviewer',
    transcript: String(row.transcript),
    scoreDelta: typeof row.score_delta === 'number' ? row.score_delta : null,
    notes: typeof row.notes === 'string' ? row.notes : null,
    createdAt: String(row.created_at),
  };
}

@Injectable()
export class AiHiringService {
  private readonly sessions = new Map<string, AiHiringSessionRecord>();
  private readonly turns = new Map<string, AiHiringTurnRecord[]>();

  private resolveProvider(): {
    apiKey: string;
    baseURL?: string;
    model: string;
    engine: 'groq_ai_sdk' | 'vercel_ai_sdk_v7';
  } | null {
    if (process.env.GROQ_API_KEY) {
      return {
        apiKey: process.env.GROQ_API_KEY,
        baseURL: process.env.GROQ_BASE_URL ?? 'https://api.groq.com/openai/v1',
        model: process.env.GROQ_MODEL ?? 'openai/gpt-oss-20b',
        engine: 'groq_ai_sdk',
      };
    }

    const apiKey = process.env.OMNIROUTE_API_KEY || process.env.OPENAI_API_KEY;
    if (!apiKey) return null;

    return {
      apiKey,
      ...(process.env.OMNIROUTE_BASE_URL ? { baseURL: process.env.OMNIROUTE_BASE_URL } : {}),
      model: process.env.OMNIROUTE_STANDARD_MODEL ?? 'gpt-4.1-mini',
      engine: 'vercel_ai_sdk_v7',
    };
  }

  private async resolveCreatorUuid(organizationId: string, actorUserId?: string): Promise<string | null> {
    if (actorUserId && UUID_PATTERN.test(actorUserId)) {
      return actorUserId;
    }
    const admin = getSupabaseAdminClient();
    if (!admin || !UUID_PATTERN.test(organizationId)) {
      return null;
    }
    const { data } = await admin
      .from('organization_memberships')
      .select('user_id')
      .eq('organization_id', organizationId)
      .limit(1)
      .maybeSingle();
    return typeof data?.user_id === 'string' && UUID_PATTERN.test(data.user_id) ? data.user_id : null;
  }

  private async generateOpeningPrompt(candidateName: string, roleTitle: string): Promise<{
    prompt: string;
    engine: 'groq_ai_sdk' | 'vercel_ai_sdk_v7' | 'local_interviewer_fallback';
  }> {
    const providerConfig = this.resolveProvider();
    if (providerConfig) {
      try {
        const provider = createOpenAI({
          apiKey: providerConfig.apiKey,
          ...(providerConfig.baseURL ? { baseURL: providerConfig.baseURL } : {}),
        });
        const result = await generateText({
          model: provider(providerConfig.model),
          abortSignal: AbortSignal.timeout(20_000),
          prompt: [
            `You are a calm, rigorous technical interviewer conducting a voice interview for the role "${roleTitle}".`,
            `Greet ${candidateName} concisely and ask one sharp opening technical architecture or problem-solving question (2-3 sentences max).`,
          ].join(' '),
        });
        const text = result.text?.trim();
        if (text) {
          return { prompt: text, engine: providerConfig.engine };
        }
      } catch (err) {
        console.warn('[ai-hiring] opening prompt Groq call failed, using fallback:', (err as Error).message);
      }
    }

    return {
      engine: 'local_interviewer_fallback',
      prompt: `Welcome ${candidateName}! Thanks for joining this ${roleTitle} voice interview. To kick off, walk me through a complex system or production bottleneck you owned end-to-end—what architectural trade-offs did you make, and how did you verify reliability under load?`,
    };
  }

  private evaluateTurnFallback(
    roleTitle: string,
    transcript: string,
    priorTurns: AiHiringTurnRecord[],
  ): z.infer<typeof TurnEvaluationOutputSchema> {
    const normalized = transcript.toLowerCase();
    const words = transcript.trim().split(/\s+/).filter(Boolean);
    const matchedSignals = TECHNICAL_SIGNAL_TERMS.filter((term) => normalized.includes(term));

    const depthScore = Math.min(55, Math.round((words.length / 45) * 55));
    const signalScore = Math.min(45, matchedSignals.length * 9);
    const scoreDelta = clampScore(Math.max(25, depthScore + signalScore));

    const notes =
      matchedSignals.length > 0
        ? `Strong technical signals (${matchedSignals.slice(0, 4).join(', ')}); ${words.length} words.`
        : `Provided ${words.length} words; probe deeper into architecture metrics and failure modes.`;

    const candidateCount = priorTurns.filter((t) => t.speaker === 'candidate').length;
    const baseQuestion = FOLLOW_UP_BANK[candidateCount % FOLLOW_UP_BANK.length]!;
    const followUpQuestion = `Thanks—building on that for the ${roleTitle} role: ${baseQuestion}`;

    return { scoreDelta, notes, followUpQuestion };
  }

  private async generateTurnEvaluation(
    session: AiHiringSessionRecord,
    candidateTranscript: string,
    priorTurns: AiHiringTurnRecord[],
  ): Promise<{
    evaluation: z.infer<typeof TurnEvaluationOutputSchema>;
    engine: 'groq_ai_sdk' | 'vercel_ai_sdk_v7' | 'local_interviewer_fallback';
  }> {
    const providerConfig = this.resolveProvider();
    if (providerConfig) {
      try {
        const provider = createOpenAI({
          apiKey: providerConfig.apiKey,
          ...(providerConfig.baseURL ? { baseURL: providerConfig.baseURL } : {}),
        });
        const historyText = priorTurns
          .slice(-8)
          .map((t) => `[Turn ${t.turnIndex} - ${t.speaker}]: ${t.transcript}`)
          .join('\n');

        const result = await generateText({
          model: provider(providerConfig.model),
          output: Output.object({ schema: TurnEvaluationOutputSchema }),
          abortSignal: AbortSignal.timeout(25_000),
          prompt: [
            `Evaluate the candidate's latest response in a "${session.roleTitle}" technical voice interview.`,
            'Return scoreDelta (0-100 integer), concise evaluator notes, and one probing followUpQuestion (2-3 sentences).',
            historyText ? `Recent transcript:\n${historyText}` : '',
            `Latest candidate answer: ${candidateTranscript}`,
          ]
            .filter(Boolean)
            .join('\n\n'),
        });

        if (result.output) {
          return { evaluation: result.output, engine: providerConfig.engine };
        }
      } catch (err) {
        console.warn('[ai-hiring] turn evaluation Groq call failed, using fallback:', (err as Error).message);
      }
    }

    return {
      evaluation: this.evaluateTurnFallback(session.roleTitle, candidateTranscript, priorTurns),
      engine: 'local_interviewer_fallback',
    };
  }

  private evaluateRubricFallback(
    session: AiHiringSessionRecord,
    turns: AiHiringTurnRecord[],
  ): z.infer<typeof RubricEvaluationOutputSchema> {
    const candidateTurns = turns.filter((t) => t.speaker === 'candidate');
    if (candidateTurns.length === 0) {
      return {
        rubricScores: { problemSolving: 0, technicalDepth: 0, communication: 0, systemDesign: 0 },
        overallScore: 0,
        recommendation: 'no_hire',
        summary: `No candidate responses were recorded for ${session.candidateName} (${session.roleTitle}).`,
      };
    }

    const avgTurnScore =
      candidateTurns.reduce((sum, t) => sum + (t.scoreDelta ?? 60), 0) / candidateTurns.length;
    const totalWords = candidateTurns.reduce(
      (sum, t) => sum + t.transcript.trim().split(/\s+/).filter(Boolean).length,
      0,
    );
    const combinedText = candidateTurns.map((t) => t.transcript.toLowerCase()).join(' ');
    const designTerms = ['scale', 'cache', 'queue', 'shard', 'failover', 'latency', 'schema', 'architecture'];
    const designHits = designTerms.filter((term) => combinedText.includes(term)).length;

    const problemSolving = clampScore(avgTurnScore);
    const technicalDepth = clampScore(avgTurnScore * 0.85 + Math.min(15, designHits * 4));
    const communication = clampScore(avgTurnScore * 0.75 + Math.min(25, (totalWords / candidateTurns.length / 40) * 25));
    const systemDesign = clampScore(avgTurnScore * 0.8 + Math.min(20, designHits * 5));
    const overallScore = clampScore((problemSolving + technicalDepth + communication + systemDesign) / 4);
    const recommendation = recommendationForScore(overallScore);

    return {
      rubricScores: { problemSolving, technicalDepth, communication, systemDesign },
      overallScore,
      recommendation,
      summary: `${session.candidateName} completed ${candidateTurns.length} response turn(s) for ${session.roleTitle} with an overall score of ${overallScore}/100 (${recommendation}).`,
    };
  }

  private async generateRubricEvaluation(
    session: AiHiringSessionRecord,
    turns: AiHiringTurnRecord[],
  ): Promise<{
    evaluation: z.infer<typeof RubricEvaluationOutputSchema>;
    engine: 'groq_ai_sdk' | 'vercel_ai_sdk_v7' | 'local_interviewer_fallback';
  }> {
    const providerConfig = this.resolveProvider();
    if (providerConfig && turns.some((t) => t.speaker === 'candidate')) {
      try {
        const provider = createOpenAI({
          apiKey: providerConfig.apiKey,
          ...(providerConfig.baseURL ? { baseURL: providerConfig.baseURL } : {}),
        });
        const transcriptText = turns
          .map(
            (t) =>
              `[Turn ${t.turnIndex} | ${t.speaker}${t.scoreDelta !== null ? ` | scoreDelta=${t.scoreDelta}` : ''}]: ${t.transcript}`,
          )
          .join('\n');

        const result = await generateText({
          model: provider(providerConfig.model),
          output: Output.object({ schema: RubricEvaluationOutputSchema }),
          abortSignal: AbortSignal.timeout(25_000),
          prompt: [
            `Aggregate this complete "${session.roleTitle}" technical voice interview for candidate "${session.candidateName}" into a structured 4-axis hiring rubric.`,
            'Score each axis (problemSolving, technicalDepth, communication, systemDesign) from 0 to 100, compute overallScore (0-100), select recommendation (strong_hire|hire|hold|no_hire), and write a crisp hiring summary.',
            `Full Interview Transcript:\n${transcriptText}`,
          ].join('\n\n'),
        });

        if (result.output) {
          return { evaluation: result.output, engine: providerConfig.engine };
        }
      } catch (err) {
        console.warn('[ai-hiring] rubric aggregation Groq call failed, using fallback:', (err as Error).message);
      }
    }

    return {
      evaluation: this.evaluateRubricFallback(session, turns),
      engine: 'local_interviewer_fallback',
    };
  }

  async listSessions(organizationId: string) {
    const validOrgId = parseWithBadRequest(z.string().uuid(), organizationId);
    const memorySessions = Array.from(this.sessions.values())
      .filter((s) => s.organizationId === validOrgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const admin = getSupabaseAdminClient();
    if (!admin) {
      return { sessions: memorySessions, persistenceMode: 'memory_preview' as const };
    }

    const { data, error } = await admin
      .from('ai_hiring_sessions')
      .select(
        'id, organization_id, created_by, candidate_name, candidate_email, role_title, room_id, voice_provider, status, rubric_scores, overall_score, recommendation, summary, kombo_order_id, created_at, completed_at',
      )
      .eq('organization_id', validOrgId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error || !Array.isArray(data)) {
      return { sessions: memorySessions, persistenceMode: 'memory_preview' as const };
    }

    const dbSessions = data.map((row) => mapDbSession(row as Record<string, unknown>));
    const seen = new Set(dbSessions.map((s) => s.id));
    return {
      sessions: [...dbSessions, ...memorySessions.filter((s) => !seen.has(s.id))],
      persistenceMode: 'supabase_db' as const,
    };
  }

  async createSession(rawInput: unknown, actorUserId?: string) {
    const input = parseWithBadRequest(CreateHiringSessionSchema, rawInput);
    const now = new Date().toISOString();
    const sessionId = randomUUID();
    const creatorUuid = await this.resolveCreatorUuid(input.organizationId, actorUserId);
    const { prompt: openingPrompt, engine } = await this.generateOpeningPrompt(
      input.candidateName,
      input.roleTitle,
    );

    const session: AiHiringSessionRecord = {
      id: sessionId,
      organizationId: input.organizationId,
      createdBy: creatorUuid ?? actorUserId ?? 'dev-preview',
      candidateName: input.candidateName,
      candidateEmail: input.candidateEmail ?? null,
      roleTitle: input.roleTitle,
      roomId: input.roomId,
      voiceProvider: input.voiceProvider,
      status: 'active',
      rubricScores: {},
      overallScore: null,
      recommendation: null,
      summary: null,
      komboOrderId: input.komboOrderId ?? null,
      createdAt: now,
      completedAt: null,
    };

    const openingTurn: AiHiringTurnRecord = {
      id: randomUUID(),
      sessionId,
      turnIndex: 0,
      speaker: 'interviewer',
      transcript: openingPrompt,
      scoreDelta: null,
      notes: null,
      createdAt: now,
    };

    this.sessions.set(sessionId, session);
    this.turns.set(sessionId, [openingTurn]);

    let persistenceMode: 'supabase_db' | 'memory_preview' = 'memory_preview';
    const admin = getSupabaseAdminClient();
    if (admin && creatorUuid) {
      const { error: sessionErr } = await admin.from('ai_hiring_sessions').insert({
        id: session.id,
        organization_id: session.organizationId,
        created_by: creatorUuid,
        candidate_name: session.candidateName,
        candidate_email: session.candidateEmail,
        role_title: session.roleTitle,
        room_id: session.roomId,
        voice_provider: session.voiceProvider,
        status: session.status,
        rubric_scores: session.rubricScores,
        kombo_order_id: session.komboOrderId,
        created_at: session.createdAt,
      });
      if (!sessionErr) {
        const { error: turnErr } = await admin.from('ai_hiring_turns').insert({
          id: openingTurn.id,
          session_id: openingTurn.sessionId,
          turn_index: openingTurn.turnIndex,
          speaker: openingTurn.speaker,
          transcript: openingTurn.transcript,
          score_delta: openingTurn.scoreDelta,
          notes: openingTurn.notes,
          created_at: openingTurn.createdAt,
        });
        if (!turnErr) {
          persistenceMode = 'supabase_db';
        } else {
          console.warn('[ai-hiring] ai_hiring_turns insert skipped:', turnErr.message);
        }
      } else {
        console.warn('[ai-hiring] ai_hiring_sessions insert skipped:', sessionErr.message);
      }
    }

    return {
      session,
      openingTurn,
      turns: [openingTurn],
      engine,
      persistenceMode,
    };
  }

  async resolveSessionById(sessionId: string, organizationId?: string): Promise<AiHiringSessionRecord | null> {
    const validSessionId = parseWithBadRequest(z.string().uuid(), sessionId);
    const admin = getSupabaseAdminClient();
    if (admin) {
      let query = admin
        .from('ai_hiring_sessions')
        .select(
          'id, organization_id, created_by, candidate_name, candidate_email, role_title, room_id, voice_provider, status, rubric_scores, overall_score, recommendation, summary, kombo_order_id, created_at, completed_at',
        )
        .eq('id', validSessionId);
      if (organizationId) {
        query = query.eq('organization_id', organizationId);
      }
      const { data, error } = await query.maybeSingle();
      if (!error && data) {
        const mapped = mapDbSession(data as Record<string, unknown>);
        this.sessions.set(mapped.id, mapped);
        return mapped;
      }
    }

    const mem = this.sessions.get(validSessionId) ?? null;
    if (mem && organizationId && mem.organizationId !== organizationId) {
      return null;
    }
    return mem;
  }

  private async listTurnsForSession(sessionId: string): Promise<{
    turns: AiHiringTurnRecord[];
    persisted: boolean;
  }> {
    const memTurns = [...(this.turns.get(sessionId) ?? [])].sort((a, b) => a.turnIndex - b.turnIndex);
    const admin = getSupabaseAdminClient();
    if (!admin) {
      return { turns: memTurns, persisted: false };
    }

    const { data, error } = await admin
      .from('ai_hiring_turns')
      .select('id, session_id, turn_index, speaker, transcript, score_delta, notes, created_at')
      .eq('session_id', sessionId)
      .order('turn_index', { ascending: true });

    if (error || !Array.isArray(data)) {
      return { turns: memTurns, persisted: false };
    }

    const dbTurns = data.map((row) => mapDbTurn(row as Record<string, unknown>));
    if (dbTurns.length === 0 && memTurns.length > 0) {
      return { turns: memTurns, persisted: false };
    }
    this.turns.set(sessionId, dbTurns);
    return { turns: dbTurns, persisted: true };
  }

  async getSession(organizationId: string, sessionId: string) {
    const validOrgId = parseWithBadRequest(z.string().uuid(), organizationId);
    const validSessionId = parseWithBadRequest(z.string().uuid(), sessionId);

    const session = await this.resolveSessionById(validSessionId, validOrgId);
    if (!session) {
      throw new NotFoundException('Hiring session not found');
    }

    const { turns, persisted } = await this.listTurnsForSession(validSessionId);
    return {
      session,
      turns,
      persistenceMode: persisted ? ('supabase_db' as const) : ('memory_preview' as const),
    };
  }

  async submitTurn(session: AiHiringSessionRecord, rawTranscript: string) {
    if (session.status !== 'active') {
      throw new BadRequestException('Interview session is already completed or cancelled');
    }

    const { turns: existingTurns } = await this.listTurnsForSession(session.id);
    const nextIndex = existingTurns.length > 0 ? Math.max(...existingTurns.map((t) => t.turnIndex)) + 1 : 0;
    const { evaluation, engine } = await this.generateTurnEvaluation(session, rawTranscript, existingTurns);

    const now = new Date().toISOString();
    const candidateTurn: AiHiringTurnRecord = {
      id: randomUUID(),
      sessionId: session.id,
      turnIndex: nextIndex,
      speaker: 'candidate',
      transcript: rawTranscript,
      scoreDelta: evaluation.scoreDelta,
      notes: evaluation.notes,
      createdAt: now,
    };

    const interviewerTurn: AiHiringTurnRecord = {
      id: randomUUID(),
      sessionId: session.id,
      turnIndex: nextIndex + 1,
      speaker: 'interviewer',
      transcript: evaluation.followUpQuestion,
      scoreDelta: null,
      notes: null,
      createdAt: new Date(Date.now() + 1).toISOString(),
    };

    const updatedTurns = [...existingTurns, candidateTurn, interviewerTurn];
    this.turns.set(session.id, updatedTurns);

    let persistenceMode: 'supabase_db' | 'memory_preview' = 'memory_preview';
    const admin = getSupabaseAdminClient();
    if (admin) {
      const { error } = await admin.from('ai_hiring_turns').insert([
        {
          id: candidateTurn.id,
          session_id: candidateTurn.sessionId,
          turn_index: candidateTurn.turnIndex,
          speaker: candidateTurn.speaker,
          transcript: candidateTurn.transcript,
          score_delta: candidateTurn.scoreDelta,
          notes: candidateTurn.notes,
          created_at: candidateTurn.createdAt,
        },
        {
          id: interviewerTurn.id,
          session_id: interviewerTurn.sessionId,
          turn_index: interviewerTurn.turnIndex,
          speaker: interviewerTurn.speaker,
          transcript: interviewerTurn.transcript,
          score_delta: interviewerTurn.scoreDelta,
          notes: interviewerTurn.notes,
          created_at: interviewerTurn.createdAt,
        },
      ]);
      if (!error) {
        persistenceMode = 'supabase_db';
      } else {
        console.warn('[ai-hiring] ai_hiring_turns batch insert skipped:', error.message);
      }
    }

    return {
      candidateTurn,
      interviewerTurn,
      turns: updatedTurns,
      engine,
      persistenceMode,
    };
  }

  async evaluateSession(session: AiHiringSessionRecord) {
    const { turns } = await this.listTurnsForSession(session.id);
    const { evaluation, engine } = await this.generateRubricEvaluation(session, turns);
    const completedAt = new Date().toISOString();

    const updatedSession: AiHiringSessionRecord = {
      ...session,
      status: 'completed',
      rubricScores: evaluation.rubricScores,
      overallScore: evaluation.overallScore,
      recommendation: evaluation.recommendation,
      summary: evaluation.summary,
      completedAt,
    };
    this.sessions.set(session.id, updatedSession);

    let persistenceMode: 'supabase_db' | 'memory_preview' = 'memory_preview';
    let outboxRecorded = false;
    const admin = getSupabaseAdminClient();
    if (admin) {
      const { error: updateErr } = await admin
        .from('ai_hiring_sessions')
        .update({
          status: 'completed',
          rubric_scores: evaluation.rubricScores,
          overall_score: evaluation.overallScore,
          recommendation: evaluation.recommendation,
          summary: evaluation.summary,
          completed_at: completedAt,
        })
        .eq('id', session.id);

      if (!updateErr) {
        persistenceMode = 'supabase_db';
      } else {
        console.warn('[ai-hiring] ai_hiring_sessions update skipped:', updateErr.message);
      }

      const { error: outboxErr } = await admin.from('outbox_events').insert({
        organization_id: session.organizationId,
        event_type: 'ai_hiring.completed',
        payload: {
          session_id: session.id,
          candidate_name: session.candidateName,
          candidate_email: session.candidateEmail,
          role_title: session.roleTitle,
          room_id: session.roomId,
          overall_score: evaluation.overallScore,
          recommendation: evaluation.recommendation,
          rubric_scores: evaluation.rubricScores,
          completed_at: completedAt,
        },
      });
      outboxRecorded = !outboxErr;
      if (outboxErr) {
        console.warn('[ai-hiring] outbox_events insert skipped:', outboxErr.message);
      }
    }

    return {
      session: updatedSession,
      evaluation,
      turns,
      outboxRecorded,
      engine,
      persistenceMode,
    };
  }

  async cancelSession(session: AiHiringSessionRecord) {
    if (session.status !== 'active') {
      throw new BadRequestException('Interview session is already completed or cancelled');
    }
    const cancelledAt = new Date().toISOString();
    const updatedSession: AiHiringSessionRecord = {
      ...session,
      status: 'cancelled',
      completedAt: cancelledAt,
    };
    this.sessions.set(session.id, updatedSession);
    const admin = getSupabaseAdminClient();
    if (admin) {
      const { error } = await admin
        .from('ai_hiring_sessions')
        .update({ status: 'cancelled', completed_at: cancelledAt })
        .eq('id', session.id)
        .eq('organization_id', session.organizationId)
        .eq('status', 'active');
      if (error) console.warn('[ai-hiring] ai_hiring_sessions cancellation skipped:', error.message);
    }
    return { session: updatedSession, persistenceMode: admin ? ('supabase_db' as const) : ('memory_preview' as const) };
  }
}

@ApiTags('AI Hiring')
@Controller('v1/ai/hiring')
export class AiHiringController {
  constructor(@Inject(AiHiringService) private readonly service: AiHiringService) {}

  @Get('sessions/:organizationId')
  @ApiOperation({ summary: 'List AI voice & rubric hiring sessions for an organization' })
  async listSessions(
    @Param('organizationId') organizationId: string,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    const validOrgId = parseWithBadRequest(z.string().uuid(), organizationId);
    await verifyWorkspaceAccess(req?.principal, validOrgId, STAFF_AND_HR_ROLES, 'analytics:read');
    return this.service.listSessions(validOrgId);
  }

  @Post('sessions')
  @ApiOperation({ summary: 'Launch a new AI voice interview session and record opening interviewer turn 0' })
  async createSession(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(CreateHiringSessionSchema, body);
    await verifyWorkspaceAccess(req?.principal, parsed.organizationId, STAFF_AND_HR_ROLES, 'courses:write');
    return this.service.createSession(parsed, req?.principal?.sub);
  }

  @Get('sessions/:organizationId/:sessionId')
  @ApiOperation({ summary: 'Fetch an AI hiring session with ordered interviewer/candidate turns' })
  async getSession(
    @Param('organizationId') organizationId: string,
    @Param('sessionId') sessionId: string,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    const validOrgId = parseWithBadRequest(z.string().uuid(), organizationId);
    const validSessionId = parseWithBadRequest(z.string().uuid(), sessionId);
    await verifyWorkspaceAccess(req?.principal, validOrgId, STAFF_AND_HR_ROLES, 'analytics:read');
    return this.service.getSession(validOrgId, validSessionId);
  }

  @Post('sessions/:sessionId/turn')
  @ApiOperation({ summary: 'Record candidate transcript turn, score it, and generate next interviewer follow-up' })
  async submitTurn(
    @Param('sessionId') sessionId: string,
    @Body() body: unknown,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    const validSessionId = parseWithBadRequest(z.string().uuid(), sessionId);
    const parsed = parseWithBadRequest(SubmitHiringTurnSchema, body);
    if (!req?.principal) {
      throw new UnauthorizedException('Authentication required');
    }
    const session = await this.service.resolveSessionById(validSessionId);
    if (!session) {
      throw new NotFoundException('Hiring session not found');
    }
    if (parsed.organizationId && parsed.organizationId !== session.organizationId) {
      throw new ForbiddenException('Session does not belong to the requested organization');
    }
    await verifyWorkspaceAccess(req.principal, session.organizationId, STAFF_AND_HR_ROLES, 'courses:write');
    return this.service.submitTurn(session, parsed.transcript);
  }

  @Post('sessions/:sessionId/evaluate')
  @ApiOperation({ summary: 'Aggregate interview turns into 4-axis rubric scores, mark completed, and emit outbox event' })
  async evaluateSession(
    @Param('sessionId') sessionId: string,
    @Body() body: unknown = {},
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    const validSessionId = parseWithBadRequest(z.string().uuid(), sessionId);
    const parsed = parseWithBadRequest(EvaluateHiringSessionSchema, body ?? {});
    if (!req?.principal) {
      throw new UnauthorizedException('Authentication required');
    }
    const session = await this.service.resolveSessionById(validSessionId);
    if (!session) {
      throw new NotFoundException('Hiring session not found');
    }
    if (parsed.organizationId && parsed.organizationId !== session.organizationId) {
      throw new ForbiddenException('Session does not belong to the requested organization');
    }
    await verifyWorkspaceAccess(req.principal, session.organizationId, STAFF_AND_HR_ROLES, 'courses:write');
    return this.service.evaluateSession(session);
  }

  @Post('sessions/:sessionId/cancel')
  @ApiOperation({ summary: 'Cancel an active AI hiring session and stop accepting candidate turns' })
  async cancelSession(
    @Param('sessionId') sessionId: string,
    @Body() body: unknown = {},
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    const validSessionId = parseWithBadRequest(z.string().uuid(), sessionId);
    const parsed = parseWithBadRequest(EvaluateHiringSessionSchema, body ?? {});
    if (!req?.principal) throw new UnauthorizedException('Authentication required');
    const session = await this.service.resolveSessionById(validSessionId);
    if (!session) throw new NotFoundException('Hiring session not found');
    if (parsed.organizationId && parsed.organizationId !== session.organizationId) {
      throw new ForbiddenException('Session does not belong to the requested organization');
    }
    await verifyWorkspaceAccess(req.principal, session.organizationId, STAFF_AND_HR_ROLES, 'courses:write');
    return this.service.cancelSession(session);
  }
}
