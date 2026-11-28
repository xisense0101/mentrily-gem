'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createDefaultBlock, type LessonBlockType } from '@mentrily/contracts';
import type {
  AddCourseUnitInput,
  CourseModule,
  CourseStructure,
  CourseSummary,
  CourseUnit,
} from '@/lib/courses/repository';
import { toast } from 'sonner';
import {
  addModuleAction,
  addUnitAction,
  deleteModuleAction,
  deleteUnitAction,
  duplicateUnitAction,
  publishCourseAction,
  renameModuleAction,
  reorderModulesAction,
  reorderUnitsAction,
  updateCourseOverviewAction,
  updateDistributionAction,
} from '@/app/w/[slug]/courses/[courseId]/actions';
import { RUNTIME_BY_KIND } from './CurriculumModuleCard';
import { cloneModules, reorderModuleList, reorderUnitsInModule } from './curriculum-dnd';

const BLOCK_BY_KIND: Record<AddCourseUnitInput['kind'], LessonBlockType> = {
  TEXT: 'text',
  VIDEO: 'video',
  WHITEBOARD: 'whiteboard',
  QUIZ: 'quiz',
  LIVE_SESSION: 'text',
  CODE: 'code',
  NOTEBOOK: 'notebook',
  CYBER_LAB: 'cyber_lab',
  AI_LAB: 'ai_lab',
};

export function useCurriculumMutations({
  workspaceSlug,
  course,
  localPreview,
  onLocalCourseChange,
}: {
  workspaceSlug: string;
  course: CourseStructure;
  localPreview: boolean;
  onLocalCourseChange?: (updater: (prev: CourseStructure) => CourseStructure) => void;
}) {
  const router = useRouter();
  const [modules, setModules] = useState<CourseModule[]>(() => cloneModules(course.modules));
  const [busy, setBusy] = useState(false);
  const modulesRef = useRef<CourseModule[]>(modules);

  useEffect(() => {
    const next = cloneModules(course.modules);
    modulesRef.current = next;
    setModules(next);
  }, [course.modules]);

  const setModulesSynced = (nextModules: CourseModule[]) => {
    modulesRef.current = nextModules;
    setModules(nextModules);
  };

  const commitModules = (nextModules: CourseModule[]) => {
    setModulesSynced(nextModules);
    if (localPreview && onLocalCourseChange) {
      onLocalCourseChange((prev) => ({ ...prev, modules: nextModules }));
    }
  };

  const saveOverview = async (title: string, description: string): Promise<void> => {
    if (!title.trim()) {
      toast.error('Course title cannot be empty.');
      return;
    }
    if (localPreview && onLocalCourseChange) {
      onLocalCourseChange((prev) => ({
        ...prev,
        title: title.trim(),
        description: description.trim(),
      }));
      toast.success('Preview course overview saved locally.');
      return;
    }

    setBusy(true);
    const res = await updateCourseOverviewAction({
      workspaceSlug,
      courseId: course.id,
      title: title.trim(),
      description: description.trim(),
    });
    setBusy(false);
    if (res.error) return void toast.error(res.error);
    toast.success(res.success ?? 'Course overview updated.');
    router.refresh();
  };

  const addModule = async (title: string, summary: string): Promise<boolean> => {
    const cleanTitle = title.trim();
    if (!cleanTitle) return false;

    if (localPreview && onLocalCourseChange) {
      const nextMod: CourseModule = {
        id: `preview-mod-${Date.now()}`,
        title: cleanTitle,
        summary: summary.trim(),
        position: modulesRef.current.length,
        units: [],
      };
      commitModules([...modulesRef.current, nextMod]);
      toast.success('Module added to preview.');
      return true;
    }

    setBusy(true);
    const res = await addModuleAction({
      workspaceSlug,
      courseId: course.id,
      title: cleanTitle,
      summary: summary.trim(),
    });
    setBusy(false);
    if (res.error) {
      toast.error(res.error);
      return false;
    }
    toast.success(res.success ?? 'Module added.');
    router.refresh();
    return true;
  };

  const renameModule = async (
    moduleId: string,
    title: string,
    summary: string,
  ): Promise<boolean> => {
    const snapshot = cloneModules(modulesRef.current);
    commitModules(
      snapshot.map((mod) => (mod.id === moduleId ? { ...mod, title, summary } : mod)),
    );
    if (localPreview) {
      toast.success('Module updated locally.');
      return true;
    }

    setBusy(true);
    const res = await renameModuleAction({
      workspaceSlug,
      courseId: course.id,
      moduleId,
      title,
      summary,
    });
    setBusy(false);
    if (res.error) {
      commitModules(snapshot);
      toast.error(res.error);
      return false;
    }
    toast.success(res.success ?? 'Module updated.');
    router.refresh();
    return true;
  };

  const deleteModule = async (moduleId: string): Promise<void> => {
    const snapshot = cloneModules(modulesRef.current);
    commitModules(snapshot.filter((mod) => mod.id !== moduleId));
    if (localPreview) return void toast.success('Module removed from preview.');

    setBusy(true);
    const res = await deleteModuleAction({ workspaceSlug, courseId: course.id, moduleId });
    setBusy(false);
    if (res.error) {
      commitModules(snapshot);
      return void toast.error(res.error);
    }
    toast.success(res.success ?? 'Module deleted.');
    router.refresh();
  };

  const moveModule = async (fromIndex: number, toIndex: number): Promise<void> => {
    if (toIndex < 0 || toIndex >= modulesRef.current.length || fromIndex === toIndex) return;
    const snapshot = cloneModules(modulesRef.current);
    const reordered = reorderModuleList(snapshot, fromIndex, toIndex);
    commitModules(reordered);
    if (localPreview) return;

    setBusy(true);
    const res = await reorderModulesAction({
      workspaceSlug,
      courseId: course.id,
      moduleIds: reordered.map((m) => m.id),
    });
    setBusy(false);
    if (res.error) {
      commitModules(snapshot);
      return void toast.error(res.error);
    }
    router.refresh();
  };

  const addUnit = async (input: {
    moduleId: string;
    title: string;
    kind: AddCourseUnitInput['kind'];
    estimatedMinutes: number;
    lessonText: string;
  }): Promise<boolean> => {
    if (localPreview) {
      const blocks = [createDefaultBlock(BLOCK_BY_KIND[input.kind])];
      const targetMod = modulesRef.current.find((m) => m.id === input.moduleId);
      const nextUnit: CourseUnit = {
        id: `preview-unit-${Date.now()}`,
        moduleId: input.moduleId,
        title: input.title,
        kind: input.kind,
        executionProvider: RUNTIME_BY_KIND[input.kind],
        status: 'draft',
        content: { blocks },
        draftContent: { blocks },
        blocks,
        draftBlocks: blocks,
        estimatedMinutes: input.estimatedMinutes,
        position: targetMod?.units.length ?? 0,
      };
      commitModules(
        modulesRef.current.map((mod) =>
          mod.id === input.moduleId ? { ...mod, units: [...mod.units, nextUnit] } : mod,
        ),
      );
      toast.success('Lesson added to preview.');
      return true;
    }

    setBusy(true);
    const res = await addUnitAction({
      workspaceSlug,
      courseId: course.id,
      moduleId: input.moduleId,
      title: input.title,
      kind: input.kind,
      executionProvider: RUNTIME_BY_KIND[input.kind],
      estimatedMinutes: input.estimatedMinutes,
      lessonText: input.lessonText,
    });
    setBusy(false);
    if (res.error) {
      toast.error(res.error);
      return false;
    }
    toast.success(res.success ?? 'Lesson unit added.');
    router.refresh();
    return true;
  };

  const moveUnitWithinModule = async (
    moduleId: string,
    fromIndex: number,
    toIndex: number,
  ): Promise<void> => {
    const targetMod = modulesRef.current.find((m) => m.id === moduleId);
    if (!targetMod || toIndex < 0 || toIndex >= targetMod.units.length || fromIndex === toIndex) {
      return;
    }
    const snapshot = cloneModules(modulesRef.current);
    const updated = reorderUnitsInModule(snapshot, moduleId, fromIndex, toIndex);
    commitModules(updated);
    if (localPreview) return;

    const unitIds = updated.find((m) => m.id === moduleId)?.units.map((u) => u.id) ?? [];
    setBusy(true);
    const res = await reorderUnitsAction({ workspaceSlug, courseId: course.id, moduleId, unitIds });
    setBusy(false);
    if (res.error) {
      commitModules(snapshot);
      return void toast.error(res.error);
    }
    router.refresh();
  };

  const deleteUnit = async (moduleId: string, unitId: string): Promise<void> => {
    const snapshot = cloneModules(modulesRef.current);
    commitModules(
      snapshot.map((mod) =>
        mod.id === moduleId
          ? { ...mod, units: mod.units.filter((unit) => unit.id !== unitId) }
          : mod,
      ),
    );
    if (localPreview) return void toast.success('Lesson removed from preview.');

    setBusy(true);
    const res = await deleteUnitAction({ workspaceSlug, courseId: course.id, unitId });
    setBusy(false);
    if (res.error) {
      commitModules(snapshot);
      return void toast.error(res.error);
    }
    toast.success(res.success ?? 'Lesson deleted.');
    router.refresh();
  };

  const duplicateUnit = async (moduleId: string, unitId: string): Promise<void> => {
    const sourceModule = modulesRef.current.find((mod) => mod.id === moduleId);
    const source = sourceModule?.units.find((unit) => unit.id === unitId);
    if (!source) return;
    if (localPreview) {
      const cloneBlocks = (source.draftBlocks ?? source.blocks).map((block) => ({
        ...structuredClone(block),
        id: globalThis.crypto?.randomUUID?.() ?? `preview-block-copy-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      }));
      const copy: CourseUnit = {
        ...structuredClone(source),
        id: globalThis.crypto?.randomUUID?.() ?? `preview-unit-copy-${Date.now()}`,
        title: `${source.title} (copy)`.slice(0, 160),
        status: 'draft',
        position: sourceModule?.units.length ?? 0,
        blocks: cloneBlocks,
        draftBlocks: cloneBlocks,
        content: { blocks: cloneBlocks },
        draftContent: { blocks: cloneBlocks },
      };
      commitModules(modulesRef.current.map((mod) => mod.id === moduleId ? { ...mod, units: [...mod.units, copy] } : mod));
      toast.success('Lesson duplicated in preview.');
      return;
    }
    setBusy(true);
    const res = await duplicateUnitAction({ workspaceSlug, courseId: course.id, unitId });
    setBusy(false);
    if (res.error) return void toast.error(res.error);
    toast.success(res.success ?? 'Lesson duplicated.');
    router.refresh();
  };

  const saveDistribution = async (
    visibility: CourseSummary['visibility'],
    priceDollars: string,
  ): Promise<void> => {
    const parsed = Number.parseFloat(priceDollars);
    const priceCents = Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) : 0;

    if (localPreview && onLocalCourseChange) {
      onLocalCourseChange((prev) => ({ ...prev, visibility, priceCents }));
      toast.success('Distribution settings saved locally.');
      return;
    }

    setBusy(true);
    const res = await updateDistributionAction({
      workspaceSlug,
      courseId: course.id,
      visibility,
      priceCents,
    });
    setBusy(false);
    if (res.error) return void toast.error(res.error);
    toast.success(res.success ?? 'Distribution updated.');
    router.refresh();
  };

  const publishCourse = async (totalUnits: number): Promise<void> => {
    if (localPreview && onLocalCourseChange) {
      if (totalUnits === 0) {
        toast.error('Add at least one lesson unit before publishing.');
        return;
      }
      onLocalCourseChange((prev) => ({
        ...prev,
        status: 'published',
        currentRevision: prev.currentRevision + 1,
        modules: prev.modules.map((mod) => ({
          ...mod,
          units: mod.units.map((unit) => ({ ...unit, status: 'published' })),
        })),
      }));
      toast.success('Preview course published locally.');
      return;
    }

    setBusy(true);
    const res = await publishCourseAction({ workspaceSlug, courseId: course.id });
    setBusy(false);
    if (res.error) return void toast.error(res.error);
    toast.success(res.success ?? 'Course published.');
    router.refresh();
  };

  return {
    modules,
    modulesRef,
    busy,
    setModulesSynced,
    commitModules,
    saveOverview,
    addModule,
    renameModule,
    deleteModule,
    moveModule,
    addUnit,
    moveUnitWithinModule,
    deleteUnit,
    duplicateUnit,
    saveDistribution,
    publishCourse,
  };
}
