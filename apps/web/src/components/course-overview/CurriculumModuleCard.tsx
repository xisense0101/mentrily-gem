'use client';

import { useState } from 'react';
import { useDroppable } from '@dnd-kit/react';
import { useSortable } from '@dnd-kit/react/sortable';
import type { AddCourseUnitInput, CourseModule } from '@/lib/courses/repository';
import { ArrowDownIcon } from '@phosphor-icons/react/dist/ssr/ArrowDown';
import { ArrowUpIcon } from '@phosphor-icons/react/dist/ssr/ArrowUp';
import { CheckIcon } from '@phosphor-icons/react/dist/ssr/Check';
import { DotsSixVerticalIcon } from '@phosphor-icons/react/dist/ssr/DotsSixVertical';
import { PencilSimpleIcon } from '@phosphor-icons/react/dist/ssr/PencilSimple';
import { PlusIcon } from '@phosphor-icons/react/dist/ssr/Plus';
import { TrashIcon } from '@phosphor-icons/react/dist/ssr/Trash';
import { XIcon } from '@phosphor-icons/react/dist/ssr/X';
import { SortableLessonRow } from './SortableLessonRow';

export const RUNTIME_BY_KIND: Record<
  AddCourseUnitInput['kind'],
  NonNullable<AddCourseUnitInput['executionProvider']>
> = {
  TEXT: 'none',
  VIDEO: 'none',
  WHITEBOARD: 'none',
  QUIZ: 'none',
  LIVE_SESSION: 'none',
  CODE: 'onlinecompiler',
  NOTEBOOK: 'jupyterlite',
  CYBER_LAB: 'e2b',
  AI_LAB: 'modal',
};

export interface CurriculumModuleCardProps {
  workspaceSlug: string;
  courseId: string;
  module: CourseModule;
  moduleIndex: number;
  totalModules: number;
  busy: boolean;
  onRenameModule: (moduleId: string, title: string, summary: string) => Promise<boolean>;
  onDeleteModule: (moduleId: string) => void;
  onMoveModule: (fromIndex: number, toIndex: number) => void;
  onMoveUnitWithinModule: (moduleId: string, fromIndex: number, toIndex: number) => void;
  onDeleteUnit: (moduleId: string, unitId: string) => void;
  onDuplicateUnit: (moduleId: string, unitId: string) => void;
  onAddUnit: (input: {
    moduleId: string;
    title: string;
    kind: AddCourseUnitInput['kind'];
    estimatedMinutes: number;
    lessonText: string;
  }) => Promise<boolean>;
}

export function CurriculumModuleCard({
  workspaceSlug,
  courseId,
  module: mod,
  moduleIndex,
  totalModules,
  busy,
  onRenameModule,
  onDeleteModule,
  onMoveModule,
  onMoveUnitWithinModule,
  onDeleteUnit,
  onDuplicateUnit,
  onAddUnit,
}: CurriculumModuleCardProps) {
  const { ref, handleRef, isDragging } = useSortable({
    id: `module:${mod.id}`,
    index: moduleIndex,
    type: 'module',
    accept: 'module',
    group: 'modules',
    data: {
      entity: 'module',
      moduleId: mod.id,
      title: mod.title,
    },
  });

  const { ref: dropContainerRef, isDropTarget } = useDroppable({
    id: `module-drop:${mod.id}`,
    type: 'module-container',
    accept: 'unit',
    data: {
      entity: 'module-container',
      moduleId: mod.id,
    },
  });

  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(mod.title);
  const [draftSummary, setDraftSummary] = useState(mod.summary);
  const [addingLesson, setAddingLesson] = useState(false);
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonKind, setLessonKind] = useState<AddCourseUnitInput['kind']>('TEXT');
  const [lessonMinutes, setLessonMinutes] = useState(12);
  const [lessonText, setLessonText] = useState('');

  const handleSaveRename = async () => {
    if (!draftTitle.trim()) return;
    const ok = await onRenameModule(mod.id, draftTitle.trim(), draftSummary.trim());
    if (ok) setEditing(false);
  };

  const handleCreateLesson = async () => {
    if (!lessonTitle.trim()) return;
    const ok = await onAddUnit({
      moduleId: mod.id,
      title: lessonTitle.trim(),
      kind: lessonKind,
      estimatedMinutes: lessonMinutes,
      lessonText,
    });
    if (ok) {
      setLessonTitle('');
      setLessonText('');
      setAddingLesson(false);
    }
  };

  return (
    <li
      ref={ref}
      className={`rounded-2xl border bg-surface p-4 shadow-[0_6px_18px_oklch(0.268_0.055_308_/_0.04)] transition ${
        isDragging ? 'scale-[0.99] border-primary opacity-55 ring-2 ring-primary/25' : 'border-border'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <button
            ref={handleRef}
            type="button"
            aria-label={`Drag module ${mod.title}`}
            className="mt-0.5 grid size-8 shrink-0 cursor-grab place-items-center rounded-lg bg-surface-muted text-muted-ink hover:text-foreground active:cursor-grabbing"
          >
            <DotsSixVerticalIcon weight="bold" className="size-4" />
          </button>
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-primary text-xs font-black text-primary-foreground">
            {moduleIndex + 1}
          </span>

          {editing ? (
            <div className="min-w-0 flex-1 space-y-2">
              <input
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                aria-label="Edit module title"
                className="min-h-9 w-full rounded-lg border border-border bg-background px-2.5 text-sm font-bold"
              />
              <input
                value={draftSummary}
                onChange={(e) => setDraftSummary(e.target.value)}
                placeholder="Module learning summary"
                aria-label="Edit module summary"
                className="min-h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy || !draftTitle.trim()}
                  onClick={() => void handleSaveRename()}
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-50"
                >
                  <CheckIcon weight="bold" className="size-3.5" /> Save
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraftTitle(mod.title);
                    setDraftSummary(mod.summary);
                    setEditing(false);
                  }}
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-bold text-muted-ink"
                >
                  <XIcon className="size-3.5" /> Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="truncate text-sm font-extrabold text-foreground">{mod.title}</h3>
                <span className="rounded-full bg-accent-lavender px-2 py-0.5 text-[10px] font-bold text-primary">
                  {mod.units.length} {mod.units.length === 1 ? 'lesson' : 'lessons'}
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-muted-ink">
                {mod.summary || 'Modular learning chapter'}
              </p>
            </div>
          )}
        </div>

        {!editing && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={busy || moduleIndex === 0}
              onClick={() => onMoveModule(moduleIndex, moduleIndex - 1)}
              aria-label={`Move module ${mod.title} up`}
              className="grid size-8 place-items-center rounded-lg border border-border bg-surface text-muted-ink hover:text-foreground disabled:opacity-35"
            >
              <ArrowUpIcon className="size-3.5" />
            </button>
            <button
              type="button"
              disabled={busy || moduleIndex === totalModules - 1}
              onClick={() => onMoveModule(moduleIndex, moduleIndex + 1)}
              aria-label={`Move module ${mod.title} down`}
              className="grid size-8 place-items-center rounded-lg border border-border bg-surface text-muted-ink hover:text-foreground disabled:opacity-35"
            >
              <ArrowDownIcon className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setDraftTitle(mod.title);
                setDraftSummary(mod.summary);
                setEditing(true);
              }}
              aria-label={`Rename module ${mod.title}`}
              className="grid size-8 place-items-center rounded-lg border border-border bg-surface text-muted-ink hover:text-primary"
            >
              <PencilSimpleIcon className="size-3.5" />
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onDeleteModule(mod.id)}
              aria-label={`Delete module ${mod.title}`}
              className="grid size-8 place-items-center rounded-lg border border-border bg-surface text-muted-ink hover:border-accent-warm/40 hover:bg-accent-peach hover:text-accent-warm disabled:opacity-40"
            >
              <TrashIcon className="size-3.5" />
            </button>
          </div>
        )}
      </div>

      <div
        ref={dropContainerRef}
        className={`mt-3 rounded-xl border-l-2 pl-3 transition ${
          isDropTarget ? 'border-primary bg-accent-lavender/35 py-2 pr-2' : 'border-primary/20'
        }`}
      >
        {mod.units.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border bg-surface-muted/35 px-3 py-3 text-xs text-muted-ink">
            Drop a lesson here or click <span className="font-bold text-primary">+ Lesson</span> below.
          </p>
        ) : (
          <ol className="space-y-2">
            {mod.units.map((unit, unitIndex) => (
              <SortableLessonRow
                key={unit.id}
                workspaceSlug={workspaceSlug}
                courseId={courseId}
                moduleId={mod.id}
                unit={unit}
                unitIndex={unitIndex}
                totalUnits={mod.units.length}
                busy={busy}
                onMoveUp={() => onMoveUnitWithinModule(mod.id, unitIndex, unitIndex - 1)}
                onMoveDown={() => onMoveUnitWithinModule(mod.id, unitIndex, unitIndex + 1)}
                onDelete={() => onDeleteUnit(mod.id, unit.id)}
                onDuplicate={() => onDuplicateUnit(mod.id, unit.id)}
              />
            ))}
          </ol>
        )}

        <div className="mt-3">
          {addingLesson ? (
            <div className="space-y-2.5 rounded-xl border border-border bg-surface-muted/40 p-3">
              <div className="grid gap-2 sm:grid-cols-[1fr_auto_88px]">
                <input
                  value={lessonTitle}
                  onChange={(e) => setLessonTitle(e.target.value)}
                  placeholder="Lesson title (e.g. Inspect TLS anomalies)"
                  aria-label="New lesson title"
                  className="min-h-9 rounded-lg border border-border bg-surface px-3 text-xs font-medium"
                />
                <select
                  value={lessonKind}
                  onChange={(e) => setLessonKind(e.target.value as AddCourseUnitInput['kind'])}
                  aria-label="New lesson type"
                  className="min-h-9 rounded-lg border border-border bg-surface px-2.5 text-xs"
                >
                  <option value="TEXT">Reading / Blocks</option>
                  <option value="CODE">Code Suite</option>
                  <option value="QUIZ">Checkpoint Quiz</option>
                  <option value="WHITEBOARD">SVG Whiteboard</option>
                  <option value="CYBER_LAB">Cyber Lab (E2B)</option>
                  <option value="AI_LAB">AI GPU Lab (Modal)</option>
                  <option value="NOTEBOOK">Notebook (JupyterLite)</option>
                  <option value="LIVE_SESSION">Live Session / Webinar</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={600}
                  value={lessonMinutes}
                  onChange={(e) => setLessonMinutes(Number.parseInt(e.target.value || '10', 10))}
                  aria-label="Estimated minutes"
                  className="min-h-9 rounded-lg border border-border bg-surface px-2.5 text-xs"
                />
              </div>
              <input
                value={lessonText}
                onChange={(e) => setLessonText(e.target.value)}
                placeholder="Optional starter objective or intro note"
                aria-label="Starter objective"
                className="min-h-9 w-full rounded-lg border border-border bg-surface px-3 text-xs"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy || !lessonTitle.trim()}
                  onClick={() => void handleCreateLesson()}
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-50"
                >
                  <PlusIcon weight="bold" className="size-3.5" /> Add Lesson
                </button>
                <button
                  type="button"
                  onClick={() => setAddingLesson(false)}
                  className="min-h-8 rounded-lg border border-border bg-surface px-3 text-xs font-bold text-muted-ink"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAddingLesson(true)}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-dashed border-primary/40 bg-accent-lavender/35 px-3 text-xs font-bold text-primary hover:bg-accent-lavender/65"
            >
              <PlusIcon weight="bold" className="size-3.5" /> Lesson
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
