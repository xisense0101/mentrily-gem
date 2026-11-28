import { z } from 'zod';
import type { ExecutionProviderTarget, UnitKind } from './course.js';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  '0.0.0.0',
  '127.0.0.1',
  '169.254.169.254',
  'metadata.google.internal',
  '::',
  '::1',
  '0:0:0:0:0:0:0:0',
  '0:0:0:0:0:0:0:1',
]);

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal'] as const;

function isPrivateIpv4(ip: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!match) return false;
  const octets = match.slice(1).map(Number);
  if (octets.some((octet) => octet < 0 || octet > 255)) return true;
  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

function hasObfuscatedNumericHost(rawUrl: string): boolean {
  const authorityMatch = /^https:\/\/([^/?#]+)/i.exec(rawUrl);
  if (!authorityMatch) return true;
  const withoutUserInfo = authorityMatch[1].split('@').pop() ?? '';
  if (withoutUserInfo.startsWith('[')) return false;
  const rawHost = withoutUserInfo.split(':')[0]?.toLowerCase().replace(/\.+$/, '') ?? '';
  if (!rawHost) return true;
  if (/^(?:\d+|0x[0-9a-f]+|0[0-7]+)$/i.test(rawHost)) return true;
  const segments = rawHost.split('.');
  return segments.some((segment) => /^(?:0x[0-9a-f]+|0[0-7]+)$/i.test(segment));
}

function decodeHexPairToIpv4(highHex: string, lowHex: string): string {
  const high = Number.parseInt(highHex, 16);
  const low = Number.parseInt(lowHex, 16);
  return `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;
}

function isIpv4SuffixBlocked(suffix: string): boolean {
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(suffix)) {
    return isPrivateIpv4(suffix);
  }
  const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(suffix);
  if (!hexMatch) return true;
  return isPrivateIpv4(decodeHexPairToIpv4(hexMatch[1], hexMatch[2]));
}

function isIpv4CompatibleIpv6Blocked(suffix: string): boolean {
  if (/^[0-9a-f]{1,4}$/i.test(suffix)) {
    return true;
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(suffix)) {
    return isPrivateIpv4(suffix);
  }
  const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(suffix);
  if (!hexMatch) return false;
  return isPrivateIpv4(decodeHexPairToIpv4(hexMatch[1], hexMatch[2]));
}

function isBlockedIpv6(ipv6: string): boolean {
  if (BLOCKED_HOSTNAMES.has(ipv6)) return true;
  if (/^f[cd][0-9a-f]{0,2}:/i.test(ipv6)) return true;
  if (/^fe[89ab][0-9a-f]?:/i.test(ipv6)) return true;
  if (/^ff[0-9a-f]{0,2}:/i.test(ipv6)) return true;
  if (ipv6.startsWith('::ffff:')) {
    return isIpv4SuffixBlocked(ipv6.slice('::ffff:'.length));
  }
  if (ipv6.startsWith('::')) {
    return isIpv4CompatibleIpv6Blocked(ipv6.slice(2));
  }
  return false;
}

/** Validates that a URL uses public HTTPS and rejects loopback, link-local, RFC1918, ULA, and obfuscated IPs. */
export function isSafeExternalHttpsUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '') {
    return false;
  }
  if (hasObfuscatedNumericHost(trimmed)) {
    return false;
  }

  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (!host || BLOCKED_HOSTNAMES.has(host)) return false;
  if (BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return false;
  if (isPrivateIpv4(host)) return false;

  if (host.startsWith('[') || host.includes(':')) {
    const ipv6 = host.replace(/^\[|\]$/g, '');
    if (isBlockedIpv6(ipv6)) return false;
  }

  return true;
}

export const safeExternalHttpsUrl = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(isSafeExternalHttpsUrl, 'Must be a public https:// URL');

export const OptionalExternalHttpsUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => value === '' || isSafeExternalHttpsUrl(value), 'Must be empty or a public https:// URL')
  .default('');

const BlockIdSchema = z.string().trim().min(1).max(120);
const StoragePathSchema = z.string().trim().max(512).optional();

export const TextBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal('text'),
  html: z.string().max(50_000).default(''),
});

export const ImageBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal('image'),
  url: OptionalExternalHttpsUrlSchema,
  storagePath: StoragePathSchema,
  presetIllustration: z.string().trim().max(120).optional(),
  alt: z.string().max(400).default(''),
  caption: z.string().max(600).default(''),
});

export const VideoBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal('video'),
  url: OptionalExternalHttpsUrlSchema,
  title: z.string().max(240).default(''),
  durationMinutes: z.number().finite().min(0).max(600).optional(),
  muxUploadId: z.string().trim().max(160).optional(),
  muxAssetId: z.string().trim().max(160).optional(),
  muxPlaybackId: z.string().trim().max(160).optional(),
  muxStatus: z.enum(['uploading', 'processing', 'ready', 'errored']).optional(),
});

export const PdfBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal('pdf'),
  title: z.string().max(240).default(''),
  url: OptionalExternalHttpsUrlSchema,
  storagePath: StoragePathSchema,
});

export const AudioBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal('audio'),
  title: z.string().max(240).default(''),
  url: OptionalExternalHttpsUrlSchema,
  storagePath: StoragePathSchema,
});

export const BannerBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal('banner'),
  tone: z.enum(['lavender', 'peach', 'sage', 'dark']).default('lavender'),
  heading: z.string().max(240).default(''),
  body: z.string().max(4000).default(''),
});

export const ResourceBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal('resource'),
  label: z.string().max(240).default(''),
  url: OptionalExternalHttpsUrlSchema,
  storagePath: StoragePathSchema,
});

export const LessonCodeTestCaseSchema = z.object({
  id: z.string().trim().min(1).max(120),
  name: z.string().trim().min(1).max(120),
  stdin: z.string().max(50_000).default(''),
  expectedStdout: z.string().max(10_000).default(''),
  hidden: z.boolean().default(false),
  weight: z.number().int().min(1).max(100).default(1),
});
export type LessonCodeTestCase = z.infer<typeof LessonCodeTestCaseSchema>;

export const CodeBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal('code'),
  language: z.string().trim().min(1).max(40).default('python'),
  starterCode: z.string().max(40_000).default(''),
  expectedStdout: z.string().max(10_000).default(''),
  testCases: z
    .array(LessonCodeTestCaseSchema)
    .max(30)
    .optional(),
});

export const WebBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal('web'),
  html: z.string().max(40_000).default('<main>Hello world</main>'),
  css: z.string().max(40_000).default(''),
  javascript: z.string().max(40_000).default(''),
  showFiles: z.object({ html: z.boolean(), css: z.boolean(), javascript: z.boolean() }).default({ html: true, css: true, javascript: true }),
});

export const EmbedBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal('embed'),
  title: z.string().max(240).default(''),
  embedUrl: OptionalExternalHttpsUrlSchema,
});

export const QuizBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal('quiz'),
  question: z.string().max(1000).default(''),
  choices: z.array(z.string().max(400)).min(2).max(10).default(['Option A', 'Option B']),
  selectionMode: z.enum(['single', 'multiple']).default('single'),
  correctIndex: z.number().int().min(0).max(9).optional(),
  correctIndexes: z.array(z.number().int().min(0).max(9)).max(10).optional(),
});

export const OpenEndedBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal('open_ended'),
  prompt: z.string().max(2000).default(''),
  rubric: z.string().max(2000).default(''),
});

export const CyberLabBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal('cyber_lab'),
  presetId: z.string().trim().max(120).default('cyber-network-triage'),
  objective: z.string().max(2000).default(''),
});

export const AiLabBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal('ai_lab'),
  presetId: z.string().trim().max(120).default('ai-gpu-finetune'),
  objective: z.string().max(2000).default(''),
});

export const NotebookBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal('notebook'),
  starterPython: z.string().max(40_000).default(''),
  objective: z.string().max(2000).default(''),
});

export const WhiteboardBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal('whiteboard'),
  title: z.string().max(240).default('Architecture Whiteboard'),
  scene: z.record(z.string(), z.unknown()).default({}),
});

export const UpsellBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal('upsell'),
  targetCourseId: z.string().trim().max(120).optional(),
  targetOrgSlug: z.string().trim().max(120).optional(),
  headline: z.string().max(240).default(''),
  ctaLabel: z.string().max(120).default('Explore Course'),
});

export const ReferralBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal('referral'),
  rewardText: z.string().max(600).default(''),
  sharePrompt: z.string().max(600).default(''),
});

export const LiveSessionBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal('live_session'),
  roomId: z.string().trim().min(1).max(64).default('cohort-live-room'),
  title: z.string().max(240).default('Live Cohort Session'),
  mode: z.enum(['hr_interview', 'cohort_breakout', 'webinar_10k']).default('cohort_breakout'),
  replayUrl: OptionalExternalHttpsUrlSchema,
});

export const LessonBlockTypeSchema = z.enum([
  'text',
  'image',
  'video',
  'pdf',
  'audio',
  'banner',
  'resource',
  'code',
  'web',
  'embed',
  'quiz',
  'open_ended',
  'cyber_lab',
  'ai_lab',
  'notebook',
  'whiteboard',
  'upsell',
  'referral',
  'live_session',
]);
export type LessonBlockType = z.infer<typeof LessonBlockTypeSchema>;

export const LessonBlockSchema = z.discriminatedUnion('type', [
  TextBlockSchema,
  ImageBlockSchema,
  VideoBlockSchema,
  PdfBlockSchema,
  AudioBlockSchema,
  BannerBlockSchema,
  ResourceBlockSchema,
  CodeBlockSchema,
  WebBlockSchema,
  EmbedBlockSchema,
  QuizBlockSchema,
  OpenEndedBlockSchema,
  CyberLabBlockSchema,
  AiLabBlockSchema,
  NotebookBlockSchema,
  WhiteboardBlockSchema,
  UpsellBlockSchema,
  ReferralBlockSchema,
  LiveSessionBlockSchema,
]);
export type LessonBlock = z.infer<typeof LessonBlockSchema>;

/** Blocks which own the learner's answer/workspace pane. A unit may contain at most one. */
export const RESPONSE_BLOCK_TYPES = [
  'quiz',
  'open_ended',
  'code',
  'web',
  'notebook',
  'cyber_lab',
  'ai_lab',
] as const satisfies readonly LessonBlockType[];

export type ResponseBlockType = (typeof RESPONSE_BLOCK_TYPES)[number];

export function isResponseBlockType(type: LessonBlockType): type is ResponseBlockType {
  return (RESPONSE_BLOCK_TYPES as readonly LessonBlockType[]).includes(type);
}

export function getResponseBlock(blocks: readonly LessonBlock[]): LessonBlock | undefined {
  return blocks.find((block) => isResponseBlockType(block.type));
}

export function getResponseBlocks(blocks: readonly LessonBlock[]): LessonBlock[] {
  return blocks.filter((block) => isResponseBlockType(block.type));
}

export function hasValidUnitComposition(blocks: readonly LessonBlock[]): boolean {
  return getResponseBlocks(blocks).length <= 1;
}

/** Migrates legacy multi-workspace units by retaining the response matching the stored unit kind. */
export function canonicalizeUnitComposition(
  blocks: readonly LessonBlock[],
  kind?: UnitKind | string,
): LessonBlock[] {
  const responses = getResponseBlocks(blocks);
  if (responses.length <= 1) return blocks.map((block) => ({ ...block }));

  const preferredTypes: Partial<Record<UnitKind, readonly LessonBlockType[]>> = {
    QUIZ: ['quiz', 'open_ended'],
    CODE: ['code', 'web'],
    NOTEBOOK: ['notebook'],
    CYBER_LAB: ['cyber_lab'],
    AI_LAB: ['ai_lab'],
  };
  const preferred = preferredTypes[kind as UnitKind] ?? [];
  const selected = responses.find((block) => preferred.includes(block.type)) ?? responses[0];
  return blocks
    .filter((block) => !isResponseBlockType(block.type) || block.id === selected?.id)
    .map((block) => ({ ...block }));
}

export const MAX_UNIT_DRAFT_BYTES = 262_144;
const utf8Encoder = new TextEncoder();

export const UnitDraftPayloadSchema = z
  .object({
    blocks: z.array(LessonBlockSchema).max(100),
  })
  .refine(
    (payload) => utf8Encoder.encode(JSON.stringify(payload)).length <= MAX_UNIT_DRAFT_BYTES,
    `Unit draft payload must not exceed ${MAX_UNIT_DRAFT_BYTES} bytes (256 KB)`,
  )
  .refine(
    (payload) => hasValidUnitComposition(payload.blocks),
    'A unit can contain only one response workspace (quiz, written answer, coding, web, notebook, cyber lab, or AI lab)',
  );
export type UnitDraftPayload = z.infer<typeof UnitDraftPayloadSchema>;

export type PaletteBlockCategory = 'content' | 'interactive' | 'marketing';

export interface PaletteBlockCatalogEntry {
  readonly type: LessonBlockType;
  readonly category: PaletteBlockCategory;
  readonly label: string;
  readonly description: string;
}

export const PALETTE_BLOCK_CATALOG: Record<PaletteBlockCategory, readonly PaletteBlockCatalogEntry[]> = {
  content: [
    { type: 'text', category: 'content', label: 'Text', description: 'Rich text lesson narrative' },
    { type: 'image', category: 'content', label: 'Image', description: 'Uploaded media or editorial SVG' },
    { type: 'video', category: 'content', label: 'Video', description: 'Hosted video walkthrough' },
    { type: 'pdf', category: 'content', label: 'PDF Viewer', description: 'Embedded PDF handout' },
    { type: 'audio', category: 'content', label: 'Audio', description: 'Voiceover or briefing track' },
    { type: 'banner', category: 'content', label: 'Banner', description: 'Highlighted callout card' },
    { type: 'resource', category: 'content', label: 'Resource', description: 'Downloadable reference link' },
    { type: 'code', category: 'content', label: 'Code', description: 'Runnable code exercise' },
    { type: 'web', category: 'content', label: 'Web Project', description: 'HTML, CSS and JavaScript workspace' },
    { type: 'embed', category: 'content', label: 'Embed', description: 'External HTTPS iframe embed' },
  ],
  interactive: [
    { type: 'quiz', category: 'interactive', label: 'Quiz', description: 'Graded multiple-choice check' },
    { type: 'open_ended', category: 'interactive', label: 'Open-ended', description: 'Written learner reflection' },
    { type: 'cyber_lab', category: 'interactive', label: 'Cyber Lab', description: 'Isolated security microVM' },
    { type: 'ai_lab', category: 'interactive', label: 'AI GPU', description: 'GPU training sandbox' },
    { type: 'notebook', category: 'interactive', label: 'Notebook', description: 'Browser Python notebook' },
    { type: 'whiteboard', category: 'interactive', label: 'Whiteboard', description: 'Interactive diagram canvas' },
    { type: 'live_session', category: 'interactive', label: 'Live Session', description: 'LiveKit classroom, interview, or webinar stage' },
  ],
  marketing: [
    { type: 'upsell', category: 'marketing', label: 'Upsell', description: 'Next-course promotion card' },
    { type: 'referral', category: 'marketing', label: 'Referral', description: 'Learner share & reward prompt' },
  ],
} as const;

let fallbackIdCounter = 0;

function generateBlockId(): string {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  if (randomUuid) return randomUuid;
  fallbackIdCounter += 1;
  return `block-${Date.now().toString(36)}-${fallbackIdCounter.toString(36)}`;
}

/** Creates a valid defaulted block for author insertion into the lesson canvas. */
export function createDefaultBlock(type: LessonBlockType, id = generateBlockId()): LessonBlock {
  switch (type) {
    case 'text':
      return { id, type: 'text', html: '<p></p>' };
    case 'image':
      return { id, type: 'image', url: '', alt: '', caption: '' };
    case 'video':
      return { id, type: 'video', url: '', title: '' };
    case 'pdf':
      return { id, type: 'pdf', title: '', url: '' };
    case 'audio':
      return { id, type: 'audio', title: '', url: '' };
    case 'banner':
      return { id, type: 'banner', tone: 'lavender', heading: '', body: '' };
    case 'resource':
      return { id, type: 'resource', label: '', url: '' };
    case 'code':
      return { id, type: 'code', language: 'python', starterCode: '', expectedStdout: '' };
    case 'web':
      return { id, type: 'web', html: '<main>Hello world</main>', css: '', javascript: '', showFiles: { html: true, css: true, javascript: true } };
    case 'embed':
      return { id, type: 'embed', title: '', embedUrl: '' };
    case 'quiz':
      return { id, type: 'quiz', question: '', choices: ['Option A', 'Option B'], selectionMode: 'single', correctIndex: 0 };
    case 'open_ended':
      return { id, type: 'open_ended', prompt: '', rubric: '' };
    case 'cyber_lab':
      return { id, type: 'cyber_lab', presetId: 'cyber-network-triage', objective: '' };
    case 'ai_lab':
      return { id, type: 'ai_lab', presetId: 'ai-gpu-finetune', objective: '' };
    case 'notebook':
      return { id, type: 'notebook', starterPython: '', objective: '' };
    case 'whiteboard':
      return { id, type: 'whiteboard', title: 'Architecture Whiteboard', scene: {} };
    case 'upsell':
      return { id, type: 'upsell', headline: '', ctaLabel: 'Explore Course' };
    case 'referral':
      return { id, type: 'referral', rewardText: '', sharePrompt: '' };
    case 'live_session':
      return { id, type: 'live_session', roomId: 'cohort-live-room', title: 'Live Cohort Session', mode: 'cohort_breakout', replayUrl: '' };
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function pushSafeBlock<T extends LessonBlock>(target: LessonBlock[], schema: z.ZodType<T>, candidate: unknown): boolean {
  const parsed = schema.safeParse(candidate);
  if (!parsed.success) return false;
  target.push(parsed.data);
  return true;
}

function normalizeLegacyQuiz(raw: Record<string, unknown>, id: string): LessonBlock | null {
  const question = nonEmptyString(raw.quizQuestion)?.slice(0, 1000);
  if (!question) return null;

  const rawChoices = Array.isArray(raw.quizChoices)
    ? raw.quizChoices
        .filter((choice): choice is string => typeof choice === 'string' && choice.trim().length > 0)
        .map((choice) => choice.slice(0, 400))
    : [];
  const choices =
    rawChoices.length >= 2
      ? rawChoices.slice(0, 10)
      : [...rawChoices, 'Option A', 'Option B'].slice(0, 2);

  const rawIndex = typeof raw.correctChoiceIndex === 'number' && Number.isInteger(raw.correctChoiceIndex)
    ? raw.correctChoiceIndex
    : 0;
  const correctIndex = Math.max(0, Math.min(choices.length - 1, rawIndex));

  const parsed = QuizBlockSchema.safeParse({ id, type: 'quiz', question, choices, correctIndex });
  return parsed.success ? parsed.data : null;
}

/** Normalizes structured `blocks` or legacy unit JSON payloads into ordered LessonBlock items. */
export function normalizeUnitContentToBlocks(kind: UnitKind | string, rawContent: unknown): LessonBlock[] {
  if (!rawContent || typeof rawContent !== 'object' || Array.isArray(rawContent)) {
    return [];
  }

  const record = rawContent as Record<string, unknown>;
  if (Array.isArray(record.blocks)) {
    const validBlocks: LessonBlock[] = [];
    for (const candidate of record.blocks) {
      pushSafeBlock(validBlocks, LessonBlockSchema, candidate);
    }
    return validBlocks;
  }

  const normalized: LessonBlock[] = [];
  const nextId = () => `legacy-block-${normalized.length}`;

  const html = nonEmptyString(record.html)?.slice(0, 50_000);
  const summary = nonEmptyString(record.summary);
  if (html) {
    pushSafeBlock(normalized, TextBlockSchema, { id: nextId(), type: 'text', html });
  } else if (summary) {
    pushSafeBlock(normalized, TextBlockSchema, {
      id: nextId(),
      type: 'text',
      html: `<p>${escapeHtml(summary)}</p>`.slice(0, 50_000),
    });
  }

  const objective = nonEmptyString(record.objective);
  const template = nonEmptyString(record.template)?.slice(0, 120);
  const starterCode = nonEmptyString(record.starterCode)?.slice(0, 40_000);
  let starterCodeConsumed = false;

  if (objective || template) {
    if (kind === 'CYBER_LAB') {
      pushSafeBlock(normalized, CyberLabBlockSchema, {
        id: nextId(),
        type: 'cyber_lab',
        presetId: template ?? 'cyber-network-triage',
        objective: (objective ?? '').slice(0, 2000),
      });
    } else if (kind === 'AI_LAB') {
      pushSafeBlock(normalized, AiLabBlockSchema, {
        id: nextId(),
        type: 'ai_lab',
        presetId: template ?? 'ai-gpu-finetune',
        objective: (objective ?? '').slice(0, 2000),
      });
    } else if (kind === 'NOTEBOOK') {
      starterCodeConsumed = Boolean(starterCode);
      pushSafeBlock(normalized, NotebookBlockSchema, {
        id: nextId(),
        type: 'notebook',
        starterPython: starterCode ?? '',
        objective: (objective ?? '').slice(0, 2000),
      });
    } else if (objective && !html && !summary) {
      pushSafeBlock(normalized, TextBlockSchema, {
        id: nextId(),
        type: 'text',
        html: `<p>${escapeHtml(objective)}</p>`.slice(0, 50_000),
      });
    }
  }

  const quizBlock = normalizeLegacyQuiz(record, nextId());
  if (quizBlock) {
    normalized.push(quizBlock);
  }

  if (starterCode && !starterCodeConsumed) {
    const language = (nonEmptyString(record.language) ?? 'python').slice(0, 40);
    const expectedStdout =
      typeof record.expectedStdout === 'string' ? record.expectedStdout.slice(0, 10_000) : '';
    pushSafeBlock(normalized, CodeBlockSchema, {
      id: nextId(),
      type: 'code',
      language,
      starterCode,
      expectedStdout,
    });
  }

  const legacyUrl = nonEmptyString(record.url);
  if (kind === 'VIDEO' && legacyUrl && legacyUrl.length <= 2048 && isSafeExternalHttpsUrl(legacyUrl)) {
    pushSafeBlock(normalized, VideoBlockSchema, { id: nextId(), type: 'video', url: legacyUrl, title: '' });
  }

  return normalized;
}

/** Returns a cloned block array with all answer keys stripped from quiz blocks for learner views. */
export function sanitizeBlocksForLearner(blocks: readonly LessonBlock[]): LessonBlock[] {
  return blocks.map((block) => {
    if (block.type === 'quiz') {
      const { correctIndex: _omitted, correctIndexes: _omittedMany, choices, ...rest } = block;
      return { ...rest, choices: [...choices] };
    }
    if (block.type === 'code') {
      return {
        ...block,
        testCases: block.testCases?.filter((testCase) => !testCase.hidden).map((testCase) => ({ ...testCase })),
      };
    }
    return { ...block };
  });
}

const KIND_DEFAULT_PROVIDER: Record<UnitKind, ExecutionProviderTarget> = {
  TEXT: 'none',
  VIDEO: 'none',
  CODE: 'onlinecompiler',
  NOTEBOOK: 'jupyterlite',
  CYBER_LAB: 'e2b',
  AI_LAB: 'modal',
  WHITEBOARD: 'none',
  LIVE_SESSION: 'none',
  QUIZ: 'none',
};

const BLOCK_PRIORITY_DERIVATIONS: ReadonlyArray<{
  readonly blockType: LessonBlockType;
  readonly kind: UnitKind;
  readonly executionProvider: ExecutionProviderTarget;
}> = [
  { blockType: 'cyber_lab', kind: 'CYBER_LAB', executionProvider: 'e2b' },
  { blockType: 'ai_lab', kind: 'AI_LAB', executionProvider: 'modal' },
  { blockType: 'notebook', kind: 'NOTEBOOK', executionProvider: 'jupyterlite' },
  { blockType: 'web', kind: 'CODE', executionProvider: 'webcontainer' },
  { blockType: 'code', kind: 'CODE', executionProvider: 'onlinecompiler' },
  { blockType: 'whiteboard', kind: 'WHITEBOARD', executionProvider: 'none' },
  { blockType: 'quiz', kind: 'QUIZ', executionProvider: 'none' },
  { blockType: 'video', kind: 'VIDEO', executionProvider: 'none' },
];

/** Derives the primary unit kind and execution provider from the blocks present in a lesson. */
export function deriveUnitKindFromBlocks(
  blocks: readonly LessonBlock[],
  fallbackKind: UnitKind = 'TEXT',
): { kind: UnitKind; executionProvider: ExecutionProviderTarget } {
  if (blocks.length === 0) {
    return {
      kind: fallbackKind,
      executionProvider: KIND_DEFAULT_PROVIDER[fallbackKind],
    };
  }

  for (const rule of BLOCK_PRIORITY_DERIVATIONS) {
    if (blocks.some((block) => block.type === rule.blockType)) {
      return { kind: rule.kind, executionProvider: rule.executionProvider };
    }
  }

  if (fallbackKind === 'LIVE_SESSION') {
    return { kind: 'LIVE_SESSION', executionProvider: 'none' };
  }

  return { kind: 'TEXT', executionProvider: 'none' };
}

export const UnitExperienceProfileSchema = z.enum(['READING', 'MCQ', 'MULTI_SELECT', 'CODING', 'WEB', 'DESCRIPTIVE', 'NOTEBOOK', 'CYBER_LAB', 'AI_LAB']);
export type UnitExperienceProfile = z.infer<typeof UnitExperienceProfileSchema>;

/** Selects the learner workspace while keeping the ordered block document as the source of truth. */
export function deriveUnitExperienceProfile(blocks: readonly LessonBlock[]): UnitExperienceProfile {
  const response = getResponseBlock(blocks);
  if (!response) return 'READING';
  if (response.type === 'web') return 'WEB';
  if (response.type === 'notebook') return 'NOTEBOOK';
  if (response.type === 'code') return 'CODING';
  if (response.type === 'quiz') return response.selectionMode === 'multiple' ? 'MULTI_SELECT' : 'MCQ';
  if (response.type === 'open_ended') return 'DESCRIPTIVE';
  if (response.type === 'cyber_lab') return 'CYBER_LAB';
  if (response.type === 'ai_lab') return 'AI_LAB';
  return 'READING';
}
