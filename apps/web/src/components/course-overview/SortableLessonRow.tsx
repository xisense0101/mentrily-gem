'use client';

import Link from 'next/link';
import { useSortable } from '@dnd-kit/react/sortable';
import type { CourseUnit } from '@/lib/courses/repository';
import { ArrowDownIcon } from '@phosphor-icons/react/dist/ssr/ArrowDown';
import { ArrowUpIcon } from '@phosphor-icons/react/dist/ssr/ArrowUp';
import { CodeIcon } from '@phosphor-icons/react/dist/ssr/Code';
import { CopyIcon } from '@phosphor-icons/react/dist/ssr/Copy';
import { DotsSixVerticalIcon } from '@phosphor-icons/react/dist/ssr/DotsSixVertical';
import { FileTextIcon } from '@phosphor-icons/react/dist/ssr/FileText';
import { FlaskIcon } from '@phosphor-icons/react/dist/ssr/Flask';
import { NotePencilIcon } from '@phosphor-icons/react/dist/ssr/NotePencil';
import { QuestionIcon } from '@phosphor-icons/react/dist/ssr/Question';
import { TrashIcon } from '@phosphor-icons/react/dist/ssr/Trash';
import { summarizeUnitBlocks } from './curriculum-dnd';

function UnitBadgeIcon({ unit }: { unit: CourseUnit }) {
  const blocks = unit.draftBlocks ?? unit.blocks;
  const types = new Set(blocks.map((b) => b.type));
  if (types.has('cyber_lab') || types.has('ai_lab') || types.has('notebook')) {
    return <FlaskIcon weight="duotone" className="size-4" />;
  }
  if (types.has('code') || types.has('web')) {
    return <CodeIcon weight="duotone" className="size-4" />;
  }
  if (types.has('quiz') || types.has('open_ended')) {
    return <QuestionIcon weight="duotone" className="size-4" />;
  }
  return <FileTextIcon weight="duotone" className="size-4" />;
}

export interface SortableLessonRowProps {
  workspaceSlug: string;
  courseId: string;
  moduleId: string;
  unit: CourseUnit;
  unitIndex: number;
  totalUnits: number;
  busy: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
}

export function SortableLessonRow({
  workspaceSlug,
  courseId,
  moduleId,
  unit,
  unitIndex,
  totalUnits,
  busy,
  onMoveUp,
  onMoveDown,
  onDelete,
  onDuplicate,
}: SortableLessonRowProps) {
  const { ref, handleRef, isDragging } = useSortable({
    id: `unit:${unit.id}`,
    index: unitIndex,
    type: 'unit',
    accept: 'unit',
    group: moduleId,
    data: {
      entity: 'unit',
      unitId: unit.id,
      moduleId,
      title: unit.title,
    },
  });

  return (
    <li
      ref={ref}
      className={`group flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-surface px-3 py-2.5 transition ${
        isDragging
          ? 'scale-[0.985] border-primary opacity-45 ring-2 ring-primary/25'
          : 'border-border/80 hover:border-primary/40'
      }`}
    >
      <div className="flex min-w-[200px] flex-1 items-center gap-2.5">
        <button
          ref={handleRef}
          type="button"
          aria-label={`Drag lesson ${unit.title}`}
          className="grid size-7 shrink-0 cursor-grab place-items-center rounded-lg bg-surface-muted text-muted-ink hover:text-foreground active:cursor-grabbing"
        >
          <DotsSixVerticalIcon weight="bold" className="size-3.5" />
        </button>

        <span
          className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-xs"
          aria-hidden="true"
        >
          <UnitBadgeIcon unit={unit} />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/w/${workspaceSlug}/courses/${courseId}/lessons/${unit.id}`}
              className="truncate text-sm font-bold text-foreground hover:text-primary hover:underline"
            >
              {unit.title}
            </Link>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wide ${
                unit.status === 'published'
                  ? 'bg-accent-sage text-emerald-800'
                  : 'bg-accent-peach text-accent-warm'
              }`}
            >
              {unit.status === 'published' ? 'Published' : 'Draft'}
            </span>
          </div>
          <p className="mt-0.5 truncate text-[11px] font-semibold text-primary/85">
            {summarizeUnitBlocks(unit)} · {unit.estimatedMinutes} min
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={busy || unitIndex === 0}
          onClick={onMoveUp}
          aria-label={`Move ${unit.title} up`}
          className="grid size-7 place-items-center rounded-lg border border-border bg-surface text-muted-ink hover:text-foreground disabled:opacity-35"
        >
          <ArrowUpIcon className="size-3.5" />
        </button>
        <button
          type="button"
          disabled={busy || unitIndex === totalUnits - 1}
          onClick={onMoveDown}
          aria-label={`Move ${unit.title} down`}
          className="grid size-7 place-items-center rounded-lg border border-border bg-surface text-muted-ink hover:text-foreground disabled:opacity-35"
        >
          <ArrowDownIcon className="size-3.5" />
        </button>
        <Link
          href={`/w/${workspaceSlug}/courses/${courseId}/lessons/${unit.id}`}
          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-primary/25 bg-accent-lavender/65 px-2.5 text-xs font-bold text-primary hover:bg-accent-lavender"
        >
          <NotePencilIcon weight="duotone" className="size-3.5" />
          Edit Lesson
        </Link>
        <button
          type="button"
          disabled={busy}
          onClick={onDuplicate}
          aria-label={`Duplicate lesson ${unit.title}`}
          className="grid size-8 place-items-center rounded-lg border border-border bg-surface text-muted-ink hover:border-primary/40 hover:bg-accent-lavender hover:text-primary disabled:opacity-40"
        >
          <CopyIcon className="size-3.5" />
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onDelete}
          aria-label={`Delete lesson ${unit.title}`}
          className="grid size-8 place-items-center rounded-lg border border-border bg-surface text-muted-ink hover:border-accent-warm/40 hover:bg-accent-peach hover:text-accent-warm disabled:opacity-40"
        >
          <TrashIcon className="size-3.5" />
        </button>
      </div>
    </li>
  );
}
