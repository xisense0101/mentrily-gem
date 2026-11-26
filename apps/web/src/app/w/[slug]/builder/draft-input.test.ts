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

    expect(blocks.map((b) => b.type)).toEqual(['text', 'cyber_lab', 'code', 'quiz']);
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

    expect(blocks.map((b) => b.type)).toEqual(['text', 'notebook', 'quiz']);
    const quiz = blocks.find((b) => b.type === 'quiz');
    expect(quiz).toMatchObject({
      type: 'quiz',
      choices: ['Only one choice', 'Option A'],
      correctIndex: 1,
    });
    expect(UnitDraftPayloadSchema.safeParse({ blocks }).success).toBe(true);
  });
});
