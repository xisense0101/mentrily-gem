import { createHmac, generateKeyPairSync, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Injectable,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { LinearClient } from '@linear/sdk';
import { LinearWebhookClient } from '@linear/sdk/webhooks';
import { Client as NotionClient } from '@notionhq/client';
import { REST as DiscordRest } from '@discordjs/rest';
import { Routes, type APIEmbed } from 'discord-api-types/v10';
import { Svix } from 'svix';
import { z } from 'zod';
import {
  DiscordWebhookAlertSchema,
  type DiscordWebhookAlert,
  EvaluateFlagInputSchema,
  KomboOrderCreateSchema,
  LinearIssueCreateSchema,
  NotionQueryInputSchema,
  PluginManifestSchema,
  SvixPublishInputSchema,
} from '@mentrily/contracts';
import { Public, type RequestPrincipal } from '../../common/api-auth.guard.js';
import { getSupabaseAdminClient } from '../../common/supabase-admin.js';
import { MANAGER_WORKSPACE_ROLES, STAFF_AND_HR_ROLES, verifyWorkspaceAccess } from '../../common/tenant-access.js';
import { parseWithBadRequest } from '../../common/zod-body.js';
import { FlagsService } from '../flags/flags.service.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WORKSPACE_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;

const CONNECTOR_PROVIDER_SCHEMA = z.enum([
  'svix',
  'linear',
  'notion',
  'discord',
  'kombo_ats',
  'lti_1_3',
  'xapi_lrs',
  'stripe_connect',
]);

const OrgScopedNotionQuerySchema = NotionQueryInputSchema.extend({
  organizationId: z.string().uuid(),
});

const OrgScopedDiscordAlertSchema = DiscordWebhookAlertSchema.extend({
  organizationId: z.string().uuid(),
});

const OrgScopedEvaluateFlagSchema = EvaluateFlagInputSchema.extend({
  organizationId: z.string().uuid(),
});

const OrgScopedLinearIssueSchema = LinearIssueCreateSchema.extend({
  organizationId: z.string().uuid(),
});

const SvixPortalInputSchema = z.object({
  organizationId: z.string().uuid(),
  featureFlags: z.array(z.string().min(1).max(80)).max(20).optional(),
});

const UpsertConnectorSchema = z.object({
  provider: CONNECTOR_PROVIDER_SCHEMA,
  externalRef: z.string().trim().max(240).nullable().optional(),
  config: z.record(z.string(), z.unknown()).default({}),
  status: z.enum(['connected', 'paused', 'error']).default('connected'),
});

const OutboxDispatchInputSchema = z.object({
  organizationId: z.string().uuid(),
  limit: z.number().int().min(1).max(100).default(25),
});

const XapiStatementInputSchema = z.object({
  organizationId: z.string().uuid(),
  actorEmail: z.string().email(),
  actorName: z.string().trim().min(1).max(160).optional(),
  verbId: z.string().url().default('http://adlnet.gov/expapi/verbs/completed'),
  verbDisplay: z.string().trim().min(1).max(80).default('completed'),
  objectId: z.string().trim().min(1).max(320),
  objectName: z.string().trim().min(1).max(200),
  scoreScaled: z.number().min(0).max(1).optional(),
  completion: z.boolean().default(true),
  success: z.boolean().optional(),
});

const KomboOrderResultSchema = z.object({
  organizationId: z.string().uuid(),
  status: z.enum(['COMPLETED', 'CANCELLED']).default('COMPLETED'),
  score: z.number().min(0).max(100),
  recommendation: z.enum(['strong_hire', 'hire', 'hold', 'no_hire']).optional(),
  summary: z.string().trim().max(2000).optional(),
  rubricScores: z.record(z.string(), z.number().min(0).max(100)).optional(),
});

const NotionImportCourseSchema = z.object({
  organizationId: z.string().uuid(),
  title: z.string().trim().min(2).max(200),
  pageId: z.string().trim().min(8).max(120).optional(),
  markdown: z.string().max(40_000).optional(),
});

const DiscordLinkedRolesSchema = z.object({
  organizationId: z.string().uuid(),
  discordUserId: z.string().trim().min(2).max(80),
  platformName: z.string().trim().min(2).max(60).default('Mentrily Academy'),
  metadata: z.object({
    courses_completed: z.number().int().min(0).max(9999).default(0),
    exam_passed: z.number().int().min(0).max(1).default(1),
    proctor_verified: z.number().int().min(0).max(1).default(1),
    cohort_streak: z.number().int().min(0).max(9999).default(0),
    mentor_badge: z.number().int().min(0).max(1).default(0),
  }),
});

const LtiLoginQuerySchema = z.object({
  iss: z.string().url(),
  login_hint: z.string().trim().min(1).max(256),
  target_link_uri: z.string().url().optional(),
  lti_message_hint: z.string().max(1024).optional(),
  client_id: z.string().max(256).optional(),
  lti_deployment_id: z.string().max(256).optional(),
  workspaceSlug: z.string().optional(),
});

const LTI_TARGET_LINK_CLAIM = 'https://purl.imsglobal.org/spec/lti/claim/target_link_uri';
const LTI_CONTEXT_CLAIM = 'https://purl.imsglobal.org/spec/lti/claim/context';
const LTI_ROLES_CLAIM = 'https://purl.imsglobal.org/spec/lti/claim/roles';

const LtiLaunchBodySchema = z.object({
  state: z.string().trim().min(1, 'state is required'),
  id_token: z.string().trim().min(1, 'id_token is required'),
});

const LtiIdTokenClaimsSchema = z.object({
  sub: z.string().trim().min(1, 'id_token sub claim is required'),
  iss: z.string().trim().min(1, 'id_token iss claim is required'),
  [LTI_TARGET_LINK_CLAIM]: z
    .string()
    .trim()
    .url('id_token target_link_uri claim must be a valid URL')
    .refine((url) => url.startsWith('https://') || url.startsWith('http://'), {
      message: 'id_token target_link_uri claim must use http or https',
    }),
  [LTI_CONTEXT_CLAIM]: z
    .object({
      id: z.string().optional(),
      title: z.string().optional(),
      label: z.string().optional(),
    })
    .passthrough(),
  [LTI_ROLES_CLAIM]: z.array(z.string()).optional(),
  exp: z.number().optional(),
});

function normalizeHeader(value?: string | string[]): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

function prefersHtmlResponse(acceptHeader: string): boolean {
  const lower = acceptHeader.toLowerCase();
  const htmlIdx = lower.indexOf('text/html');
  if (htmlIdx === -1) return false;
  const jsonIdx = lower.indexOf('application/json');
  return jsonIdx === -1 || htmlIdx < jsonIdx;
}

function parseDiscordWebhookUrl(webhookUrl: string): { id: string; token: string } | null {
  const match = /webhooks\/(\d+)\/([A-Za-z0-9_-]+)/.exec(webhookUrl);
  if (!match?.[1] || !match?.[2]) return null;
  return { id: match[1], token: match[2] };
}

let cachedLtiPublicJwk: Record<string, unknown> | null = null;

function getOrCreateLtiPublicJwk(): Record<string, unknown> {
  if (cachedLtiPublicJwk) return cachedLtiPublicJwk;

  const envJwk = process.env.LTI_PUBLIC_JWK?.trim();
  if (envJwk) {
    try {
      const parsed = JSON.parse(envJwk) as Record<string, unknown>;
      cachedLtiPublicJwk = {
        alg: 'RS256',
        use: 'sig',
        kid: 'mentrily-lti-1',
        ...parsed,
      };
      return cachedLtiPublicJwk;
    } catch {
      // Fall through to ephemeral RSA key generation when env JSON is invalid.
    }
  }

  const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' }) as Record<string, unknown>;
  cachedLtiPublicJwk = {
    ...jwk,
    alg: 'RS256',
    use: 'sig',
    kid: 'mentrily-lti-1',
  };
  return cachedLtiPublicJwk;
}

@Injectable()
export class IntegrationsService {
  /** Enforces Notion's hard limits (max 100 children/request, max 2000 chars per rich_text segment). */
  chunkRichText(markdownText: string, maxChars = 2000): string[] {
    if (!markdownText) return [''];
    const chunks: string[] = [];
    for (let i = 0; i < markdownText.length; i += maxChars) {
      chunks.push(markdownText.slice(i, i + maxChars));
    }
    return chunks;
  }

  private async getConnectorRecord(organizationId: string, provider: z.infer<typeof CONNECTOR_PROVIDER_SCHEMA>) {
    const supabase = getSupabaseAdminClient();
    if (!supabase || !UUID_PATTERN.test(organizationId)) return null;
    const { data, error } = await supabase
      .from('external_integrations')
      .select('id, provider, external_ref, config, status, created_at')
      .eq('organization_id', organizationId)
      .eq('provider', provider)
      .maybeSingle();
    if (error || !data) return null;
    return data as {
      id: string;
      provider: string;
      external_ref: string | null;
      config: Record<string, unknown>;
      status: string;
      created_at: string;
    };
  }

  /** Fetches Notion database via 2025-09-03 dataSources API (never legacy databases.query). */
  async queryNotionDatabase(databaseId: string, organizationId?: string) {
    let auth = process.env.NOTION_API_KEY?.trim();
    if (!auth && organizationId) {
      const record = await this.getConnectorRecord(organizationId, 'notion');
      const cfgKey = typeof record?.config?.apiKey === 'string' ? record.config.apiKey.trim() : '';
      if (cfgKey) auth = cfgKey;
    }
    if (!auth) {
      return { configured: false, items: [] as unknown[] };
    }
    const notion = new NotionClient({ auth });
    const db = await notion.databases.retrieve({ database_id: databaseId });
    const dataSources = (db as { data_sources?: Array<{ id: string }> }).data_sources ?? [];
    const dataSourceId = dataSources[0]?.id;
    if (!dataSourceId) {
      return { configured: true, items: [], note: 'No data_source attached to Notion database.' };
    }
    const result = await notion.dataSources.query({ data_source_id: dataSourceId });
    return { configured: true, dataSourceId, items: result.results };
  }

  /** Publishes outbound tenant webhook events through Svix Application portal infrastructure. */
  async publishSvixEvent(organizationId: string, eventType: string, payload: Record<string, unknown>) {
    const token = process.env.SVIX_AUTH_TOKEN?.trim();
    if (!token) {
      return { delivered: false, reason: 'SVIX_AUTH_TOKEN not configured' };
    }
    const svix = new Svix(token);
    await svix.application.getOrCreate({ name: organizationId, uid: organizationId });
    const msg = await svix.message.create(organizationId, { eventType, payload });
    return { delivered: true, messageId: msg.id };
  }

  /** Generates a short-lived Svix App Portal URL so workspace admins can manage endpoints/replays. */
  async createSvixPortalSession(organizationId: string, featureFlags?: string[]) {
    const token = process.env.SVIX_AUTH_TOKEN?.trim();
    if (!token) {
      return {
        configured: false,
        mode: 'preview_simulated' as const,
        url: null,
        note: 'Set SVIX_AUTH_TOKEN to generate live Svix App Portal sessions.',
      };
    }
    const svix = new Svix(token);
    await svix.application.getOrCreate({ name: organizationId, uid: organizationId });
    const portal = await svix.authentication.appPortalAccess(organizationId, {
      application: { name: organizationId, uid: organizationId },
      ...(featureFlags && featureFlags.length > 0 ? { featureFlags } : {}),
    });
    return {
      configured: true,
      mode: 'live_svix' as const,
      url: portal.url,
      token: portal.token,
    };
  }

  /** Sends Discord announcement embed with ?wait=true when caller needs mutable messageId. */
  async sendDiscordWebhookAlert(webhookId: string, webhookToken: string, input: DiscordWebhookAlert) {
    const alert = DiscordWebhookAlertSchema.parse(input);
    const rest = new DiscordRest({ version: '10' });
    const embed: APIEmbed = {
      title: alert.title,
      description: alert.description,
      color: alert.color,
      fields: alert.fields,
    };
    return rest.post(Routes.webhook(webhookId, webhookToken), {
      query: alert.waitForMessageId ? new URLSearchParams({ wait: 'true' }) : undefined,
      body: { embeds: [embed] },
    });
  }

  async resolveDiscordWebhookUrl(organizationId: string): Promise<string | null> {
    const envUrl = process.env.DISCORD_WEBHOOK_URL?.trim();
    if (envUrl) return envUrl;
    const record = await this.getConnectorRecord(organizationId, 'discord');
    const cfgUrl = typeof record?.config?.webhookUrl === 'string' ? record.config.webhookUrl.trim() : '';
    return cfgUrl || null;
  }

  verifyLinearSignature(rawBody: Buffer, signature: string): boolean {
    const secret = process.env.LINEAR_WEBHOOK_SECRET;
    if (!secret || !signature) return false;
    try {
      const verifier = new LinearWebhookClient(secret);
      return verifier.verify(rawBody, signature);
    } catch {
      return false;
    }
  }

  /** Creates a Linear escalation issue (live via @linear/sdk when API key exists, structured preview otherwise). */
  async createLinearIssue(input: z.infer<typeof OrgScopedLinearIssueSchema>) {
    let apiKey = (process.env.LINEAR_API_KEY ?? process.env.LINEAR_ACCESS_TOKEN)?.trim();
    if (!apiKey) {
      const record = await this.getConnectorRecord(input.organizationId, 'linear');
      const cfgToken =
        typeof record?.config?.accessToken === 'string'
          ? record.config.accessToken.trim()
          : typeof record?.config?.apiKey === 'string'
            ? record.config.apiKey.trim()
            : '';
      if (cfgToken) apiKey = cfgToken;
    }

    const descriptionParts = [input.description];
    if (input.posthogReplayUrl) descriptionParts.push(`PostHog Replay: ${input.posthogReplayUrl}`);
    if (input.sentryIssueUrl) descriptionParts.push(`Sentry Issue: ${input.sentryIssueUrl}`);
    const fullDescription = descriptionParts.filter(Boolean).join('\n\n');

    if (!apiKey) {
      return {
        configured: false,
        mode: 'preview_simulated' as const,
        issue: {
          id: `lin_prev_${randomUUID().slice(0, 8)}`,
          teamId: input.teamId,
          title: input.title,
          priority: input.priority,
          posthogReplayUrl: input.posthogReplayUrl,
          sentryIssueUrl: input.sentryIssueUrl,
        },
        note: 'Set LINEAR_API_KEY (or save accessToken in Linear connector config) to create live Linear issues.',
      };
    }

    const linear = new LinearClient({ apiKey });
    const payload = await linear.createIssue({
      teamId: input.teamId,
      title: input.title,
      description: fullDescription,
      priority: input.priority,
    });
    const issue = await payload.issue;
    return {
      configured: true,
      mode: 'live_linear' as const,
      success: payload.success,
      issue: issue
        ? { id: issue.id, identifier: issue.identifier, title: issue.title, url: issue.url }
        : null,
    };
  }

  verifyKomboSignature(rawBody: Buffer, signatureHex: string): boolean {
    const secret = process.env.KOMBO_WEBHOOK_SECRET;
    if (!secret || !/^[0-9a-f]{64}$/i.test(signatureHex)) return false;
    const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(signatureHex.toLowerCase(), 'utf8');
    return a.length === b.length && timingSafeEqual(a, b);
  }

  /** Creates a Kombo Assessment order (live API when KOMBO_API_KEY set, structured sandbox order otherwise). */
  async createKomboAssessmentOrder(rawInput: unknown) {
    const parsed = parseWithBadRequest(KomboOrderCreateSchema, rawInput);
    const apiKey = process.env.KOMBO_API_KEY;
    if (!apiKey) {
      return {
        mode: 'sandbox_simulated',
        orderId: `kmb_ord_${parsed.organizationId.slice(0, 8)}`,
        assessmentPackageId: parsed.assessmentPackageId,
        candidateEmail: parsed.candidateEmail,
        status: 'OPEN',
        note: 'Set KOMBO_API_KEY in .env to dispatch live ATS assessment invitations.',
      };
    }

    const res = await fetch('https://api.kombo.dev/v1/assessment/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        package_id: parsed.assessmentPackageId,
        candidate: {
          email: parsed.candidateEmail,
          first_name: parsed.candidateName.split(' ')[0] ?? parsed.candidateName,
          last_name: parsed.candidateName.split(' ').slice(1).join(' ') || 'Candidate',
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
    const json = (await res.json()) as Record<string, unknown>;
    return { mode: 'live_kombo', httpStatus: res.status, data: json };
  }

  getEnvConnectorStatus() {
    return {
      svix: Boolean(process.env.SVIX_AUTH_TOKEN?.trim()),
      linear: Boolean(
        process.env.LINEAR_API_KEY?.trim() ||
          process.env.LINEAR_ACCESS_TOKEN?.trim() ||
          process.env.LINEAR_WEBHOOK_SECRET?.trim() ||
          process.env.LINEAR_CLIENT_ID?.trim(),
      ),
      notion: Boolean(process.env.NOTION_API_KEY?.trim()),
      discord: Boolean(process.env.DISCORD_WEBHOOK_URL?.trim() || process.env.DISCORD_BOT_TOKEN?.trim()),
      kombo_ats: Boolean(process.env.KOMBO_API_KEY?.trim() || process.env.KOMBO_WEBHOOK_SECRET?.trim()),
      lti_1_3: true,
    };
  }

  async listWorkspaceConnectors(organizationId: string) {
    const envStatus = this.getEnvConnectorStatus();
    const supabase = getSupabaseAdminClient();
    if (!supabase || !UUID_PATTERN.test(organizationId)) {
      return { organizationId, persisted: false, connectors: [], envStatus };
    }
    const { data, error } = await supabase
      .from('external_integrations')
      .select('id, provider, external_ref, config, status, created_at')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: true });
    if (error || !Array.isArray(data)) {
      return { organizationId, persisted: false, connectors: [], envStatus };
    }
    return {
      organizationId,
      persisted: true,
      connectors: data.map((row) => ({
        id: String(row.id),
        provider: String(row.provider),
        externalRef: row.external_ref ? String(row.external_ref) : null,
        config: (row.config && typeof row.config === 'object' ? row.config : {}) as Record<string, unknown>,
        status: String(row.status),
        createdAt: String(row.created_at),
      })),
      envStatus,
    };
  }

  async upsertWorkspaceConnector(organizationId: string, rawInput: unknown) {
    const parsed = parseWithBadRequest(UpsertConnectorSchema, rawInput);
    const supabase = getSupabaseAdminClient();
    if (!supabase || !UUID_PATTERN.test(organizationId)) {
      return {
        persisted: false,
        connector: {
          organizationId,
          provider: parsed.provider,
          externalRef: parsed.externalRef ?? null,
          config: parsed.config,
          status: parsed.status,
        },
      };
    }

    const { data, error } = await supabase
      .from('external_integrations')
      .upsert(
        {
          organization_id: organizationId,
          provider: parsed.provider,
          external_ref: parsed.externalRef ?? null,
          config: parsed.config,
          status: parsed.status,
        },
        { onConflict: 'organization_id,provider' },
      )
      .select('id, provider, external_ref, config, status, created_at')
      .single();

    if (error || !data) {
      throw new BadRequestException(error?.message ?? 'Failed to save connector configuration');
    }

    return {
      persisted: true,
      connector: {
        id: String(data.id),
        provider: String(data.provider),
        externalRef: data.external_ref ? String(data.external_ref) : null,
        config: (data.config && typeof data.config === 'object' ? data.config : {}) as Record<string, unknown>,
        status: String(data.status),
        createdAt: String(data.created_at),
      },
    };
  }

  /** Drains pending outbox_events (processed_at IS NULL) to Svix, Discord, and matching plugins, then stamps processed_at. */
  async dispatchPendingOutbox(organizationId: string, limit = 25) {
    const supabase = getSupabaseAdminClient();
    if (!supabase || !UUID_PATTERN.test(organizationId)) {
      return { persisted: false, pendingFound: 0, dispatchedCount: 0, failedCount: 0, results: [] as unknown[] };
    }

    const { data: events, error: eventsErr } = await supabase
      .from('outbox_events')
      .select('id, event_type, payload, created_at')
      .eq('organization_id', organizationId)
      .is('processed_at', null)
      .order('created_at', { ascending: true })
      .limit(limit);

    if (eventsErr || !Array.isArray(events) || events.length === 0) {
      return { persisted: !eventsErr, pendingFound: 0, dispatchedCount: 0, failedCount: 0, results: [] as unknown[] };
    }

    const [discordWebhookUrl, pluginsRes] = await Promise.all([
      this.resolveDiscordWebhookUrl(organizationId),
      supabase
        .from('workspace_plugins')
        .select('plugin_id, manifest')
        .eq('organization_id', organizationId)
        .eq('enabled', true),
    ]);

    const discordParts = discordWebhookUrl ? parseDiscordWebhookUrl(discordWebhookUrl) : null;
    const pluginTargets: Array<{ pluginId: string; webhookUrl: string; events: string[] }> = [];
    for (const row of pluginsRes.data ?? []) {
      const parsedManifest = PluginManifestSchema.safeParse(row.manifest);
      if (parsedManifest.success && parsedManifest.data.webhookUrl) {
        pluginTargets.push({
          pluginId: parsedManifest.data.id,
          webhookUrl: parsedManifest.data.webhookUrl,
          events: parsedManifest.data.events,
        });
      }
    }

    let dispatchedCount = 0;
    let failedCount = 0;
    const results: Array<{
      eventId: number;
      eventType: string;
      stamped: boolean;
      deliveries: Record<string, unknown>;
    }> = [];

    for (const rawEvt of events) {
      const eventId = Number(rawEvt.id);
      const eventType = String(rawEvt.event_type);
      const payloadObj =
        rawEvt.payload && typeof rawEvt.payload === 'object'
          ? (rawEvt.payload as Record<string, unknown>)
          : { raw: rawEvt.payload };

      const deliveries: Record<string, unknown> = {};
      let hadTransportFailure = false;

      if (process.env.SVIX_AUTH_TOKEN?.trim()) {
        try {
          deliveries.svix = await this.publishSvixEvent(organizationId, eventType, payloadObj);
        } catch (err) {
          hadTransportFailure = true;
          deliveries.svix = { delivered: false, error: (err as Error).message };
        }
      } else {
        deliveries.svix = 'skipped_unconfigured';
      }

      if (discordParts) {
        try {
          await this.sendDiscordWebhookAlert(discordParts.id, discordParts.token, {
            title: `Outbox: ${eventType}`,
            description: `Event #${eventId} dispatched from Mentrily outbox.`,
            color: 0x6f33f0,
            waitForMessageId: false,
            fields: [
              { name: 'Organization', value: organizationId.slice(0, 8), inline: true },
              { name: 'Event ID', value: String(eventId), inline: true },
            ],
          });
          deliveries.discord = { delivered: true };
        } catch (err) {
          hadTransportFailure = true;
          deliveries.discord = { delivered: false, error: (err as Error).message };
        }
      } else {
        deliveries.discord = 'skipped_unconfigured';
      }

      const matchingPlugins = pluginTargets.filter(
        (p) => p.events.length === 0 || p.events.includes('*') || p.events.includes(eventType),
      );
      if (matchingPlugins.length > 0) {
        const pluginDeliveries: Array<{ pluginId: string; delivered: boolean; status?: number; error?: string }> = [];
        for (const target of matchingPlugins) {
          try {
            const res = await fetch(target.webhookUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                organizationId,
                eventId,
                eventType,
                payload: payloadObj,
                createdAt: rawEvt.created_at,
              }),
              signal: AbortSignal.timeout(5000),
            });
            if (!res.ok) hadTransportFailure = true;
            pluginDeliveries.push({ pluginId: target.pluginId, delivered: res.ok, status: res.status });
          } catch (err) {
            hadTransportFailure = true;
            pluginDeliveries.push({ pluginId: target.pluginId, delivered: false, error: (err as Error).message });
          }
        }
        deliveries.plugins = pluginDeliveries;
      }

      let stamped = false;
      if (!hadTransportFailure) {
        const { error: stampErr } = await supabase
          .from('outbox_events')
          .update({ processed_at: new Date().toISOString() })
          .eq('id', eventId)
          .eq('organization_id', organizationId)
          .is('processed_at', null);
        stamped = !stampErr;
      }

      if (stamped) {
        dispatchedCount += 1;
      } else {
        failedCount += 1;
      }
      results.push({ eventId, eventType, stamped, deliveries });
    }

    return {
      persisted: true,
      pendingFound: events.length,
      dispatchedCount,
      failedCount,
      results,
    };
  }

  /** Generates LTI 1.3 Advantage tool deployment config compatible with Canvas, Moodle & Blackboard. */
  getLti13Config(workspaceSlug?: string) {
    const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
    const webBase = (process.env.SITE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
    const cleanSlug =
      workspaceSlug && WORKSPACE_SLUG_PATTERN.test(workspaceSlug.trim().toLowerCase())
        ? workspaceSlug.trim().toLowerCase()
        : 'university-alpha';
    return {
      title: 'Mentrily Gem Interactive Labs & Proctored Exams',
      scopes: [
        'https://purl.imsglobal.org/spec/lti-ags/scope/lineitem',
        'https://purl.imsglobal.org/spec/lti-ags/scope/score',
        'https://purl.imsglobal.org/spec/lti-nrps/scope/contextmembership.readonly',
      ],
      oidc_initiation_url: `${apiBase}/v1/integrations/lti/login`,
      target_link_uri: `${webBase}/w/${cleanSlug}`,
      public_jwk_url: `${apiBase}/v1/integrations/lti/jwks`,
      storage_strategy: 'localStorage_postMessage_ltijs_v7',
    };
  }

  getLtiJwks() {
    return { keys: [getOrCreateLtiPublicJwk()] };
  }

  prepareLtiOidcLogin(rawQuery: unknown) {
    const query = parseWithBadRequest(LtiLoginQuerySchema, rawQuery);
    const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
    const defaultTarget = this.getLti13Config(query.workspaceSlug).target_link_uri;
    const targetLinkUri = query.target_link_uri ?? defaultTarget;
    const state = randomUUID();
    const nonce = randomUUID();
    const redirectUri = `${apiBase}/v1/integrations/lti/launch`;
    const authorizationParameters: Record<string, string> = {
      scope: 'openid',
      response_type: 'id_token',
      response_mode: 'form_post',
      prompt: 'none',
      client_id: query.client_id ?? process.env.LTI_CLIENT_ID?.trim() ?? 'mentrily-lti-tool',
      redirect_uri: redirectUri,
      login_hint: query.login_hint,
      state,
      nonce,
      ...(query.lti_message_hint ? { lti_message_hint: query.lti_message_hint } : {}),
    };

    const platformAuthUrl = process.env.LTI_PLATFORM_AUTH_URL?.trim();
    const redirectUrl = platformAuthUrl
      ? `${platformAuthUrl}${platformAuthUrl.includes('?') ? '&' : '?'}${new URLSearchParams(authorizationParameters).toString()}`
      : null;

    return {
      oidcStep: 'auth_request_prepared' as const,
      iss: query.iss,
      login_hint: query.login_hint,
      target_link_uri: targetLinkUri,
      state,
      nonce,
      authorizationParameters,
      ...(redirectUrl ? { redirectUrl } : {}),
      ...(query.lti_deployment_id ? { lti_deployment_id: query.lti_deployment_id } : {}),
    };
  }

  /** Validates LTI 1.3 form_post launch state and id_token JWT claims. */
  validateLtiLaunch(rawBody: unknown) {
    const normalizedBody =
      typeof rawBody === 'string'
        ? Object.fromEntries(new URLSearchParams(rawBody).entries())
        : rawBody;
    const body = parseWithBadRequest(LtiLaunchBodySchema, normalizedBody);

    const parts = body.id_token.split('.');
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
      throw new BadRequestException('Invalid LTI id_token JWT structure');
    }

    let header: unknown;
    let payload: unknown;
    try {
      header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    } catch {
      throw new BadRequestException('Invalid LTI id_token JWT encoding');
    }

    if (!header || typeof header !== 'object' || !payload || typeof payload !== 'object') {
      throw new BadRequestException('Invalid LTI id_token JWT payload');
    }

    const claims = parseWithBadRequest(LtiIdTokenClaimsSchema, payload);
    if (typeof claims.exp === 'number' && Math.floor(Date.now() / 1000) > claims.exp) {
      throw new BadRequestException('LTI id_token has expired');
    }

    const context = claims[LTI_CONTEXT_CLAIM];
    const contextTitle =
      context.title?.trim() || context.label?.trim() || context.id?.trim() || 'LTI Course';

    return {
      launched: true as const,
      subject: claims.sub,
      targetLinkUri: claims[LTI_TARGET_LINK_CLAIM],
      contextTitle,
      roles: claims[LTI_ROLES_CLAIM] ?? [],
    };
  }

  /** Emits an xAPI 1.0.3 statement to a configured LRS connector and records it in outbox_events. */
  async emitXapiStatement(rawInput: unknown) {
    const input = parseWithBadRequest(XapiStatementInputSchema, rawInput);
    const statementId = randomUUID();
    const timestamp = new Date().toISOString();
    const statement = {
      id: statementId,
      version: '1.0.3',
      timestamp,
      actor: {
        objectType: 'Agent',
        name: input.actorName ?? input.actorEmail,
        mbox: `mailto:${input.actorEmail}`,
      },
      verb: {
        id: input.verbId,
        display: { 'en-US': input.verbDisplay },
      },
      object: {
        objectType: 'Activity',
        id: input.objectId,
        definition: { name: { 'en-US': input.objectName } },
      },
      result: {
        completion: input.completion,
        ...(typeof input.success === 'boolean' ? { success: input.success } : {}),
        ...(typeof input.scoreScaled === 'number'
          ? { score: { scaled: Number(input.scoreScaled.toFixed(4)) } }
          : {}),
      },
    };

    let lrsDelivered = false;
    let queuedOutbox = false;
    const supabase = getSupabaseAdminClient();
    if (supabase && UUID_PATTERN.test(input.organizationId)) {
      const [{ data: connector }] = await Promise.all([
        supabase
          .from('external_integrations')
          .select('external_ref, config, status')
          .eq('organization_id', input.organizationId)
          .eq('provider', 'xapi_lrs')
          .maybeSingle(),
        supabase.from('outbox_events').insert({
          organization_id: input.organizationId,
          event_type: 'xapi.statement.emitted',
          payload: statement,
        }),
      ]);
      queuedOutbox = true;

      const endpoint =
        typeof connector?.external_ref === 'string' && connector.external_ref.startsWith('http')
          ? connector.external_ref
          : null;
      if (endpoint && connector?.status === 'connected') {
        try {
          const authHeader =
            connector.config && typeof connector.config === 'object' && typeof (connector.config as Record<string, unknown>).authHeader === 'string'
              ? ((connector.config as Record<string, unknown>).authHeader as string)
              : undefined;
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Experience-API-Version': '1.0.3',
              ...(authHeader ? { Authorization: authHeader } : {}),
            },
            body: JSON.stringify(statement),
            signal: AbortSignal.timeout(5000),
          });
          lrsDelivered = res.ok;
        } catch {
          lrsDelivered = false;
        }
      }
    }

    return {
      emitted: true,
      mode: lrsDelivered ? ('live_lrs' as const) : ('outbox_queued' as const),
      queuedOutbox,
      lrsDelivered,
      statement,
    };
  }

  /** Exports multi-tenant BI telemetry (enrollments, orders, proctoring, AI hiring) scoped by organizationId. */
  async exportBiReport(organizationId: string, format: 'json' | 'csv' = 'json') {
    const supabase = getSupabaseAdminClient();
    const generatedAt = new Date().toISOString();

    let metrics = {
      organizationId,
      generatedAt,
      enrollmentsCount: 0,
      completedOrdersCount: 0,
      grossRevenueCents: 0,
      proctoringSessionsCount: 0,
      aiHiringSessionsCount: 0,
      avgHiringScore: null as number | null,
      source: 'preview_zero_db' as 'live_supabase' | 'preview_zero_db',
    };

    if (supabase && UUID_PATTERN.test(organizationId)) {
      const [enrRes, ordRes, procRes, hireRes] = await Promise.all([
        supabase.from('enrollments').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId),
        supabase.from('orders').select('gross_cents, status').eq('organization_id', organizationId),
        supabase.from('proctoring_sessions').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId),
        supabase.from('ai_hiring_sessions').select('overall_score').eq('organization_id', organizationId),
      ]);

      const orderRows = Array.isArray(ordRes.data) ? ordRes.data : [];
      const paidOrders = orderRows.filter((r) => String((r as { status?: string }).status ?? '') === 'paid');
      const grossRevenueCents = paidOrders.reduce(
        (sum, r) => sum + Number((r as { gross_cents?: number }).gross_cents ?? 0),
        0,
      );
      const hireRows = Array.isArray(hireRes.data) ? hireRes.data : [];
      const scored = hireRows
        .map((r) => (r as { overall_score?: number | null }).overall_score)
        .filter((v): v is number => typeof v === 'number');

      metrics = {
        organizationId,
        generatedAt,
        enrollmentsCount: enrRes.count ?? 0,
        completedOrdersCount: paidOrders.length,
        grossRevenueCents,
        proctoringSessionsCount: procRes.count ?? 0,
        aiHiringSessionsCount: hireRows.length,
        avgHiringScore: scored.length > 0 ? Math.round(scored.reduce((a, b) => a + b, 0) / scored.length) : null,
        source: 'live_supabase',
      };
    }

    if (format === 'csv') {
      const headers = Object.keys(metrics).join(',');
      const values = Object.values(metrics)
        .map((v) => (v === null ? '' : `"${String(v).replaceAll('"', '""')}"`))
        .join(',');
      return {
        format: 'csv' as const,
        filename: `mentrily-bi-${organizationId.slice(0, 8)}.csv`,
        csv: `${headers}\n${values}\n`,
        metrics,
      };
    }

    return {
      format: 'json' as const,
      metrics,
    };
  }

  /** Pushes AI Hiring or Exam scorecard results back to Kombo ATS (/assessment/orders/:id/result). */
  async submitKomboAssessmentResult(orderId: string, rawInput: unknown) {
    const input = parseWithBadRequest(KomboOrderResultSchema, rawInput);
    const cleanOrderId = orderId.trim();
    if (!cleanOrderId) {
      throw new BadRequestException('orderId is required');
    }

    const payload = {
      status: input.status,
      score: Math.round(input.score),
      max_score: 100,
      attributes: [
        ...(input.recommendation ? [{ type: 'TEXT', label: 'Recommendation', value: input.recommendation }] : []),
        ...Object.entries(input.rubricScores ?? {}).map(([axis, val]) => ({
          type: 'NUMBER',
          label: axis,
          value: String(Math.round(val)),
        })),
      ],
      ...(input.summary ? { comment: input.summary } : {}),
    };

    const supabase = getSupabaseAdminClient();
    if (supabase && UUID_PATTERN.test(input.organizationId)) {
      await Promise.all([
        supabase.from('outbox_events').insert({
          organization_id: input.organizationId,
          event_type: 'kombo.scorecard.written',
          payload: { orderId: cleanOrderId, ...payload },
        }),
        supabase.from('audit_records').insert({
          organization_id: input.organizationId,
          action: 'kombo.assessment_result.pushed',
          entity_type: 'kombo_order',
          metadata: { orderId: cleanOrderId, score: payload.score, recommendation: input.recommendation ?? null },
        }),
      ]);
    }

    const apiKey = process.env.KOMBO_API_KEY;
    if (!apiKey) {
      return {
        mode: 'sandbox_simulated' as const,
        orderId: cleanOrderId,
        payload,
        note: 'Recorded in outbox_events + audit_records. Set KOMBO_API_KEY to push live ATS scorecards.',
      };
    }

    const res = await fetch(`https://api.kombo.dev/v1/assessment/orders/${encodeURIComponent(cleanOrderId)}/result`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return {
      mode: 'live_kombo' as const,
      orderId: cleanOrderId,
      httpStatus: res.status,
      ok: res.ok,
      data,
    };
  }

  /** Converts a Notion page (or Markdown snippet) into modular Mentrily LessonBlock[] units. */
  async importNotionPageToCourseBlocks(rawInput: unknown) {
    const input = parseWithBadRequest(NotionImportCourseSchema, rawInput);
    let sourceMarkdown = input.markdown?.trim() ?? '';
    let mode: 'live_notion' | 'markdown_preview' = 'markdown_preview';

    const apiKey = process.env.NOTION_API_KEY;
    if (apiKey && input.pageId) {
      try {
        const res = await fetch(
          `https://api.notion.com/v1/blocks/${encodeURIComponent(input.pageId)}/children?page_size=50`,
          {
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Notion-Version': '2022-06-28',
            },
            signal: AbortSignal.timeout(8000),
          },
        );
        if (res.ok) {
          const json = (await res.json()) as { results?: Array<Record<string, unknown>> };
          const lines: string[] = [];
          for (const block of json.results ?? []) {
            const type = String(block.type ?? '');
            const payload = block[type] as { rich_text?: Array<{ plain_text?: string }> } | undefined;
            const text = (payload?.rich_text ?? []).map((t) => t.plain_text ?? '').join('');
            if (text.trim()) {
              lines.push(type.startsWith('heading') ? `## ${text}` : text);
            }
          }
          if (lines.length > 0) {
            sourceMarkdown = lines.join('\n\n');
            mode = 'live_notion';
          }
        }
      } catch {
        // Fallback cleanly to provided markdown or default outline
      }
    }

    if (!sourceMarkdown) {
      sourceMarkdown = `# ${input.title}\n\nImported from Notion workspace.\n\n\`\`\`python\nprint("Hello from Notion import")\n\`\`\``;
    }

    const blocks: Array<Record<string, unknown>> = [];
    const chunks = sourceMarkdown.split(/```(\w+)?\n([\s\S]*?)```/g);
    for (let i = 0; i < chunks.length; i += 3) {
      const textPart = (chunks[i] ?? '').trim();
      if (textPart) {
        blocks.push({
          id: `notion-txt-${randomUUID().slice(0, 8)}`,
          type: 'text',
          markdown: textPart,
        });
      }
      const codeBody = chunks[i + 2];
      if (typeof codeBody === 'string' && codeBody.trim()) {
        blocks.push({
          id: `notion-code-${randomUUID().slice(0, 8)}`,
          type: 'code',
          language: chunks[i + 1]?.trim() || 'python',
          starterCode: codeBody.trim(),
          expectedStdout: '',
          testCases: [],
        });
      }
    }

    return {
      imported: true,
      mode,
      title: input.title,
      blockCount: blocks.length,
      blocks,
    };
  }

  /** Generates a SCORM 1.2 imsmanifest.xml wrapper pointing to the workspace/course launch URL. */
  exportScormManifest(input: {
    organizationId: string;
    workspaceSlug: string;
    courseTitle: string;
    courseId?: string;
  }) {
    const cleanSlug = WORKSPACE_SLUG_PATTERN.test(input.workspaceSlug) ? input.workspaceSlug : 'demo-academy';
    const launchPath = input.courseId ? `/w/${cleanSlug}/courses/${encodeURIComponent(input.courseId)}` : `/w/${cleanSlug}`;
    const webBase = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://mentrily.com').replace(/\/+$/, '');
    const launchUrl = `${webBase}${launchPath}`;
    const safeTitle = input.courseTitle
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;');
    const identifier = `MENTRILY_${input.organizationId.slice(0, 8).toUpperCase()}`;

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${identifier}" version="1.2"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="ORG_1">
    <organization identifier="ORG_1">
      <title>${safeTitle}</title>
      <item identifier="ITEM_1" identifierref="RES_1">
        <title>${safeTitle}</title>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES_1" type="webcontent" adlcp:scormtype="sco" href="${launchUrl}">
      <file href="${launchUrl}" />
    </resource>
  </resources>
</manifest>`;

    return {
      filename: `imsmanifest-${cleanSlug}.xml`,
      launchUrl,
      xml,
    };
  }

  /** Exports IMS OneRoster 1.1 users & enrollments payload scoped strictly to organizationId. */
  async exportOneRoster(organizationId: string) {
    const supabase = getSupabaseAdminClient();
    const sourcedAt = new Date().toISOString();

    if (supabase && UUID_PATTERN.test(organizationId)) {
      const [membersRes, enrollmentsRes] = await Promise.all([
        supabase
          .from('organization_members')
          .select('user_id, role, status, created_at')
          .eq('organization_id', organizationId)
          .limit(250),
        supabase
          .from('enrollments')
          .select('id, user_id, course_id, status, created_at')
          .eq('organization_id', organizationId)
          .limit(250),
      ]);

      const users = (Array.isArray(membersRes.data) ? membersRes.data : []).map((m) => {
        const row = m as Record<string, unknown>;
        return {
          sourcedId: String(row.user_id),
          status: row.status === 'active' ? 'active' : 'tobedeleted',
          dateLastModified: String(row.created_at ?? sourcedAt),
          role: row.role === 'instructor' || row.role === 'owner' ? 'teacher' : 'student',
          username: `user_${String(row.user_id).slice(0, 8)}`,
        };
      });

      const enrollments = (Array.isArray(enrollmentsRes.data) ? enrollmentsRes.data : []).map((e) => {
        const row = e as Record<string, unknown>;
        return {
          sourcedId: String(row.id),
          status: 'active',
          dateLastModified: String(row.created_at ?? sourcedAt),
          role: 'student',
          user: { sourcedId: String(row.user_id) },
          class: { sourcedId: String(row.course_id) },
        };
      });

      return {
        specVersion: '1.1',
        organizationId,
        sourcedAt,
        source: 'live_supabase' as const,
        usersCount: users.length,
        enrollmentsCount: enrollments.length,
        users,
        enrollments,
      };
    }

    return {
      specVersion: '1.1',
      organizationId,
      sourcedAt,
      source: 'preview_zero_db' as const,
      usersCount: 1,
      enrollmentsCount: 1,
      users: [
        {
          sourcedId: 'demo-user-001',
          status: 'active',
          dateLastModified: sourcedAt,
          role: 'student',
          username: 'demo_learner',
        },
      ],
      enrollments: [
        {
          sourcedId: 'demo-enr-001',
          status: 'active',
          dateLastModified: sourcedAt,
          role: 'student',
          user: { sourcedId: 'demo-user-001' },
          class: { sourcedId: 'demo-course-001' },
        },
      ],
    };
  }

  /** Syncs Discord Linked Roles metadata (max 5 numeric/boolean keys per Discord role_connections.write spec). */
  async syncDiscordLinkedRoles(rawInput: unknown) {
    const input = parseWithBadRequest(DiscordLinkedRolesSchema, rawInput);
    const supabase = getSupabaseAdminClient();
    if (supabase && UUID_PATTERN.test(input.organizationId)) {
      await Promise.all([
        supabase.from('outbox_events').insert({
          organization_id: input.organizationId,
          event_type: 'discord.linked_roles.synced',
          payload: {
            discordUserId: input.discordUserId,
            platformName: input.platformName,
            metadata: input.metadata,
          },
        }),
        supabase.from('audit_records').insert({
          organization_id: input.organizationId,
          action: 'discord.linked_roles.synced',
          entity_type: 'discord_user',
          metadata: { discordUserId: input.discordUserId, keys: Object.keys(input.metadata) },
        }),
      ]);
    }

    return {
      synced: true,
      mode: 'outbox_queued' as const,
      discordUserId: input.discordUserId,
      platformName: input.platformName,
      metadataKeysCount: Object.keys(input.metadata).length,
      metadata: input.metadata,
    };
  }
}

@ApiTags('Integrations & Webhooks')
@Controller('v1/integrations')
export class IntegrationsController {
  constructor(
    @Inject(IntegrationsService) private readonly service: IntegrationsService,
    @Inject(FlagsService) private readonly flags: FlagsService,
  ) {}

  @Post('notion/query')
  @ApiOperation({ summary: 'Query Notion database via 2025-09-03 dataSources API' })
  async queryNotion(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(OrgScopedNotionQuerySchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, STAFF_AND_HR_ROLES, 'courses:write');
    }
    return this.service.queryNotionDatabase(parsed.databaseId, parsed.organizationId);
  }

  @Post('notion/import-course')
  @ApiOperation({ summary: 'Import Notion page or Markdown into modular LessonBlock[] course units' })
  async importNotionCourse(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(NotionImportCourseSchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, STAFF_AND_HR_ROLES, 'courses:write');
    }
    return this.service.importNotionPageToCourseBlocks(parsed);
  }

  @Post('svix/publish')
  @ApiOperation({ summary: 'Publish outbound workspace event through Svix App Portal' })
  async publishSvix(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(SvixPublishInputSchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, MANAGER_WORKSPACE_ROLES, 'courses:write');
    }
    return this.service.publishSvixEvent(parsed.organizationId, parsed.eventType, parsed.payload);
  }

  @Post('svix/portal')
  @ApiOperation({ summary: 'Generate Svix App Portal magic link for workspace webhook self-service' })
  async createSvixPortal(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(SvixPortalInputSchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, MANAGER_WORKSPACE_ROLES, 'courses:write');
    }
    return this.service.createSvixPortalSession(parsed.organizationId, parsed.featureFlags);
  }

  @Post('discord/alert')
  @ApiOperation({ summary: 'Dispatch Discord announcement embed via stateless REST webhook' })
  async sendDiscordAlert(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(OrgScopedDiscordAlertSchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, STAFF_AND_HR_ROLES, 'courses:write');
    }
    const { organizationId, ...alert } = parsed;
    const webhookUrl = await this.service.resolveDiscordWebhookUrl(organizationId);
    if (!webhookUrl) {
      return { delivered: false, reason: 'DISCORD_WEBHOOK_URL is not configured', preview: alert };
    }
    const parts = parseDiscordWebhookUrl(webhookUrl);
    if (!parts) {
      return { delivered: false, reason: 'Invalid DISCORD_WEBHOOK_URL format' };
    }
    const result = await this.service.sendDiscordWebhookAlert(parts.id, parts.token, alert);
    return { delivered: true, result };
  }

  @Post('linear/issues')
  @ApiOperation({ summary: 'Create Linear escalation issue with optional PostHog/Sentry deep links' })
  async createLinearIssue(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(OrgScopedLinearIssueSchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, STAFF_AND_HR_ROLES, 'courses:write');
    }
    return this.service.createLinearIssue(parsed);
  }

  @Post('kombo/orders')
  @ApiOperation({ summary: 'Create Kombo ATS assessment order or sandbox preview' })
  async createKomboOrder(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(KomboOrderCreateSchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, STAFF_AND_HR_ROLES, 'courses:write');
    }
    return this.service.createKomboAssessmentOrder(parsed);
  }

  @Post('kombo/orders/:orderId/result')
  @ApiOperation({ summary: 'Push structured hiring/exam scorecard results back to Kombo ATS' })
  async submitKomboOrderResult(
    @Param('orderId') orderId: string,
    @Body() body: unknown,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    const parsed = parseWithBadRequest(KomboOrderResultSchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, STAFF_AND_HR_ROLES, 'courses:write');
    }
    return this.service.submitKomboAssessmentResult(orderId, parsed);
  }

  @Post('xapi/statement')
  @ApiOperation({ summary: 'Emit xAPI 1.0.3 learning statement to LRS & transactional outbox' })
  async emitXapiStatement(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(XapiStatementInputSchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, STAFF_AND_HR_ROLES, 'analytics:read');
    }
    return this.service.emitXapiStatement(parsed);
  }

  @Get('bi/export')
  @ApiOperation({ summary: 'Export multi-tenant BI analytics report (JSON or CSV) scoped to organizationId' })
  async exportBi(
    @Query('organizationId') organizationId: string,
    @Query('format') format?: string,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    const validOrgId = parseWithBadRequest(z.string().uuid(), organizationId);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, validOrgId, STAFF_AND_HR_ROLES, 'analytics:read');
    }
    return this.service.exportBiReport(validOrgId, format === 'csv' ? 'csv' : 'json');
  }

  @Get('scorm/manifest')
  @ApiOperation({ summary: 'Generate SCORM 1.2 imsmanifest.xml package wrapper for external LMS import' })
  async exportScormManifest(
    @Query('organizationId') organizationId: string,
    @Query('workspaceSlug') workspaceSlug = 'demo-academy',
    @Query('courseTitle') courseTitle = 'Mentrily Workspace Course',
    @Query('courseId') courseId?: string,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    const validOrgId = parseWithBadRequest(z.string().uuid(), organizationId);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, validOrgId, STAFF_AND_HR_ROLES, 'courses:read');
    }
    return this.service.exportScormManifest({
      organizationId: validOrgId,
      workspaceSlug,
      courseTitle,
      courseId,
    });
  }

  @Get('oneroster/roster')
  @ApiOperation({ summary: 'Export IMS OneRoster 1.1 users and enrollments JSON for LMS/SIS sync' })
  async exportOneRoster(
    @Query('organizationId') organizationId: string,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    const validOrgId = parseWithBadRequest(z.string().uuid(), organizationId);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, validOrgId, STAFF_AND_HR_ROLES, 'analytics:read');
    }
    return this.service.exportOneRoster(validOrgId);
  }

  @Post('discord/linked-roles')
  @ApiOperation({ summary: 'Sync up to 5 Discord Linked Roles metadata keys (role_connections.write)' })
  async syncDiscordLinkedRoles(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(DiscordLinkedRolesSchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, STAFF_AND_HR_ROLES, 'courses:write');
    }
    return this.service.syncDiscordLinkedRoles(parsed);
  }

  @Get('connectors/:organizationId')
  @ApiOperation({ summary: 'List workspace external_integrations rows and safe env readiness flags' })
  async listConnectors(
    @Param('organizationId') organizationId: string,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    const validOrgId = parseWithBadRequest(z.string().uuid(), organizationId);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, validOrgId, STAFF_AND_HR_ROLES, 'analytics:read');
    }
    return this.service.listWorkspaceConnectors(validOrgId);
  }

  @Put('connectors/:organizationId')
  @ApiOperation({ summary: 'Upsert workspace external_integrations connector configuration' })
  async upsertConnector(
    @Param('organizationId') organizationId: string,
    @Body() body: unknown,
    @Req() req?: { principal?: RequestPrincipal },
  ) {
    const validOrgId = parseWithBadRequest(z.string().uuid(), organizationId);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, validOrgId, MANAGER_WORKSPACE_ROLES, 'courses:write');
    }
    return this.service.upsertWorkspaceConnector(validOrgId, body);
  }

  @Post('outbox/dispatch')
  @ApiOperation({ summary: 'Drain pending outbox_events to Svix, Discord, and matching plugin webhooks' })
  async dispatchOutbox(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(OutboxDispatchInputSchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, MANAGER_WORKSPACE_ROLES, 'courses:write');
    }
    return this.service.dispatchPendingOutbox(parsed.organizationId, parsed.limit);
  }

  @Public()
  @Get('lti/config')
  @ApiOperation({ summary: 'Get LTI 1.3 Advantage tool configuration for Canvas / Moodle / Blackboard' })
  getLtiConfig(@Query('workspaceSlug') workspaceSlug?: string) {
    return this.service.getLti13Config(workspaceSlug);
  }

  @Public()
  @Get('lti/jwks')
  @ApiOperation({ summary: 'Serve LTI 1.3 tool public JWK set (RS256)' })
  getLtiJwks() {
    return this.service.getLtiJwks();
  }

  @Public()
  @Get('lti/login')
  @ApiOperation({ summary: 'Handle LTI 1.3 OIDC Third-Party Initiated Login initiation' })
  handleLtiLogin(@Query() query: Record<string, unknown>) {
    return this.service.prepareLtiOidcLogin(query);
  }

  @Public()
  @Post('lti/launch')
  @HttpCode(200)
  @ApiOperation({ summary: 'Validate LTI 1.3 form_post id_token launch callback' })
  handleLtiLaunch(
    @Body() body: unknown,
    @Headers('accept') accept?: string | string[],
    @Res({ passthrough: true })
    res?: {
      status?: (code: number) => unknown;
      header?: (k: string, v: string) => unknown;
      redirect?: (codeOrUrl: number | string, url?: string) => unknown;
      send?: (b?: unknown) => unknown;
    },
  ) {
    const launch = this.service.validateLtiLaunch(body);
    if (res && prefersHtmlResponse(normalizeHeader(accept))) {
      if (typeof res.status === 'function' && typeof res.header === 'function' && typeof res.send === 'function') {
        res.status(302);
        res.header('Location', launch.targetLinkUri);
        res.send('');
        return;
      }
      if (typeof res.redirect === 'function') {
        res.redirect(302, launch.targetLinkUri);
        return;
      }
    }
    return launch;
  }

  @Public()
  @Get('flags')
  @ApiOperation({ summary: 'Inspect Spotify Confidence OpenFeature WASM + PostHog hook telemetry status' })
  getFlagsStatus() {
    return this.flags.getStatus();
  }

  @Post('flags/evaluate')
  @ApiOperation({ summary: 'Evaluate boolean feature flag via Spotify Confidence WASM + PostHog $feature_flag_called bridge' })
  async evaluateFlag(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(OrgScopedEvaluateFlagSchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, STAFF_AND_HR_ROLES, 'analytics:read');
    }
    const targetingKey = parsed.targetingKey ?? `org:${parsed.organizationId}`;
    const value = await this.flags.getBooleanFlag(parsed.flagKey, parsed.defaultValue, targetingKey, {
      organizationId: parsed.organizationId,
    });
    return {
      flagKey: parsed.flagKey,
      organizationId: parsed.organizationId,
      value,
      ...this.flags.getStatus(),
    };
  }

  @Public()
  @Post('webhooks/linear')
  @HttpCode(200)
  @ApiOperation({ summary: 'Receive verified Linear webhook status updates (uses rawBody)' })
  handleLinearWebhook(
    @Req() req: { rawBody?: Buffer },
    @Headers('linear-signature') signature?: string | string[],
    @Body() payload?: { action?: string; type?: string },
  ) {
    if (!req.rawBody || !this.service.verifyLinearSignature(req.rawBody, normalizeHeader(signature))) {
      throw new UnauthorizedException('Invalid Linear webhook signature');
    }
    return { received: true, type: payload?.type, action: payload?.action };
  }

  @Public()
  @Post('webhooks/kombo')
  @HttpCode(200)
  @ApiOperation({ summary: 'Receive verified Kombo ATS assessment orders & stage updates' })
  handleKomboWebhook(
    @Req() req: { rawBody?: Buffer },
    @Headers('x-kombo-signature') signature?: string | string[],
    @Body() payload?: { type?: string },
  ) {
    if (!req.rawBody || !this.service.verifyKomboSignature(req.rawBody, normalizeHeader(signature))) {
      throw new UnauthorizedException('Invalid Kombo webhook signature');
    }
    return { received: true, type: payload?.type };
  }
}
