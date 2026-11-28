import { create } from 'zustand';
import {
  createDefaultBlock,
  isResponseBlockType,
  type LessonBlock,
  type LessonBlockType,
} from '@mentrily/contracts';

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

interface EditCoalesceMeta {
  key: string;
  timestamp: number;
}

export interface LessonStudioState {
  unitId: string;
  title: string;
  minutes: number;
  blocks: LessonBlock[];
  status: 'draft' | 'published';
  history: LessonSnapshot[];
  lastEditMeta: EditCoalesceMeta | null;
  saveStatus: LessonSaveStatus;
  saveGeneration: number;
  lastSavedAt: string | null;
  initLesson: (input: InitLessonInput) => void;
  setTitle: (title: string) => void;
  setMinutes: (minutes: number) => void;
  insertBlockAt: (blockType: LessonBlockType, index: number) => void;
  replaceResponseBlock: (blockType: LessonBlockType) => void;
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
const HISTORY_COALESCE_WINDOW_MS = 600;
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

function shouldCoalesce(lastEditMeta: EditCoalesceMeta | null, key: string, now: number): boolean {
  if (!lastEditMeta) return false;
  return lastEditMeta.key === key && now - lastEditMeta.timestamp <= HISTORY_COALESCE_WINDOW_MS;
}

export const useLessonStudioStore = create<LessonStudioState>((set, get) => ({
  unitId: '',
  title: '',
  minutes: 10,
  blocks: [],
  status: 'draft',
  history: [],
  lastEditMeta: null,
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
      lastEditMeta: null,
      saveStatus: 'saved',
      saveGeneration: 0,
      lastSavedAt: null,
    });
  },

  setTitle: (title) => {
    const now = Date.now();
    set((state) => {
      if (state.title === title) return state;
      const coalesce = shouldCoalesce(state.lastEditMeta, 'title', now);
      return {
        title,
        history: coalesce ? state.history : pushSnapshot(state.history, state),
        lastEditMeta: { key: 'title', timestamp: now },
        saveGeneration: state.saveGeneration + 1,
        saveStatus: 'dirty',
      };
    });
  },

  setMinutes: (minutes) => {
    if (!Number.isFinite(minutes)) return;
    const now = Date.now();
    set((state) => {
      const nextMinutes = clampMinutes(minutes, state.minutes);
      if (state.minutes === nextMinutes) return state;
      const coalesce = shouldCoalesce(state.lastEditMeta, 'minutes', now);
      return {
        minutes: nextMinutes,
        history: coalesce ? state.history : pushSnapshot(state.history, state),
        lastEditMeta: { key: 'minutes', timestamp: now },
        saveGeneration: state.saveGeneration + 1,
        saveStatus: 'dirty',
      };
    });
  },

  insertBlockAt: (blockType, index) => {
    const newBlock = createDefaultBlock(blockType);
    set((state) => {
      if (
        isResponseBlockType(blockType) &&
        state.blocks.some((block) => isResponseBlockType(block.type))
      ) {
        return state;
      }
      const clampedIndex = Math.max(0, Math.min(state.blocks.length, Math.trunc(index)));
      const nextBlocks = [...state.blocks];
      nextBlocks.splice(clampedIndex, 0, newBlock);
      return {
        blocks: nextBlocks,
        history: pushSnapshot(state.history, state),
        lastEditMeta: null,
        saveGeneration: state.saveGeneration + 1,
        saveStatus: 'dirty',
      };
    });
  },

  replaceResponseBlock: (blockType) => {
    if (!isResponseBlockType(blockType)) return;
    const replacement = createDefaultBlock(blockType);
    set((state) => {
      const existingIndex = state.blocks.findIndex((block) => isResponseBlockType(block.type));
      const nextBlocks = state.blocks.filter((block) => !isResponseBlockType(block.type));
      nextBlocks.splice(
        existingIndex < 0 ? nextBlocks.length : Math.min(existingIndex, nextBlocks.length),
        0,
        replacement,
      );
      return {
        blocks: nextBlocks,
        history: pushSnapshot(state.history, state),
        lastEditMeta: null,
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
        lastEditMeta: null,
        saveGeneration: state.saveGeneration + 1,
        saveStatus: 'dirty',
      };
    });
  },

  updateBlock: (block) => {
    const now = Date.now();
    const editKey = `block:${block.id}`;
    set((state) => {
      const index = state.blocks.findIndex((item) => item.id === block.id);
      if (index === -1) return state;
      const nextBlocks = state.blocks.map((item, idx) => (idx === index ? cloneBlock(block) : item));
      const coalesce = shouldCoalesce(state.lastEditMeta, editKey, now);
      return {
        blocks: nextBlocks,
        history: coalesce ? state.history : pushSnapshot(state.history, state),
        lastEditMeta: { key: editKey, timestamp: now },
        saveGeneration: state.saveGeneration + 1,
        saveStatus: 'dirty',
      };
    });
  },

  duplicateBlock: (index) => {
    set((state) => {
      const source = state.blocks[index];
      if (!source) return state;
      if (isResponseBlockType(source.type)) return state;
      const freshId = createDefaultBlock(source.type).id;
      const duplicated = { ...cloneBlock(source), id: freshId } as LessonBlock;
      const nextBlocks = [...state.blocks];
      nextBlocks.splice(index + 1, 0, duplicated);
      return {
        blocks: nextBlocks,
        history: pushSnapshot(state.history, state),
        lastEditMeta: null,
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
        lastEditMeta: null,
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
        lastEditMeta: null,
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

export interface LessonSaveSnapshot {
  unitId: string;
  title: string;
  minutes: number;
  blocks: LessonBlock[];
}

/**
 * Serializes draft saves and awaits any in-flight save before re-checking dirty state,
 * guaranteeing Preview / Done / Publish never proceed ahead of uncommitted edits.
 */
export function createLessonSaveFlusher(
  executeSave: (snapshot: LessonSaveSnapshot) => Promise<boolean>,
) {
  let activeFlush: Promise<boolean> | null = null;

  return async function flushSave(force = false): Promise<boolean> {
    if (activeFlush) {
      const previousOk = await activeFlush;
      const afterWait = useLessonStudioStore.getState();
      if (!force && afterWait.saveStatus === 'saved') {
        return previousOk;
      }
    }

    const run = async (): Promise<boolean> => {
      let shouldForce = force;
      while (true) {
        const current = useLessonStudioStore.getState();
        if (!shouldForce && current.saveStatus !== 'dirty' && current.saveStatus !== 'error') {
          return current.saveStatus === 'saved';
        }
        shouldForce = false;

        const gen = current.beginSave();
        const ok = await executeSave({
          unitId: current.unitId,
          title: current.title,
          minutes: current.minutes,
          blocks: cloneBlocks(current.blocks),
        });

        if (!ok) {
          useLessonStudioStore.getState().markSaveError(gen);
          return false;
        }

        useLessonStudioStore.getState().markSaved(gen);
        const after = useLessonStudioStore.getState();
        if (after.saveStatus !== 'dirty') {
          return after.saveStatus === 'saved';
        }
      }
    };

    const promise = run();
    activeFlush = promise;
    try {
      return await promise;
    } finally {
      if (activeFlush === promise) {
        activeFlush = null;
      }
    }
  };
}
