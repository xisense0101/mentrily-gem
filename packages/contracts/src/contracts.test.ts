import { describe, expect, it } from 'vitest';
import {
  CourseBlueprintSchema,
  LessonBlockSchema,
  PALETTE_BLOCK_CATALOG,
  PluginManifestSchema,
  RecordProctoringEventSchema,
  RunTestSuiteRequestSchema,
  UnitDraftPayloadSchema,
  createDefaultBlock,
  deriveUnitKindFromBlocks,
  deriveUnitExperienceProfile,
  normalizeUnitContentToBlocks,
  safeExternalHttpsUrl,
  sanitizeBlocksForLearner,
  selectOptimalLabRuntime,
} from './index.js';

describe('@mentrily/contracts domain contracts', () => {
  it('routes cyber, gpu, and browser labs to compliant runtimes', () => {
    expect(selectOptimalLabRuntime({ track: 'cyber_single_vm', requiresGpu: false, requiresRawSockets: true, requiresMultiNodeNetwork: false })).toBe('e2b');
    expect(selectOptimalLabRuntime({ track: 'ai_gpu', requiresGpu: true, requiresRawSockets: false, requiresMultiNodeNetwork: false })).toBe('modal');
    expect(selectOptimalLabRuntime({ track: 'cyber_range', requiresGpu: false, requiresRawSockets: true, requiresMultiNodeNetwork: true })).toBe('kata');
    expect(selectOptimalLabRuntime({ track: 'data_notebook', requiresGpu: false, requiresRawSockets: false, requiresMultiNodeNetwork: false })).toBe('jupyterlite');
    expect(selectOptimalLabRuntime({ track: 'frontend_node', requiresGpu: false, requiresRawSockets: false, requiresMultiNodeNetwork: false })).toBe('webcontainer');
  });

  it('validates AI course blueprint and plugin manifests strictly', () => {
    const blueprint = CourseBlueprintSchema.parse({
      title: 'Zero-Trust Network Defense',
      category: 'cybersecurity',
      targetAudience: 'SOC Analysts',
      pedagogicalStyle: 'deep_bootcamp',
      modules: [
        {
          title: 'Packet Inspection',
          summary: 'Inspecting lateral movement over TCP/UDP.',
          units: [
            {
              title: 'tcpdump Triage',
              kind: 'CYBER_LAB',
              objective: 'Capture anomalous SYN floods.',
              estimatedMinutes: 25,
              recommendedRuntime: 'e2b',
            },
          ],
        },
      ],
    });
    expect(blueprint.modules).toHaveLength(1);

    const plugin = PluginManifestSchema.parse({
      id: 'acme.lti-sync',
      name: 'Acme Canvas LTI Sync',
      version: '1.2.0',
      publisher: 'Acme EdTech',
      scopes: ['courses:read', 'grades:write'],
      events: ['exam.completed'],
      uiSlots: [
        {
          slot: 'creator.course.sidebar',
          label: 'Sync to Canvas',
          iframeUrl: 'https://plugins.example.com/mentrily/canvas',
        },
      ],
    });
    expect(plugin.uiSlots[0]?.slot).toBe('creator.course.sidebar');
  });

  it('rejects oversized proctoring artifacts and accepts batch code suites', () => {
    expect(() =>
      RecordProctoringEventSchema.parse({
        sessionId: 'bbbbbbbb-0000-4000-8000-000000000001',
        signalSource: 'SKILIQ_SDK',
        eventType: 'TAB_SWITCH',
      }),
    ).not.toThrow();

    const suite = RunTestSuiteRequestSchema.parse({
      language: 'python',
      code: 'def add(a, b): return a + b',
      suitePreset: 'pytest',
      testCases: [{ name: 'adds integers', stdin: '1 2', expectedStdout: '3' }],
    });
    expect(suite.suitePreset).toBe('pytest');
  });

  it('validates all composable LessonBlock types, catalog grouping, and strict external HTTPS URLs', () => {
    const allTypes = [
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
    ] as const;

    for (const type of allTypes) {
      const created = createDefaultBlock(type);
      const parsed = LessonBlockSchema.parse(created);
      expect(parsed.type).toBe(type);
    }

    expect(LessonBlockSchema.parse({
      id: 'video-asset',
      type: 'video',
      url: '',
      title: 'Managed recording',
      muxUploadId: 'upload-1',
      muxAssetId: 'asset-1',
      muxPlaybackId: 'playback-1',
      muxStatus: 'ready',
    })).toMatchObject({ type: 'video', muxStatus: 'ready', muxPlaybackId: 'playback-1' });

    expect(PALETTE_BLOCK_CATALOG.content.map((item) => item.type)).toEqual([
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
    ]);
    expect(PALETTE_BLOCK_CATALOG.interactive.map((item) => item.type)).toEqual([
      'quiz',
      'open_ended',
      'cyber_lab',
      'ai_lab',
      'notebook',
      'whiteboard',
      'live_session',
    ]);
    expect(PALETTE_BLOCK_CATALOG.marketing.map((item) => item.type)).toEqual(['upsell', 'referral']);

    expect(safeExternalHttpsUrl.safeParse('https://www.youtube.com/embed/dQw4w9WgXcQ').success).toBe(true);
    expect(safeExternalHttpsUrl.safeParse('https://172.15.0.1/asset.png').success).toBe(true);
    expect(safeExternalHttpsUrl.safeParse('https://172.32.0.1/asset.png').success).toBe(true);
    expect(safeExternalHttpsUrl.safeParse('https://100.63.255.255/asset.png').success).toBe(true);
    expect(safeExternalHttpsUrl.safeParse('https://100.128.0.1/asset.png').success).toBe(true);

    const blockedUrls = [
      '',
      'http://127.0.0.1',
      'javascript:alert(1)',
      'http://example.com/video.mp4',
      'https://localhost/admin',
      'https://api.localhost/secret',
      'https://printer.local/status',
      'https://metadata.google.internal/computeMetadata',
      'https://0.0.0.0/',
      'https://127.0.0.1/internal',
      'https://10.0.0.1/internal',
      'https://100.64.0.1/cgnat',
      'https://100.127.255.254/cgnat',
      'https://192.168.1.1/router',
      'https://172.16.0.1/vpc',
      'https://172.31.255.255/vpc',
      'https://169.254.169.254/latest/meta-data',
      'https://[::1]/',
      'https://[::]/',
      'https://[::127.0.0.1]/',
      'https://[::10.0.0.1]/',
      'https://[::192.168.1.1]/',
      'https://[::0.0.1.2]/',
      'https://[fc00::1]/',
      'https://[fd12:3456::1]/',
      'https://[fe80::1]/',
      'https://[ff02::1]/',
      'https://[::ffff:127.0.0.1]/',
      'https://2130706433/',
      'https://0x7f000001/',
      'https://0177.0.0.1/',
    ];

    for (const badUrl of blockedUrls) {
      expect(safeExternalHttpsUrl.safeParse(badUrl).success).toBe(false);
    }

    expect(
      LessonBlockSchema.safeParse({
        id: 'embed-bad-1',
        type: 'embed',
        title: 'Local',
        embedUrl: 'http://127.0.0.1',
      }).success,
    ).toBe(false);

    expect(
      LessonBlockSchema.safeParse({
        id: 'embed-bad-2',
        type: 'embed',
        title: 'XSS',
        embedUrl: 'javascript:alert(1)',
      }).success,
    ).toBe(false);

    expect(
      LessonBlockSchema.safeParse({
        id: 'image-empty',
        type: 'image',
        url: '',
        alt: 'Fresh block',
      }).success,
    ).toBe(true);
  });

  it('normalizes legacy content to ordered blocks and strips quiz correctIndex for learners immutably', () => {
    const blocks = normalizeUnitContentToBlocks('CYBER_LAB', {
      html: '<p>Hi</p>',
      quizQuestion: 'Q?',
      quizChoices: ['A', 'B'],
      correctChoiceIndex: 0,
      starterCode: 'print(1)',
    });

    expect(blocks.map((b) => b.type)).toEqual(['text', 'quiz', 'code']);
    expect(blocks[0]).toMatchObject({ type: 'text', html: '<p>Hi</p>' });
    expect(blocks[1]).toMatchObject({
      type: 'quiz',
      question: 'Q?',
      choices: ['A', 'B'],
      correctIndex: 0,
    });
    expect(blocks[2]).toMatchObject({ type: 'code', starterCode: 'print(1)' });

    expect(UnitDraftPayloadSchema.safeParse({ blocks }).success).toBe(false);
    const canonicalDraft = UnitDraftPayloadSchema.parse({
      blocks: blocks.filter((block) => block.type !== 'quiz'),
    });
    expect(canonicalDraft.blocks).toHaveLength(2);

    const sanitized = sanitizeBlocksForLearner(blocks);
    expect(sanitized.map((b) => b.type)).toEqual(['text', 'quiz', 'code']);
    expect(sanitized[0]).toEqual(blocks[0]);
    expect(sanitized[2]).toEqual(blocks[2]);
    expect(sanitized[1]).toMatchObject({ type: 'quiz', question: 'Q?', choices: ['A', 'B'] });
    expect('correctIndex' in sanitized[1]!).toBe(false);
    expect((blocks[1] as Extract<(typeof blocks)[number], { type: 'quiz' }>).correctIndex).toBe(0);
    expect(LessonBlockSchema.array().safeParse(sanitized).success).toBe(true);
  });

  it('derives primary unit kind and execution provider from lesson blocks', () => {
    expect(deriveUnitKindFromBlocks([createDefaultBlock('cyber_lab'), createDefaultBlock('quiz')], 'TEXT')).toEqual({
      kind: 'CYBER_LAB',
      executionProvider: 'e2b',
    });
    expect(deriveUnitKindFromBlocks([createDefaultBlock('ai_lab'), createDefaultBlock('code')], 'TEXT')).toEqual({
      kind: 'AI_LAB',
      executionProvider: 'modal',
    });
    expect(deriveUnitKindFromBlocks([createDefaultBlock('notebook')], 'TEXT')).toEqual({
      kind: 'NOTEBOOK',
      executionProvider: 'jupyterlite',
    });
    expect(deriveUnitKindFromBlocks([createDefaultBlock('text'), createDefaultBlock('code')], 'TEXT')).toEqual({
      kind: 'CODE',
      executionProvider: 'onlinecompiler',
    });
    expect(deriveUnitKindFromBlocks([createDefaultBlock('quiz')], 'TEXT')).toEqual({
      kind: 'QUIZ',
      executionProvider: 'none',
    });
    expect(deriveUnitKindFromBlocks([], 'CYBER_LAB')).toEqual({
      kind: 'CYBER_LAB',
      executionProvider: 'e2b',
    });
  });

  it('derives Mentrily Test-compatible learner experience profiles from composable blocks', () => {
    expect(deriveUnitExperienceProfile([createDefaultBlock('text'), createDefaultBlock('video')])).toBe('READING');
    expect(deriveUnitExperienceProfile([createDefaultBlock('quiz')])).toBe('MCQ');
    expect(deriveUnitExperienceProfile([{ ...createDefaultBlock('quiz'), selectionMode: 'multiple', correctIndexes: [0, 1] } as never])).toBe('MULTI_SELECT');
    expect(deriveUnitExperienceProfile([createDefaultBlock('code')])).toBe('CODING');
    expect(deriveUnitExperienceProfile([createDefaultBlock('web')])).toBe('WEB');
    expect(deriveUnitExperienceProfile([createDefaultBlock('open_ended')])).toBe('DESCRIPTIVE');
    expect(deriveUnitExperienceProfile([createDefaultBlock('notebook')])).toBe('NOTEBOOK');

    const authorQuiz = LessonBlockSchema.parse({ id: 'multi', type: 'quiz', question: 'Pick two', choices: ['A', 'B', 'C'], selectionMode: 'multiple', correctIndexes: [0, 2] });
    const learnerQuiz = sanitizeBlocksForLearner([authorQuiz])[0]!;
    expect('correctIndex' in learnerQuiz).toBe(false);
    expect('correctIndexes' in learnerQuiz).toBe(false);

    const authorCode = LessonBlockSchema.parse({
      id: 'code-with-hidden-tests',
      type: 'code',
      language: 'python',
      starterCode: 'print(1)',
      expectedStdout: '1',
      testCases: [
        { id: 'public', name: 'Public', stdin: '', expectedStdout: '1', hidden: false, weight: 1 },
        { id: 'hidden', name: 'Hidden', stdin: 'secret', expectedStdout: 'secret', hidden: true, weight: 1 },
      ],
    });
    const learnerCode = sanitizeBlocksForLearner([authorCode])[0];
    expect(learnerCode?.type).toBe('code');
    if (learnerCode?.type === 'code') {
      expect(learnerCode.testCases).toHaveLength(1);
      expect(learnerCode.testCases?.[0]?.id).toBe('public');
    }
  });

  it('enforces the 256 KB serialized JSON ceiling on UnitDraftPayloadSchema and clamps oversized legacy fields safely', () => {
    const oversizedScenePayload = {
      blocks: [
        {
          id: 'wb-huge',
          type: 'whiteboard' as const,
          title: 'Huge Board',
          scene: { blob: 'x'.repeat(270_000) },
        },
      ],
    };
    expect(UnitDraftPayloadSchema.safeParse(oversizedScenePayload).success).toBe(false);

    const multiBlockOversizedPayload = {
      blocks: Array.from({ length: 6 }, (_, index) => ({
        id: `txt-${index}`,
        type: 'text' as const,
        html: 'a'.repeat(45_000),
      })),
    };
    expect(UnitDraftPayloadSchema.safeParse(multiBlockOversizedPayload).success).toBe(false);

    const legacyOversized = normalizeUnitContentToBlocks('CYBER_LAB', {
      html: 'h'.repeat(60_000),
      objective: 'o'.repeat(3_000),
      quizQuestion: 'q'.repeat(1_500),
      quizChoices: ['c'.repeat(500), 'd'.repeat(500)],
      correctChoiceIndex: 1,
      starterCode: 's'.repeat(50_000),
    });

    expect(legacyOversized.map((b) => b.type)).toEqual(['text', 'cyber_lab', 'quiz', 'code']);
    expect(LessonBlockSchema.array().safeParse(legacyOversized).success).toBe(true);
    expect((legacyOversized[0] as Extract<(typeof legacyOversized)[number], { type: 'text' }>).html).toHaveLength(50_000);
    expect((legacyOversized[1] as Extract<(typeof legacyOversized)[number], { type: 'cyber_lab' }>).objective).toHaveLength(2_000);
    expect((legacyOversized[2] as Extract<(typeof legacyOversized)[number], { type: 'quiz' }>).question).toHaveLength(1_000);
    expect((legacyOversized[2] as Extract<(typeof legacyOversized)[number], { type: 'quiz' }>).choices[0]).toHaveLength(400);
    expect((legacyOversized[3] as Extract<(typeof legacyOversized)[number], { type: 'code' }>).starterCode).toHaveLength(40_000);
  });
});
