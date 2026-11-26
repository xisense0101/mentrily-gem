import { describe, expect, it } from 'vitest';
import type { CourseModule, CourseUnit } from '@/lib/courses/repository';
import {
  moveUnitAcrossModules,
  reorderModuleList,
  reorderUnitsInModule,
  resolveUnitDragOutcome,
  summarizeUnitBlocks,
} from './curriculum-dnd';

function makeUnit(id: string, moduleId: string, position: number): CourseUnit {
  return {
    id,
    moduleId,
    title: `Unit ${id}`,
    kind: 'TEXT',
    executionProvider: 'none',
    status: 'draft',
    content: {},
    draftContent: null,
    blocks: [],
    estimatedMinutes: 10,
    position,
  };
}

function makeSampleModules(): CourseModule[] {
  return [
    {
      id: 'm1',
      title: 'Module 1',
      summary: 'First',
      position: 0,
      units: [makeUnit('u1', 'm1', 0), makeUnit('u2', 'm1', 1)],
    },
    {
      id: 'm2',
      title: 'Module 2',
      summary: 'Second',
      position: 1,
      units: [makeUnit('u3', 'm2', 0)],
    },
  ];
}

describe('curriculum DnD helpers', () => {
  it('reorders modules immutably and updates positions', () => {
    const original = makeSampleModules();
    const reordered = reorderModuleList(original, 0, 1);
    expect(reordered.map((m) => [m.id, m.position])).toEqual([
      ['m2', 0],
      ['m1', 1],
    ]);
    expect(original.map((m) => m.id)).toEqual(['m1', 'm2']);
  });

  it('reorders units within a single module', () => {
    const original = makeSampleModules();
    const updated = reorderUnitsInModule(original, 'm1', 0, 1);
    expect(updated[0]?.units.map((u) => [u.id, u.position])).toEqual([
      ['u2', 0],
      ['u1', 1],
    ]);
    expect(updated[1]?.units.map((u) => u.id)).toEqual(['u3']);
  });

  it('moves a unit across modules at the requested target position', () => {
    const original = makeSampleModules();
    const moved = moveUnitAcrossModules(original, 'u1', 'm2', 0);
    expect(moved[0]?.units.map((u) => [u.id, u.position])).toEqual([['u2', 0]]);
    expect(moved[1]?.units.map((u) => [u.id, u.moduleId, u.position])).toEqual([
      ['u1', 'm2', 0],
      ['u3', 'm2', 1],
    ]);
  });

  it('summarizes block counts and interactive types concisely', () => {
    expect(summarizeUnitBlocks({ blocks: [], draftBlocks: undefined })).toBe('0 blocks · Add blocks');
    expect(
      summarizeUnitBlocks({
        blocks: [],
        draftBlocks: [
          { id: '1', type: 'text', html: '<p>Hi</p>' },
          { id: '2', type: 'code', language: 'python', starterCode: 'print(1)', expectedStdout: '' },
          { id: '3', type: 'quiz', question: 'Q?', choices: ['A', 'B'], selectionMode: 'single' },
        ],
      }),
    ).toBe('3 blocks · Code & Quiz +1');
  });

  it('resolves same-module container drops and round-trip A->B->A unit drags accurately', () => {
    const snapshot = makeSampleModules();

    // Case 1: dropped over module-container after optimistic sort updated sourceIndex
    const containerReorder = resolveUnitDragOutcome({
      snapshot,
      latest: snapshot,
      unitId: 'u1',
      sourceIndex: 1,
      targetIsUnitSortable: false,
      targetModuleId: 'm1',
    });
    expect(containerReorder).toMatchObject({
      type: 'reorder',
      moduleId: 'm1',
      unitIds: ['u2', 'u1'],
    });

    // Case 2: dragged A -> B -> back to A (at index 1 in latest) over module-container
    const roundTripLatest = reorderUnitsInModule(snapshot, 'm1', 0, 1);
    const roundTripOutcome = resolveUnitDragOutcome({
      snapshot,
      latest: roundTripLatest,
      unitId: 'u1',
      sourceIndex: 0,
      targetIsUnitSortable: false,
      targetModuleId: 'm1',
    });
    expect(roundTripOutcome).toMatchObject({
      type: 'reorder',
      moduleId: 'm1',
      unitIds: ['u2', 'u1'],
    });

    // Case 3: round-trip returning to original index -> noop restores snapshot
    const noopOutcome = resolveUnitDragOutcome({
      snapshot,
      latest: snapshot,
      unitId: 'u1',
      sourceIndex: 0,
      targetIsUnitSortable: false,
      targetModuleId: 'm1',
    });
    expect(noopOutcome.type).toBe('noop');
    expect(noopOutcome.modules[0]?.units.map((u) => u.id)).toEqual(['u1', 'u2']);

    // Case 4: cross-module move A -> B
    const movedLatest = moveUnitAcrossModules(snapshot, 'u1', 'm2', 1);
    const moveOutcome = resolveUnitDragOutcome({
      snapshot,
      latest: movedLatest,
      unitId: 'u1',
      sourceIndex: 1,
      targetIsUnitSortable: false,
      targetModuleId: 'm2',
    });
    expect(moveOutcome).toMatchObject({
      type: 'move',
      unitId: 'u1',
      targetModuleId: 'm2',
      targetPosition: 1,
    });
  });
});
