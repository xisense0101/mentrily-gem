import { z } from 'zod';

const BLOCKED_HOSTNAMES = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', '169.254.169.254', 'metadata.google.internal']);

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.local') || host.endsWith('.internal')) return false;
    if (/^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

const SafeHttpsUrlSchema = z.string().url().refine(isSafeHttpsUrl, 'Must be a public https:// URL');

export const PluginUiSlotSchema = z.enum([
  'creator.course.sidebar',
  'creator.unit.inspector',
  'admin.analytics.tab',
  'admin.integrations.card',
  'learner.course.drawer',
]);

export const PluginManifestSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9._-]{1,80}$/),
  name: z.string().trim().min(2).max(80),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  publisher: z.string().trim().min(2).max(80),
  scopes: z.array(z.string().min(3).max(60)).min(1).max(20),
  events: z.array(z.string().min(3).max(80)).max(25).default([]),
  uiSlots: z
    .array(
      z.object({
        slot: PluginUiSlotSchema,
        label: z.string().min(2).max(60),
        iframeUrl: SafeHttpsUrlSchema,
      }),
    )
    .max(5)
    .default([]),
  webhookUrl: SafeHttpsUrlSchema.optional(),
});
export type PluginManifest = z.infer<typeof PluginManifestSchema>;

export const SvixEventTypeSchema = z.enum([
  'student.enrolled',
  'course.published',
  'exam.completed',
  'score.below_threshold',
  'proctoring.critical_violation',
  'partner.seat_allocated',
  'ats.assessment.completed',
]);

export const LinearIssueCreateSchema = z.object({
  teamId: z.string().min(1),
  title: z.string().trim().min(3).max(200),
  description: z.string().max(10000),
  priority: z.number().int().min(0).max(4).default(2),
  posthogReplayUrl: SafeHttpsUrlSchema.optional(),
  sentryIssueUrl: SafeHttpsUrlSchema.optional(),
});

export const DiscordWebhookAlertSchema = z.object({
  title: z.string().min(1).max(256),
  description: z.string().min(1).max(4096),
  color: z.number().int().min(0).max(0xffffff).default(0x6f33f0),
  waitForMessageId: z.boolean().default(true),
  fields: z
    .array(
      z.object({
        name: z.string().min(1).max(256),
        value: z.string().min(1).max(1024),
        inline: z.boolean().default(true),
      }),
    )
    .max(25)
    .default([]),
});
export type DiscordWebhookAlert = z.infer<typeof DiscordWebhookAlertSchema>;

export const CreateApiKeySchema = z.object({
  organizationId: z.string().uuid(),
  name: z.string().trim().min(2).max(80),
  scopes: z
    .array(z.enum(['courses:read', 'courses:write', 'labs:execute', 'proctoring:write', 'analytics:read']))
    .min(1)
    .max(5),
  /** Lifetime in days. Short-lived credentials are safer for integrations and demos. */
  expiresInDays: z.number().int().min(1).max(3650).default(90),
});
export type CreateApiKeyInput = z.infer<typeof CreateApiKeySchema>;

export const PlanVideoSessionSchema = z.object({
  organizationId: z.string().uuid(),
  mode: z.enum(['hr_interview', 'cohort_breakout', 'webinar_10k']),
  title: z.string().trim().min(2).max(160),
  roomId: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{2,64}$/),
});
export type PlanVideoSessionInput = z.infer<typeof PlanVideoSessionSchema>;

export const SvixPublishInputSchema = z.object({
  organizationId: z.string().uuid(),
  eventType: SvixEventTypeSchema,
  payload: z.record(z.string(), z.unknown()).default({}),
});

export const NotionQueryInputSchema = z.object({
  databaseId: z.string().trim().min(8).max(80),
});

export const KomboOrderCreateSchema = z.object({
  candidateEmail: z.string().email(),
  candidateName: z.string().trim().min(2).max(120),
  assessmentPackageId: z.string().trim().min(2).max(80),
  organizationId: z.string().uuid(),
});

export const EvaluateFlagInputSchema = z.object({
  flagKey: z.string().trim().min(2).max(120),
  defaultValue: z.boolean().default(false),
  targetingKey: z.string().trim().min(1).max(120).optional(),
});
