import { createHmac, timingSafeEqual, createHash } from 'node:crypto';
import { Body, Controller, Get, Inject, Injectable, Param, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type ProctoringTier,
  ProctoringTierSchema,
  type RecordProctoringEvent,
  RecordProctoringEventSchema,
} from '@mentrily/contracts';
import { z } from 'zod';
import { type RequestPrincipal } from '../../common/api-auth.guard.js';
import { getSupabaseAdminClient } from '../../common/supabase-admin.js';
import { STAFF_AND_HR_ROLES, verifyWorkspaceAccess } from '../../common/tenant-access.js';
import { parseWithBadRequest } from '../../common/zod-body.js';

const TIER_ALLOWED_SOURCES: Record<ProctoringTier, ReadonlySet<string>> = {
  BASIC_EVENT_MONITORING: new Set(['SKILIQ_SDK', 'CLIPBOARD_GUARD']),
  AI_PROCTORED: new Set(['SKILIQ_SDK', 'CLIPBOARD_GUARD', 'MEDIAPIPE_VISION', 'SILERO_VAD']),
  RESERVED_LIVE_MONITORING: new Set([
    'SKILIQ_SDK',
    'CLIPBOARD_GUARD',
    'MEDIAPIPE_VISION',
    'SILERO_VAD',
    'SEB_JS_API',
    'ELECTRON_IPC',
  ]),
};

const MintTicketSchema = z.object({
  sessionId: z.string().uuid(),
  role: z.enum(['member', 'proctor', 'hr_interviewer']).default('member'),
});

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class ProctoringPolicyService {
  getPolicy(rawTier: string) {
    const tier = parseWithBadRequest(ProctoringTierSchema, rawTier);
    const realtimeConfigured = Boolean(
      (process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL) &&
      (process.env.SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
    );
    return {
      tier,
      allowedSources: Array.from(TIER_ALLOWED_SOURCES[tier]),
      clientPackage: '@skilliq/proctoring-sdk',
      primaryTransport: realtimeConfigured ? ('supabase_realtime_broadcast' as const) : ('go_proctoring_ws' as const),
      backupTransport: 'go_proctoring_ws' as const,
      channelPattern: 'proctor:room:{sessionId}',
      presenceEnabled: realtimeConfigured,
      wsNamespace: process.env.PROCTORING_WS_URL ?? 'ws://localhost:4100/proctoring',
      webcamStaggerMs: tier === 'BASIC_EVENT_MONITORING' ? null : { face: 600, object: 1200 },
      sessionRecordingDisabledForAnalytics: true,
    };
  }

  validateSignal(tier: ProctoringTier, input: RecordProctoringEvent) {
    const parsed = parseWithBadRequest(RecordProctoringEventSchema, input);
    const allowed = TIER_ALLOWED_SOURCES[tier].has(parsed.signalSource);
    return {
      accepted: allowed,
      reason: allowed ? 'ok' : `Signal source ${parsed.signalSource} is not enabled for ${tier}`,
      event: parsed,
    };
  }

  /** Persists accepted signals into Postgres proctoring_events + outbox_events when session row exists. */
  async persistEventIfSessionExists(parsed: RecordProctoringEvent, actorUserId?: string): Promise<void> {
    const admin = getSupabaseAdminClient();
    if (!admin || !actorUserId || !UUID_PATTERN.test(actorUserId)) {
      return;
    }
    const { data: session } = await admin
      .from('proctoring_sessions')
      .select('id, organization_id, user_id, warning_count')
      .eq('id', parsed.sessionId)
      .maybeSingle();

    if (!session || session.user_id !== actorUserId) {
      return;
    }

    await admin.from('proctoring_events').insert({
      session_id: parsed.sessionId,
      organization_id: session.organization_id,
      user_id: actorUserId,
      signal_source: parsed.signalSource,
      event_type: parsed.eventType,
      severity: parsed.severity,
      metadata: parsed.metadata,
    });

    if (parsed.severity === 'warning' || parsed.severity === 'critical') {
      await admin
        .from('proctoring_sessions')
        .update({ warning_count: Number(session.warning_count ?? 0) + 1 })
        .eq('id', parsed.sessionId);
    }

    await admin.from('outbox_events').insert({
      organization_id: session.organization_id,
      event_type: 'proctoring.event.recorded',
      payload: {
        session_id: parsed.sessionId,
        signal_source: parsed.signalSource,
        event_type: parsed.eventType,
        severity: parsed.severity,
      },
    });
  }

  /** Lists persisted proctoring audit events scoped by organization & session for invigilator review. */
  async listAuditEvents(organizationId: string, sessionId: string) {
    const admin = getSupabaseAdminClient();
    if (!admin || !UUID_PATTERN.test(organizationId) || !UUID_PATTERN.test(sessionId)) {
      return { persisted: false, events: [] as Array<Record<string, unknown>> };
    }
    const { data, error } = await admin
      .from('proctoring_events')
      .select('id, session_id, user_id, signal_source, event_type, severity, metadata, created_at')
      .eq('organization_id', organizationId)
      .eq('session_id', sessionId)
      .order('created_at', { ascending: false })
      .limit(40);
    if (error) {
      return { persisted: true, events: [] as Array<Record<string, unknown>> };
    }
    return { persisted: true, events: data ?? [] };
  }

  /** Verifies Safe Exam Browser BrowserExamKey / ConfigKey SHA-256 hash safely. */
  verifySebHash(requestUrl: string, expectedKeyHex: string, providedHashHex: string): boolean {
    if (!requestUrl || !expectedKeyHex || !/^[0-9a-f]{64}$/i.test(providedHashHex)) {
      return false;
    }
    const digest = createHash('sha256').update(`${requestUrl}${expectedKeyHex}`).digest('hex');
    const expectedBuf = Buffer.from(digest, 'utf8');
    const actualBuf = Buffer.from(providedHashHex.toLowerCase(), 'utf8');
    return expectedBuf.length === actualBuf.length && timingSafeEqual(expectedBuf, actualBuf);
  }

  /** Mints a short-lived HS256 JWT consumable by services/proctoring-ws Go backup gateway. */
  mintSocketTicket(sub: string, sessionId: string, role = 'member', ttlSeconds = 3600): string {
    const secret = process.env.PROCTORING_JWT_SECRET;
    if (!secret && process.env.NODE_ENV === 'production') {
      throw new Error('PROCTORING_JWT_SECRET must be set in production');
    }
    const resolvedSecret = secret ?? 'dev-proctoring-secret-change-me';
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    const payload = Buffer.from(JSON.stringify({ sub, session_id: sessionId, role, exp })).toString('base64url');
    const sig = createHmac('sha256', resolvedSecret).update(`${header}.${payload}`).digest('base64url');
    return `${header}.${payload}.${sig}`;
  }
}

@ApiTags('Proctoring')
@Controller('v1/proctoring')
export class ProctoringController {
  constructor(@Inject(ProctoringPolicyService) private readonly service: ProctoringPolicyService) {}

  @Get('policy/:tier')
  @ApiOperation({ summary: 'Get hybrid Supabase Realtime + Go WS policy for @skilliq/proctoring-sdk' })
  getPolicy(@Param('tier') tier: string) {
    return this.service.getPolicy(tier);
  }

  @Post('tickets')
  @ApiOperation({ summary: 'Mint short-lived HS256 backup WebSocket ticket bound to caller identity' })
  createTicket(
    @Req() req: { principal?: { sub: string; role?: string } },
    @Body() body: unknown,
  ) {
    const parsed = parseWithBadRequest(MintTicketSchema, body);
    const sub = req.principal?.sub ?? 'anonymous-dev';
    const allowedRole = req.principal?.role === 'proctor' || req.principal?.role === 'admin' ? parsed.role : 'member';
    return {
      wsUrl: process.env.PROCTORING_WS_URL ?? 'ws://localhost:4100/proctoring',
      token: this.service.mintSocketTicket(sub, parsed.sessionId, allowedRole),
    };
  }

  @Post('events')
  @ApiOperation({ summary: 'Validate and ingest proctoring signal against active tier policy + Postgres audit' })
  recordEvent(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const schema = z.object({
      tier: ProctoringTierSchema.default('AI_PROCTORED'),
      skipPersist: z.boolean().optional(),
      event: RecordProctoringEventSchema,
    });
    const parsed = parseWithBadRequest(schema, body);
    const result = this.service.validateSignal(parsed.tier, parsed.event);
    if (result.accepted && !parsed.skipPersist && req?.principal?.sub) {
      void this.service.persistEventIfSessionExists(parsed.event, req.principal.sub);
    }
    return result;
  }

  @Get('audit/:organizationId/:sessionId')
  @ApiOperation({ summary: 'Read persisted Postgres proctoring_events for a verified organization session' })
  async auditSession(
    @Param('organizationId') organizationId: string,
    @Param('sessionId') sessionId: string,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, organizationId, STAFF_AND_HR_ROLES);
    }
    return this.service.listAuditEvents(organizationId, sessionId);
  }

  @Post('verify-seb')
  @ApiOperation({ summary: 'Verify Safe Exam Browser BrowserExamKey / ConfigKey SHA-256 hash' })
  verifySeb(@Body() body: unknown) {
    const schema = z.object({
      requestUrl: z.string().url(),
      providedHashHex: z.string().min(1),
    });
    const parsed = parseWithBadRequest(schema, body);
    const expectedKey = process.env.SEB_BROWSER_EXAM_KEY ?? '';
    return {
      configured: Boolean(expectedKey),
      verified: this.service.verifySebHash(parsed.requestUrl, expectedKey, parsed.providedHashHex),
    };
  }
}
