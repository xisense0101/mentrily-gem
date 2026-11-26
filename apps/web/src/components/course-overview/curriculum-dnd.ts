import type { LessonBlock } from '@mentrily/contracts';
import type { CourseModule, CourseUnit } from '@/lib/courses/repository';

export function arrayMove<T>(items: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= items.length || toIndex >= items.length) {
    return [...items];
  }
  const copy = [...items];
  const [moved] = copy.splice(fromIndex, 1);
  if (moved === undefined) return copy;
  copy.splice(toIndex, 0, moved);
  return copy;
}

export function cloneModules(modules: readonly CourseModule[]): CourseModule[] {
  return modules.map((mod) => ({ ...mod, units: [...mod.units] }));
}

export function findUnitLocation(
  modules: readonly CourseModule[],
  unitId: string,
): { moduleId: string; unitIndex: number; unit: CourseUnit } | null {
  for (const mod of modules) {
    const unitIndex = mod.units.findIndex((u) => u.id === unitId);
    if (unitIndex !== -1) {
      return { moduleId: mod.id, unitIndex, unit: mod.units[unitIndex]! };
    }
  }
  return null;
}

export function reorderModuleList(
  modules: readonly CourseModule[],
  fromIndex: number,
  toIndex: number,
): CourseModule[] {
  return arrayMove(modules, fromIndex, toIndex).map((mod, idx) => ({
    ...mod,
    position: idx,
  }));
}

export function reorderUnitsInModule(
  modules: readonly CourseModule[],
  moduleId: string,
  fromIndex: number,
  toIndex: number,
): CourseModule[] {
  return modules.map((mod) => {
    if (mod.id !== moduleId) return mod;
    const units = arrayMove(mod.units, fromIndex, toIndex).map((unit, idx) => ({
      ...unit,
      position: idx,
    }));
    return { ...mod, units };
  });
}

export function moveUnitAcrossModules(
  modules: readonly CourseModule[],
  unitId: string,
  targetModuleId: string,
  targetIndex?: number,
): CourseModule[] {
  const loc = findUnitLocation(modules, unitId);
  if (!loc) return cloneModules(modules);

  return modules.map((mod) => {
    if (mod.id === loc.moduleId && mod.id === targetModuleId) {
      const clamped = Math.max(0, Math.min(mod.units.length - 1, targetIndex ?? loc.unitIndex));
      return {
        ...mod,
        units: arrayMove(mod.units, loc.unitIndex, clamped).map((u, idx) => ({ ...u, position: idx })),
      };
    }
    if (mod.id === loc.moduleId) {
      return {
        ...mod,
        units: mod.units
          .filter((u) => u.id !== unitId)
          .map((u, idx) => ({ ...u, position: idx })),
      };
    }
    if (mod.id === targetModuleId) {
      const nextUnits = [...mod.units];
      const clamped = Math.max(
        0,
        Math.min(nextUnits.length, targetIndex ?? nextUnits.length),
      );
      nextUnits.splice(clamped, 0, { ...loc.unit, moduleId: targetModuleId });
      return {
        ...mod,
        units: nextUnits.map((u, idx) => ({ ...u, position: idx })),
      };
    }
    return mod;
  });
}

const BLOCK_SUMMARY_LABELS: Record<LessonBlock['type'], string> = {
  code: 'Code',
  web: 'Web',
  quiz: 'Quiz',
  cyber_lab: 'Cyber Lab',
  ai_lab: 'AI Lab',
  notebook: 'Notebook',
  whiteboard: 'Whiteboard',
  open_ended: 'Open-ended',
  video: 'Video',
  pdf: 'PDF',
  audio: 'Audio',
  image: 'Image',
  embed: 'Embed',
  banner: 'Banner',
  resource: 'Resource',
  text: 'Reading',
  upsell: 'Upsell',
  referral: 'Referral',
};

const BLOCK_PRIORITY: LessonBlock['type'][] = [
  'cyber_lab',
  'ai_lab',
  'notebook',
  'code',
  'web',
  'quiz',
  'open_ended',
  'whiteboard',
  'video',
  'pdf',
  'audio',
  'image',
  'embed',
  'resource',
  'banner',
  'text',
];

export function summarizeUnitBlocks(unit: Pick<CourseUnit, 'blocks' | 'draftBlocks'>): string {
  const blocks = unit.draftBlocks ?? unit.blocks;
  if (blocks.length === 0) {
    return '0 blocks · Add blocks';
  }
  const presentTypes = new Set(blocks.map((b) => b.type));
  const orderedLabels = BLOCK_PRIORITY.filter((t) => presentTypes.has(t)).map(
    (t) => BLOCK_SUMMARY_LABELS[t],
  );
  const countLabel = `${blocks.length} ${blocks.length === 1 ? 'block' : 'blocks'}`;
  if (orderedLabels.length === 0) return countLabel;
  if (orderedLabels.length <= 2) {
    return `${countLabel} · ${orderedLabels.join(' & ')}`;
  }
  return `${countLabel} · ${orderedLabels[0]} & ${orderedLabels[1]} +${orderedLabels.length - 2}`;
}
