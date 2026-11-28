import { describe, expect, it } from 'vitest';
import { LessonBlockSchema, UnitDraftPayloadSchema } from '@mentrily/contracts';
import { buildAiUnitBlocks, parseDraftForm } from './draft-input';

describe('builder draft form parser', () => {
  it('trims valid draft title and description cleanly', () => {
    const fd = new FormData();
    fd.set('title', '  Applied Red Teaming  ');
    fd.set('description', '  Hands-on Firecracker VM modules  ');
    fd.set('category', 'cybersecurity');
    expect(parseDraftForm(fd)).toEqual({
      title: 'Applied Red Teaming',
      description: 'Hands-on Firecracker VM modules',
      category: 'cybersecurity',
    });
  });

  it('rejects empty titles or unknown categories', () => {
    const empty = new FormData();
    empty.set('title', '   ');
    empty.set('description', 'ok');
    empty.set('category', 'cybersecurity');
    expect(parseDraftForm(empty)).toBeNull();

    const badCat = new FormData();
    badCat.set('title', 'Valid Title');
    badCat.set('description', '');
    badCat.set('category', 'invalid_cat');
    expect(parseDraftForm(badCat)).toBeNull();
  });
});

describe('AI blueprint block conversion', () => {
  it('converts module lessonHtml, starterCode, quiz, and unit kind into valid LessonBlock[]', () => {
    const blocks = buildAiUnitBlocks(
      {
        title: 'Module 1: Threat Modeling',
        summary: 'Inspect packet anomalies.',
        lessonHtml: '<h3>Threat Modeling</h3><p>Capture anomalous packets.</p>',
        quizQuestion: 'Which flag captures headers?',
        quizChoices: ['-X', '-V', '-Z'],
        correctChoiceIndex: 1,
        starterCode: 'print("triage")',
        language: 'python',
      },
      {
        title: 'tcpdump Live Capture Lab',
        kind: 'CYBER_LAB',
        objective: 'Isolate beacon traffic in E2B microVM.',
        estimatedMinutes: 25,
        recommendedRuntime: 'e2b',
      },
    );

    expect(blocks.map((b) => b.type)).toEqual(['text', 'cyber_lab']);
    for (const block of blocks) {
      expect(LessonBlockSchema.safeParse(block).success).toBe(true);
    }
    expect(UnitDraftPayloadSchema.safeParse({ blocks }).success).toBe(true);
  });

  it('clamps quiz choices and falls back cleanly for minimal units without lessonHtml', () => {
    const blocks = buildAiUnitBlocks(
      {
        title: 'Module 2: Notebook',
        summary: 'Explore traffic.',
        quizQuestion: 'Single choice edge case?',
        quizChoices: ['Only one choice'],
        correctChoiceIndex: 9,
        starterCode: 'import pandas as pd',
      },
      {
        title: 'Traffic Notebook',
        kind: 'NOTEBOOK',
        objective: 'Count response codes.',
        estimatedMinutes: 15,
        recommendedRuntime: 'jupyterlite',
      },
    );

    expect(blocks.map((b) => b.type)).toEqual(['text', 'notebook']);
    expect(UnitDraftPayloadSchema.safeParse({ blocks }).success).toBe(true);
  });

  it('builds a quiz block (never a code block) when unit.kind is QUIZ even if starterCode is present', () => {
    const blocks = buildAiUnitBlocks(
      {
        title: 'Module 3: Zero Trust',
        summary: 'Verify identity boundaries.',
        lessonHtml: '<p>Module notes</p>',
        quizQuestion: 'What does mTLS verify?',
        quizChoices: ['Both client and server certificates', 'Only DNS records'],
        correctChoiceIndex: 0,
        starterCode: 'print("should not turn QUIZ into code")',
        language: 'python',
      },
      {
        title: 'Checkpoint Quiz',
        kind: 'QUIZ',
        objective: 'Check mTLS understanding.',
        estimatedMinutes: 10,
        recommendedRuntime: 'none',
      },
    );

    expect(blocks.map((b) => b.type)).toEqual(['text', 'quiz']);
    expect(blocks.some((b) => b.type === 'code')).toBe(false);
    expect(UnitDraftPayloadSchema.safeParse({ blocks }).success).toBe(true);
  });

  it('prefers per-unit lessonHtml, starterCode, quizQuestion, and language over module-level clones', () => {
    const codeBlocks = buildAiUnitBlocks(
      {
        title: 'Module 4',
        summary: 'Module summary',
        lessonHtml: '<p>Module HTML</p>',
        starterCode: 'print("module")',
        language: 'python',
        quizQuestion: 'Module question?',
        quizChoices: ['M1', 'M2'],
      },
      {
        title: 'TypeScript API Handler',
        kind: 'CODE',
        objective: 'Write typed validator.',
        estimatedMinutes: 20,
        recommendedRuntime: 'onlinecompiler',
        lessonHtml: '<p>Unit-specific TypeScript lesson</p>',
        starterCode: 'export function validate() { return true; }',
        language: 'typescript',
      },
    );

    expect(codeBlocks[0]).toMatchObject({ type: 'text', html: '<p>Unit-specific TypeScript lesson</p>' });
    expect(codeBlocks[1]).toMatchObject({
      type: 'code',
      language: 'typescript',
      starterCode: 'export function validate() { return true; }',
    });

    const quizBlocks = buildAiUnitBlocks(
      {
        title: 'Module 4',
        summary: 'Module summary',
        quizQuestion: 'Module question?',
        quizChoices: ['M1', 'M2'],
        starterCode: 'print("module")',
      },
      {
        title: 'Unit Quiz',
        kind: 'QUIZ',
        objective: 'Check unit mastery.',
        estimatedMinutes: 5,
        recommendedRuntime: 'none',
        quizQuestion: 'Unit-specific question?',
        quizChoices: ['U1', 'U2'],
        correctChoiceIndex: 1,
      },
    );

    expect(quizBlocks[1]).toMatchObject({
      type: 'quiz',
      question: 'Unit-specific question?',
      choices: ['U1', 'U2'],
      correctIndex: 1,
    });
  });
});
