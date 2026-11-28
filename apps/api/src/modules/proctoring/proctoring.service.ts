import { createHmac, timingSafeEqual, createHash } from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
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
import {
  type ProctoringTier,
  ProctoringTierSchema,
  type RecordProctoringEvent,
  RecordProctoringEventSchema,
} from '@mentrily/contracts';
import { z } from 'zod';
import { type RequestPrincipal } from '../../common/api-auth.guard.js';
import { getSupabaseAdminClient } from '../../common/supabase-admin.js';
import { assertPrincipalScope, STAFF_AND_HR_ROLES, verifyWorkspaceAccess } from '../../common/tenant-access.js';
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
  organizationId: z.string().uuid().optional(),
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

  /** Resolves the authorized WebSocket ticket role via JWT claims or organization_memberships lookup. */
  async resolveTicketRole(
    principal: RequestPrincipal | undefined,
    sessionId: string,
    organizationId: string | undefined,
    requestedRole: 'member' | 'proctor' | 'hr_interviewer',
  ): Promise<'member' | 'proctor' | 'hr_interviewer'> {
    if (requestedRole === 'member') return 'member';
    if (principal?.role === 'proctor' || principal?.role === 'admin' || principal?.isDevPreview) {
      return requestedRole;
    }
    if (!principal) return 'member';

    let targetOrgId = organizationId;
    if (!targetOrgId) {
      const admin = getSupabaseAdminClient();
      if (admin && UUID_PATTERN.test(sessionId)) {
        const { data: session } = await admin
          .from('proctoring_sessions')
          .select('organization_id')
          .eq('id', sessionId)
          .maybeSingle();
        if (typeof session?.organization_id === 'string') {
          targetOrgId = session.organization_id;
        }
      }
    }

    if (!targetOrgId || !UUID_PATTERN.test(targetOrgId)) {
      return 'member';
    }

    try {
      await verifyWorkspaceAccess(principal, targetOrgId, STAFF_AND_HR_ROLES, 'proctoring:write');
      return requestedRole;
    } catch {
      return 'member';
    }
  }

  /** Persists accepted signals into Postgres proctoring_events + outbox_events when active session row exists. */
  async persistEventIfSessionExists(
    parsed: RecordProctoringEvent,
    actorUserId?: string,
  ): Promise<{ persisted: boolean; warningCount?: number; sessionStatus?: string }> {
    const admin = getSupabaseAdminClient();
    if (!admin || !actorUserId || !UUID_PATTERN.test(actorUserId)) {
      return { persisted: false };
    }
    const { data: session } = await admin
      .from('proctoring_sessions')
      .select('id, assessment_id, organization_id, user_id, status, warning_count')
      .eq('id', parsed.sessionId)
      .maybeSingle();

    if (!session || session.user_id !== actorUserId || session.status !== 'active') {
      return {
        persisted: false,
        ...(typeof session?.warning_count === 'number' ? { warningCount: session.warning_count } : {}),
        ...(typeof session?.status === 'string' ? { sessionStatus: session.status } : {}),
      };
    }

    const { data: assessment } = await admin
      .from('assessments')
      .select('max_warnings')
      .eq('id', session.assessment_id)
      .maybeSingle();
    const maxWarnings = Number(assessment?.max_warnings ?? 5);

    await admin.from('proctoring_events').insert({
      session_id: parsed.sessionId,
      organization_id: session.organization_id,
      user_id: actorUserId,
      signal_source: parsed.signalSource,
      event_type: parsed.eventType,
      severity: parsed.severity,
      metadata: parsed.metadata,
    });

    const currentWarnings = Number(session.warning_count ?? 0);
    let nextWarningCount = currentWarnings;
    let nextStatus = String(session.status);

    if (parsed.severity === 'warning' || parsed.severity === 'critical') {
      nextWarningCount = currentWarnings + 1;
      const shouldTerminate = nextWarningCount >= maxWarnings;
      nextStatus = shouldTerminate ? 'terminated' : 'active';
      await admin
        .from('proctoring_sessions')
        .update({
          warning_count: nextWarningCount,
          ...(shouldTerminate ? { status: 'terminated', ended_at: new Date().toISOString() } : {}),
        })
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
        warning_count: nextWarningCount,
        status: nextStatus,
      },
    });

    return {
      persisted: true,
      warningCount: nextWarningCount,
      sessionStatus: nextStatus,
    };
  }

  /** Lists persisted proctoring session summary & audit events scoped by organization & session for invigilator review. */
  async listAuditEvents(organizationId: string, sessionId: string) {
    const admin = getSupabaseAdminClient();
    if (!admin || !UUID_PATTERN.test(organizationId) || !UUID_PATTERN.test(sessionId)) {
      return { persisted: false, session: null, events: [] as Array<Record<string, unknown>> };
    }
    const [{ data: sessionRow }, { data, error }] = await Promise.all([
      admin
        .from('proctoring_sessions')
        .select('id, status, warning_count, started_at, ended_at, assessments(title, proctoring_tier, max_warnings)')
        .eq('organization_id', organizationId)
        .eq('id', sessionId)
        .maybeSingle(),
      admin
        .from('proctoring_events')
        .select('id, session_id, user_id, signal_source, event_type, severity, metadata, created_at')
        .eq('organization_id', organizationId)
        .eq('session_id', sessionId)
        .order('created_at', { ascending: false })
        .limit(40),
    ]);

    const assessmentInfo =
      sessionRow?.assessments && !Array.isArray(sessionRow.assessments)
        ? (sessionRow.assessments as { title?: string; proctoring_tier?: string; max_warnings?: number })
        : null;

    return {
      persisted: true,
      session: sessionRow
        ? {
            id: String(sessionRow.id),
            status: String(sessionRow.status),
            warningCount: Number(sessionRow.warning_count ?? 0),
            maxWarnings: Number(assessmentInfo?.max_warnings ?? 5),
            title: assessmentInfo?.title ?? 'Assessment Session',
            tier: assessmentInfo?.proctoring_tier ?? 'AI_PROCTORED',
            startedAt: sessionRow.started_at,
            endedAt: sessionRow.ended_at,
          }
        : null,
      events: error ? [] : (data ?? []),
    };
  }

  /** Lists recent proctoring_sessions for an organization for the invigilator session picker. */
  async listSessions(organizationId: string) {
    const admin = getSupabaseAdminClient();
    if (!admin || !UUID_PATTERN.test(organizationId)) {
      return { persisted: false, sessions: [] as Array<Record<string, unknown>> };
    }

    const { data, error } = await admin
      .from('proctoring_sessions')
      .select('id, status, warning_count, started_at, ended_at, user_id, assessments(title, proctoring_tier, max_warnings)')
      .eq('organization_id', organizationId)
      .order('started_at', { ascending: false })
      .limit(25);

    if (error || !Array.isArray(data)) {
      return { persisted: !error, sessions: [] as Array<Record<string, unknown>> };
    }

    const sessions = data.map((row) => {
      const assessmentInfo =
        row.assessments && !Array.isArray(row.assessments)
          ? (row.assessments as { title?: string; proctoring_tier?: string; max_warnings?: number })
          : null;
      return {
        id: String(row.id),
        status: String(row.status),
        warning_count: Number(row.warning_count ?? 0),
        started_at: row.started_at ? String(row.started_at) : null,
        ended_at: row.ended_at ? String(row.ended_at) : null,
        user_id: String(row.user_id),
        ...(assessmentInfo?.title ? { title: assessmentInfo.title } : {}),
        ...(assessmentInfo?.proctoring_tier ? { tier: assessmentInfo.proctoring_tier } : {}),
      };
    });

    return { persisted: true, sessions };
  }

  /** Remotely terminates an active proctoring session and emits a transactional outbox event. */
  async terminateSession(
    sessionId: string,
    principal?: RequestPrincipal,
    reason?: string,
    enforceAccess = false,
  ) {
    const validSessionId = parseWithBadRequest(z.string().uuid(), sessionId);
    if (enforceAccess && !principal) {
      throw new UnauthorizedException('Authentication required');
    }
    if (enforceAccess) {
      assertPrincipalScope(principal, 'proctoring:write');
    }

    const admin = getSupabaseAdminClient();
    if (!admin) {
      return {
        persisted: false,
        terminated: false,
        sessionId: validSessionId,
        status: 'unavailable',
      };
    }

    const { data: session, error: fetchError } = await admin
      .from('proctoring_sessions')
      .select('id, organization_id, user_id, status, warning_count, ended_at')
      .eq('id', validSessionId)
      .maybeSingle();

    if (fetchError || !session) {
      throw new NotFoundException('Proctoring session not found');
    }

    if (enforceAccess) {
      await verifyWorkspaceAccess(
        principal,
        String(session.organization_id),
        STAFF_AND_HR_ROLES,
        'proctoring:write',
      );
    }

    if (session.status !== 'active') {
      return {
        persisted: true,
        terminated: false,
        alreadyClosed: true,
        sessionId: String(session.id),
        status: String(session.status),
        endedAt: session.ended_at ? String(session.ended_at) : null,
      };
    }

    const endedAt = new Date().toISOString();
    const { error: updateError } = await admin
      .from('proctoring_sessions')
      .update({ status: 'terminated', ended_at: endedAt })
      .eq('id', validSessionId);

    if (updateError) {
      throw new BadRequestException(updateError.message || 'Failed to terminate proctoring session');
    }

    await admin.from('outbox_events').insert({
      organization_id: session.organization_id,
      event_type: 'proctoring.session_terminated',
      payload: {
        sessionId: validSessionId,
        userId: session.user_id,
        warningCount: Number(session.warning_count ?? 0),
        terminatedBy: principal?.sub ?? 'system',
        ...(reason ? { reason } : {}),
      },
    });

    return {
      persisted: true,
      terminated: true,
      sessionId: validSessionId,
      status: 'terminated' as const,
      endedAt,
    };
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
  async createTicket(
    @Req() req: { principal?: RequestPrincipal },
    @Body() body: unknown,
  ) {
    const parsed = parseWithBadRequest(MintTicketSchema, body);
    if (req.principal?.role === 'api_key') {
      if (parsed.role === 'member') {
        const scopes = Array.isArray(req.principal.scopes) ? req.principal.scopes : [];
        if (!scopes.includes('proctoring:write')) {
          assertPrincipalScope(req.principal, 'courses:read');
        }
      } else {
        assertPrincipalScope(req.principal, 'proctoring:write');
      }
    }
    const sub = req.principal?.sub ?? 'anonymous-dev';
    const allowedRole = await this.service.resolveTicketRole(
      req.principal,
      parsed.sessionId,
      parsed.organizationId,
      parsed.role,
    );
    return {
      wsUrl: process.env.PROCTORING_WS_URL ?? 'ws://localhost:4100/proctoring',
      token: this.service.mintSocketTicket(sub, parsed.sessionId, allowedRole),
    };
  }

  @Post('events')
  @ApiOperation({ summary: 'Validate and ingest proctoring signal against active tier policy + Postgres audit' })
  async recordEvent(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    assertPrincipalScope(req?.principal, 'proctoring:write');
    const schema = z.object({
      tier: ProctoringTierSchema.default('AI_PROCTORED'),
      skipPersist: z.boolean().optional(),
      event: RecordProctoringEventSchema,
    });
    const parsed = parseWithBadRequest(schema, body);
    const result = this.service.validateSignal(parsed.tier, parsed.event);
    if (result.accepted && !parsed.skipPersist && req?.principal?.sub) {
      const persisted = await this.service.persistEventIfSessionExists(parsed.event, req.principal.sub);
      return { ...result, ...persisted };
    }
    return result;
  }

  @Get('sessions/:organizationId')
  @ApiOperation({ summary: 'List recent proctoring sessions for an organization for invigilator selection' })
  async listSessions(
    @Param('organizationId') organizationId: string,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, organizationId, STAFF_AND_HR_ROLES, 'analytics:read');
    }
    return this.service.listSessions(organizationId);
  }

  @Post('sessions/:sessionId/terminate')
  @ApiOperation({ summary: 'Remote terminate an active proctoring session and write an outbox event' })
  async terminateSession(
    @Param('sessionId') sessionId: string,
    @Body() body?: unknown,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    const parsedBody =
      body !== undefined && body !== null
        ? parseWithBadRequest(z.object({ reason: z.string().trim().max(300).optional() }), body)
        : {};
    return this.service.terminateSession(
      sessionId,
      req !== undefined ? req.principal : undefined,
      parsedBody.reason,
      req !== undefined,
    );
  }

  @Get('audit/:organizationId/:sessionId')
  @ApiOperation({ summary: 'Read persisted Postgres proctoring_events for a verified organization session' })
  async auditSession(
    @Param('organizationId') organizationId: string,
    @Param('sessionId') sessionId: string,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, organizationId, STAFF_AND_HR_ROLES, 'analytics:read');
    }
    return this.service.listAuditEvents(organizationId, sessionId);
  }

  @Post('verify-seb')
  @ApiOperation({ summary: 'Verify Safe Exam Browser BrowserExamKey / ConfigKey SHA-256 hash' })
  verifySeb(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    assertPrincipalScope(req?.principal, 'proctoring:write');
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
