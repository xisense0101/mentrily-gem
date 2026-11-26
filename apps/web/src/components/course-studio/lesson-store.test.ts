import { describe, expect, it, beforeEach } from 'vitest';
import type { LessonBlock } from '@mentrily/contracts';
import { useLessonStudioStore } from './lesson-store';

const INITIAL_BLOCKS: LessonBlock[] = [
  { id: 'block-1', type: 'text', html: '<p>Intro</p>' },
  { id: 'block-2', type: 'quiz', question: 'Ready?', choices: ['Yes', 'No'], selectionMode: 'single', correctIndex: 0 },
];

describe('useLessonStudioStore', () => {
  beforeEach(() => {
    useLessonStudioStore.getState().initLesson({
      unitId: 'unit-1',
      title: 'Lesson One',
      minutes: 15,
      blocks: INITIAL_BLOCKS,
      status: 'draft',
    });
  });

  it('initializes lesson state cleanly with clamped minutes and saved status', () => {
    const state = useLessonStudioStore.getState();
    expect(state.unitId).toBe('unit-1');
    expect(state.title).toBe('Lesson One');
    expect(state.minutes).toBe(15);
    expect(state.blocks).toHaveLength(2);
    expect(state.status).toBe('draft');
    expect(state.saveStatus).toBe('saved');
    expect(state.saveGeneration).toBe(0);
    expect(state.lastSavedAt).toBeNull();
    expect(state.history).toHaveLength(0);
  });

  it('clamps minutes between 1 and 600 and guards NaN', () => {
    const store = useLessonStudioStore.getState();
    store.setMinutes(0);
    expect(useLessonStudioStore.getState().minutes).toBe(1);

    store.setMinutes(900);
    expect(useLessonStudioStore.getState().minutes).toBe(600);

    store.setMinutes(42);
    expect(useLessonStudioStore.getState().minutes).toBe(42);

    store.setMinutes(Number.NaN);
    expect(useLessonStudioStore.getState().minutes).toBe(42);
  });

  it('insertBlockAt inserts a valid defaulted block at exact slot index and records undo snapshot', () => {
    const beforeBlocks = useLessonStudioStore.getState().blocks;
    useLessonStudioStore.getState().insertBlockAt('banner', 1);

    const after = useLessonStudioStore.getState();
    expect(after.blocks).toHaveLength(3);
    expect(after.blocks[1]?.type).toBe('banner');
    expect(after.blocks[0]?.id).toBe('block-1');
    expect(after.blocks[2]?.id).toBe('block-2');
    expect(beforeBlocks).toHaveLength(2);
    expect(after.history).toHaveLength(1);
    expect(after.saveStatus).toBe('dirty');
    expect(after.saveGeneration).toBe(1);
  });

  it('reorderBlocks updates block sequence immutably and undo restores prior state', () => {
    const originalRef = useLessonStudioStore.getState().blocks;
    useLessonStudioStore.getState().reorderBlocks(0, 1);

    const reordered = useLessonStudioStore.getState();
    expect(reordered.blocks.map((b) => b.id)).toEqual(['block-2', 'block-1']);
    expect(originalRef.map((b) => b.id)).toEqual(['block-1', 'block-2']);
    expect(reordered.history).toHaveLength(1);

    useLessonStudioStore.getState().undo();
    const restored = useLessonStudioStore.getState();
    expect(restored.blocks.map((b) => b.id)).toEqual(['block-1', 'block-2']);
    expect(restored.history).toHaveLength(0);
  });

  it('updateBlock, duplicateBlock, and removeBlock mutate immutably and support undo', () => {
    useLessonStudioStore.getState().updateBlock({ id: 'block-1', type: 'text', html: '<p>Updated</p>' });
    expect((useLessonStudioStore.getState().blocks[0] as Extract<LessonBlock, { type: 'text' }>).html).toBe('<p>Updated</p>');

    useLessonStudioStore.getState().duplicateBlock(0);
    const afterDup = useLessonStudioStore.getState();
    expect(afterDup.blocks).toHaveLength(3);
    expect(afterDup.blocks[1]?.type).toBe('text');
    expect(afterDup.blocks[1]?.id).not.toBe('block-1');
    expect((afterDup.blocks[1] as Extract<LessonBlock, { type: 'text' }>).html).toBe('<p>Updated</p>');

    useLessonStudioStore.getState().removeBlock(1);
    expect(useLessonStudioStore.getState().blocks).toHaveLength(2);

    useLessonStudioStore.getState().undo();
    expect(useLessonStudioStore.getState().blocks).toHaveLength(3);
  });

  it('caps undo snapshot stack at 30 entries and restores title, minutes, and blocks', () => {
    for (let i = 0; i < 35; i += 1) {
      useLessonStudioStore.getState().setTitle(`Title ${i}`);
    }
    expect(useLessonStudioStore.getState().history).toHaveLength(30);
    expect(useLessonStudioStore.getState().title).toBe('Title 34');

    useLessonStudioStore.getState().undo();
    expect(useLessonStudioStore.getState().title).toBe('Title 33');
  });

  it('implements VS Code-style saveGeneration concurrency guard for markSaved and markSaveError', () => {
    useLessonStudioStore.getState().setTitle('Edited Title');
    expect(useLessonStudioStore.getState().saveStatus).toBe('dirty');

    const gen1 = useLessonStudioStore.getState().beginSave();
    expect(useLessonStudioStore.getState().saveStatus).toBe('saving');

    // Newer mutation happens mid-flight!
    useLessonStudioStore.getState().setTitle('Edited Title Again');
    expect(useLessonStudioStore.getState().saveStatus).toBe('dirty');

    // Stale save completes -> must NOT overwrite dirty state
    useLessonStudioStore.getState().markSaved(gen1);
    expect(useLessonStudioStore.getState().saveStatus).toBe('dirty');
    expect(useLessonStudioStore.getState().lastSavedAt).toBeNull();

    // Stale save error -> must NOT overwrite dirty state
    useLessonStudioStore.getState().markSaveError(gen1);
    expect(useLessonStudioStore.getState().saveStatus).toBe('dirty');

    // Fresh save succeeds
    const gen2 = useLessonStudioStore.getState().beginSave();
    useLessonStudioStore.getState().markSaved(gen2);
    expect(useLessonStudioStore.getState().saveStatus).toBe('saved');
    expect(useLessonStudioStore.getState().lastSavedAt).not.toBeNull();

    // Fresh save fails
    useLessonStudioStore.getState().insertBlockAt('code', 0);
    const gen3 = useLessonStudioStore.getState().beginSave();
    useLessonStudioStore.getState().markSaveError(gen3);
    expect(useLessonStudioStore.getState().saveStatus).toBe('error');
  });
});
