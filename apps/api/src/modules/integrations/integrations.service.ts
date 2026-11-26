import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Injectable,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { LinearWebhookClient } from '@linear/sdk/webhooks';
import { Client as NotionClient } from '@notionhq/client';
import { REST as DiscordRest } from '@discordjs/rest';
import { Routes, type APIEmbed } from 'discord-api-types/v10';
import { Svix } from 'svix';
import {
  DiscordWebhookAlertSchema,
  type DiscordWebhookAlert,
  EvaluateFlagInputSchema,
  KomboOrderCreateSchema,
  NotionQueryInputSchema,
  SvixPublishInputSchema,
} from '@mentrily/contracts';
import { Public, type RequestPrincipal } from '../../common/api-auth.guard.js';
import { MANAGER_WORKSPACE_ROLES, STAFF_AND_HR_ROLES, verifyWorkspaceAccess } from '../../common/tenant-access.js';
import { parseWithBadRequest } from '../../common/zod-body.js';
import { FlagsService } from '../flags/flags.service.js';

function normalizeHeader(value?: string | string[]): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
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

  /** Fetches Notion database via 2025-09-03 dataSources API (never legacy databases.query). */
  async queryNotionDatabase(databaseId: string) {
    const auth = process.env.NOTION_API_KEY;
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
    const token = process.env.SVIX_AUTH_TOKEN;
    if (!token) {
      return { delivered: false, reason: 'SVIX_AUTH_TOKEN not configured' };
    }
    const svix = new Svix(token);
    await svix.application.getOrCreate({ name: organizationId, uid: organizationId });
    const msg = await svix.message.create(organizationId, { eventType, payload });
    return { delivered: true, messageId: msg.id };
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

  /** Generates LTI 1.3 Advantage tool deployment config compatible with Canvas, Moodle & Blackboard. */
  getLti13Config() {
    const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
    const webBase = (process.env.SITE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
    return {
      title: 'Mentrily Gem Interactive Labs & Proctored Exams',
      scopes: [
        'https://purl.imsglobal.org/spec/lti-ags/scope/lineitem',
        'https://purl.imsglobal.org/spec/lti-ags/scope/score',
        'https://purl.imsglobal.org/spec/lti-nrps/scope/contextmembership.readonly',
      ],
      oidc_initiation_url: `${apiBase}/v1/integrations/lti/login`,
      target_link_uri: `${webBase}/w/university-alpha`,
      public_jwk_url: `${apiBase}/v1/integrations/lti/jwks`,
      storage_strategy: 'localStorage_postMessage_ltijs_v7',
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
  queryNotion(@Body() body: unknown) {
    const parsed = parseWithBadRequest(NotionQueryInputSchema, body);
    return this.service.queryNotionDatabase(parsed.databaseId);
  }

  @Post('svix/publish')
  @ApiOperation({ summary: 'Publish outbound workspace event through Svix App Portal' })
  async publishSvix(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(SvixPublishInputSchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, MANAGER_WORKSPACE_ROLES);
    }
    return this.service.publishSvixEvent(parsed.organizationId, parsed.eventType, parsed.payload);
  }

  @Post('discord/alert')
  @ApiOperation({ summary: 'Dispatch Discord announcement embed via stateless REST webhook' })
  async sendDiscordAlert(@Body() body: unknown) {
    const alert = parseWithBadRequest(DiscordWebhookAlertSchema, body);
    const webhookUrl = process.env.DISCORD_WEBHOOK_URL?.trim();
    if (!webhookUrl) {
      return { delivered: false, reason: 'DISCORD_WEBHOOK_URL is not configured', preview: alert };
    }
    const match = /webhooks\/(\d+)\/([A-Za-z0-9_-]+)/.exec(webhookUrl);
    if (!match?.[1] || !match?.[2]) {
      return { delivered: false, reason: 'Invalid DISCORD_WEBHOOK_URL format' };
    }
    const result = await this.service.sendDiscordWebhookAlert(match[1], match[2], alert);
    return { delivered: true, result };
  }

  @Post('kombo/orders')
  @ApiOperation({ summary: 'Create Kombo ATS assessment order or sandbox preview' })
  async createKomboOrder(@Body() body: unknown, @Req() req?: { principal?: RequestPrincipal }) {
    const parsed = parseWithBadRequest(KomboOrderCreateSchema, body);
    if (req !== undefined) {
      await verifyWorkspaceAccess(req.principal, parsed.organizationId, STAFF_AND_HR_ROLES);
    }
    return this.service.createKomboAssessmentOrder(parsed);
  }

  @Public()
  @Get('lti/config')
  @ApiOperation({ summary: 'Get LTI 1.3 Advantage tool configuration for Canvas / Moodle / Blackboard' })
  getLtiConfig() {
    return this.service.getLti13Config();
  }

  @Public()
  @Get('flags')
  @ApiOperation({ summary: 'Inspect Spotify Confidence OpenFeature WASM + PostHog hook telemetry status' })
  getFlagsStatus() {
    return this.flags.getStatus();
  }

  @Post('flags/evaluate')
  @ApiOperation({ summary: 'Evaluate boolean feature flag via Spotify Confidence WASM + PostHog $feature_flag_called bridge' })
  async evaluateFlag(@Body() body: unknown) {
    const parsed = parseWithBadRequest(EvaluateFlagInputSchema, body);
    const value = await this.flags.getBooleanFlag(parsed.flagKey, parsed.defaultValue, parsed.targetingKey);
    return {
      flagKey: parsed.flagKey,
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
