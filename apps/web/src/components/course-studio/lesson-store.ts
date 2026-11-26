import { create } from 'zustand';
import { createDefaultBlock, type LessonBlock, type LessonBlockType } from '@mentrily/contracts';

export type LessonSaveStatus = 'saved' | 'saving' | 'dirty' | 'error';

export interface LessonSnapshot {
  blocks: LessonBlock[];
  title: string;
  minutes: number;
}

export interface InitLessonInput {
  unitId: string;
  title: string;
  minutes: number;
  blocks: LessonBlock[];
  status?: 'draft' | 'published';
}

export interface LessonStudioState {
  unitId: string;
  title: string;
  minutes: number;
  blocks: LessonBlock[];
  status: 'draft' | 'published';
  history: LessonSnapshot[];
  saveStatus: LessonSaveStatus;
  saveGeneration: number;
  lastSavedAt: string | null;
  initLesson: (input: InitLessonInput) => void;
  setTitle: (title: string) => void;
  setMinutes: (minutes: number) => void;
  insertBlockAt: (blockType: LessonBlockType, index: number) => void;
  reorderBlocks: (fromIndex: number, toIndex: number) => void;
  updateBlock: (block: LessonBlock) => void;
  duplicateBlock: (index: number) => void;
  removeBlock: (index: number) => void;
  undo: () => void;
  setStatus: (status: 'draft' | 'published') => void;
  beginSave: () => number;
  markSaved: (generation: number) => void;
  markSaveError: (generation: number) => void;
}

const MAX_HISTORY_SIZE = 30;
const MIN_MINUTES = 1;
const MAX_MINUTES = 600;

function clampMinutes(value: number, fallback = 10): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(MIN_MINUTES, Math.min(MAX_MINUTES, Math.round(value)));
}

function cloneBlock(block: LessonBlock): LessonBlock {
  if (typeof globalThis.structuredClone === 'function') {
    return globalThis.structuredClone(block);
  }
  return JSON.parse(JSON.stringify(block)) as LessonBlock;
}

function cloneBlocks(blocks: readonly LessonBlock[]): LessonBlock[] {
  return blocks.map(cloneBlock);
}

function pushSnapshot(history: readonly LessonSnapshot[], state: LessonSnapshot): LessonSnapshot[] {
  const snapshot: LessonSnapshot = {
    blocks: cloneBlocks(state.blocks),
    title: state.title,
    minutes: state.minutes,
  };
  return [...history.slice(-(MAX_HISTORY_SIZE - 1)), snapshot];
}

export const useLessonStudioStore = create<LessonStudioState>((set, get) => ({
  unitId: '',
  title: '',
  minutes: 10,
  blocks: [],
  status: 'draft',
  history: [],
  saveStatus: 'saved',
  saveGeneration: 0,
  lastSavedAt: null,

  initLesson: ({ unitId, title, minutes, blocks, status = 'draft' }) => {
    set({
      unitId,
      title,
      minutes: clampMinutes(minutes, 10),
      blocks: cloneBlocks(blocks),
      status,
      history: [],
      saveStatus: 'saved',
      saveGeneration: 0,
      lastSavedAt: null,
    });
  },

  setTitle: (title) => {
    set((state) => {
      if (state.title === title) return state;
      return {
        title,
        history: pushSnapshot(state.history, state),
        saveGeneration: state.saveGeneration + 1,
        saveStatus: 'dirty',
      };
    });
  },

  setMinutes: (minutes) => {
    if (!Number.isFinite(minutes)) return;
    set((state) => {
      const nextMinutes = clampMinutes(minutes, state.minutes);
      if (state.minutes === nextMinutes) return state;
      return {
        minutes: nextMinutes,
        history: pushSnapshot(state.history, state),
        saveGeneration: state.saveGeneration + 1,
        saveStatus: 'dirty',
      };
    });
  },

  insertBlockAt: (blockType, index) => {
    const newBlock = createDefaultBlock(blockType);
    set((state) => {
      const clampedIndex = Math.max(0, Math.min(state.blocks.length, Math.trunc(index)));
      const nextBlocks = [...state.blocks];
      nextBlocks.splice(clampedIndex, 0, newBlock);
      return {
        blocks: nextBlocks,
        history: pushSnapshot(state.history, state),
        saveGeneration: state.saveGeneration + 1,
        saveStatus: 'dirty',
      };
    });
  },

  reorderBlocks: (fromIndex, toIndex) => {
    set((state) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= state.blocks.length ||
        toIndex >= state.blocks.length
      ) {
        return state;
      }
      const nextBlocks = [...state.blocks];
      const [moved] = nextBlocks.splice(fromIndex, 1);
      if (!moved) return state;
      nextBlocks.splice(toIndex, 0, moved);
      return {
        blocks: nextBlocks,
        history: pushSnapshot(state.history, state),
        saveGeneration: state.saveGeneration + 1,
        saveStatus: 'dirty',
      };
    });
  },

  updateBlock: (block) => {
    set((state) => {
      const index = state.blocks.findIndex((item) => item.id === block.id);
      if (index === -1) return state;
      const nextBlocks = state.blocks.map((item, idx) => (idx === index ? cloneBlock(block) : item));
      return {
        blocks: nextBlocks,
        history: pushSnapshot(state.history, state),
        saveGeneration: state.saveGeneration + 1,
        saveStatus: 'dirty',
      };
    });
  },

  duplicateBlock: (index) => {
    set((state) => {
      const source = state.blocks[index];
      if (!source) return state;
      const freshId = createDefaultBlock(source.type).id;
      const duplicated = { ...cloneBlock(source), id: freshId } as LessonBlock;
      const nextBlocks = [...state.blocks];
      nextBlocks.splice(index + 1, 0, duplicated);
      return {
        blocks: nextBlocks,
        history: pushSnapshot(state.history, state),
        saveGeneration: state.saveGeneration + 1,
        saveStatus: 'dirty',
      };
    });
  },

  removeBlock: (index) => {
    set((state) => {
      if (index < 0 || index >= state.blocks.length) return state;
      const nextBlocks = state.blocks.filter((_, idx) => idx !== index);
      return {
        blocks: nextBlocks,
        history: pushSnapshot(state.history, state),
        saveGeneration: state.saveGeneration + 1,
        saveStatus: 'dirty',
      };
    });
  },

  undo: () => {
    set((state) => {
      const previous = state.history.at(-1);
      if (!previous) return state;
      return {
        blocks: cloneBlocks(previous.blocks),
        title: previous.title,
        minutes: previous.minutes,
        history: state.history.slice(0, -1),
        saveGeneration: state.saveGeneration + 1,
        saveStatus: 'dirty',
      };
    });
  },

  setStatus: (status) => {
    set({ status });
  },

  beginSave: () => {
    const gen = get().saveGeneration;
    set({ saveStatus: 'saving' });
    return gen;
  },

  markSaved: (generation) => {
    set((state) => {
      if (generation !== state.saveGeneration) {
        return state;
      }
      return {
        saveStatus: 'saved',
        lastSavedAt: new Date().toISOString(),
      };
    });
  },

  markSaveError: (generation) => {
    set((state) => {
      if (generation !== state.saveGeneration) {
        return state;
      }
      return {
        saveStatus: 'error',
      };
    });
  },
}));
