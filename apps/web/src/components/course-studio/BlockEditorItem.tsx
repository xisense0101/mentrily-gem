'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { useSortable } from '@dnd-kit/react/sortable';
import type { LessonBlock } from '@mentrily/contracts';
import { ArrowDownIcon } from '@phosphor-icons/react/dist/ssr/ArrowDown';
import { ArrowUpIcon } from '@phosphor-icons/react/dist/ssr/ArrowUp';
import { CopyIcon } from '@phosphor-icons/react/dist/ssr/Copy';
import { DotsSixVerticalIcon } from '@phosphor-icons/react/dist/ssr/DotsSixVertical';
import { TrashIcon } from '@phosphor-icons/react/dist/ssr/Trash';
import { MonacoCodeEditor } from '@/components/course-player/MonacoCodeEditor';
import { AppIcon } from '@/components/icons/AppIcon';
import { AuthorCodeBlockEditor, AuthorWebBlockEditor } from './BlockCodeEditors';
import { BlockMediaFields } from './BlockMediaFields';
import { BlockTextEditor } from './BlockTextEditor';
import { BLOCK_VISUAL, getBlockLabel } from './block-visuals';

const DynamicExcalidrawEditor = dynamic(() => import('@/components/svg/ExcalidrawCanvasInner'), {
  ssr: false,
  loading: () => (
    <div className="grid h-[320px] place-items-center rounded-xl border border-border bg-surface-muted/40 text-xs text-muted-ink">
      Loading Excalidraw canvas…
    </div>
  ),
});

export interface BlockEditorItemProps {
  block: LessonBlock;
  index: number;
  totalCount: number;
  workspaceSlug: string;
  courseId: string;
  courseTitle?: string;
  lessonTitle?: string;
  demoMode: boolean;
  onChange: (nextBlock: LessonBlock) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
  fixedLane?: boolean;
}

export function BlockEditorItem({
  block,
  index,
  totalCount,
  workspaceSlug,
  courseId,
  courseTitle,
  lessonTitle,
  demoMode,
  onChange,
  onMoveUp,
  onMoveDown,
  onDuplicate,
  onRemove,
  fixedLane = false,
}: BlockEditorItemProps) {
  const { ref, handleRef, isDragging } = useSortable({
    id: block.id,
    index,
    data: {
      source: 'canvas',
      blockId: block.id,
      index,
      blockType: block.type,
    },
    disabled: fixedLane,
  });

  const [whiteboardOpen, setWhiteboardOpen] = useState(true);
  const update = (patch: Record<string, unknown>) =>
    onChange({ ...block, ...patch } as LessonBlock);
  const visual = BLOCK_VISUAL[block.type];

  return (
    <article
      ref={ref}
      className={`group rounded-2xl border bg-surface p-4 shadow-[0_5px_18px_oklch(0.268_0.055_308_/_0.045)] transition duration-200 ${
        isDragging ? 'scale-[0.985] border-primary opacity-45 ring-2 ring-primary/25' : 'border-border hover:border-primary/35'
      }`}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            ref={fixedLane ? undefined : handleRef}
            type="button"
            disabled={fixedLane}
            aria-label={fixedLane ? `${getBlockLabel(block.type)} is fixed in the response lane` : `Drag ${getBlockLabel(block.type)} block`}
            className="grid size-8 cursor-grab place-items-center rounded-lg bg-surface-muted text-muted-ink hover:text-foreground active:cursor-grabbing disabled:cursor-default disabled:opacity-45"
          >
            <DotsSixVerticalIcon className="size-4" weight="bold" />
          </button>
          <AppIcon icon={visual.icon} className="size-7" />
          <span className="rounded-lg bg-accent-lavender px-2.5 py-1 text-[11px] font-black uppercase tracking-wide text-primary">
            {getBlockLabel(block.type)}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {!fixedLane && <button
            type="button"
            disabled={index === 0}
            onClick={onMoveUp}
            aria-label={`Move ${getBlockLabel(block.type)} block up`}
            className="grid size-8 place-items-center rounded-lg border border-border bg-surface text-muted-ink hover:text-foreground disabled:opacity-35"
          >
            <ArrowUpIcon className="size-3.5" />
          </button>}
          {!fixedLane && <button
            type="button"
            disabled={index === totalCount - 1}
            onClick={onMoveDown}
            aria-label={`Move ${getBlockLabel(block.type)} block down`}
            className="grid size-8 place-items-center rounded-lg border border-border bg-surface text-muted-ink hover:text-foreground disabled:opacity-35"
          >
            <ArrowDownIcon className="size-3.5" />
          </button>}
          {!fixedLane && <button
            type="button"
            onClick={onDuplicate}
            aria-label={`Duplicate ${getBlockLabel(block.type)} block`}
            className="grid size-8 place-items-center rounded-lg border border-border bg-surface text-muted-ink hover:text-primary"
          >
            <CopyIcon className="size-3.5" />
          </button>}
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${getBlockLabel(block.type)} block`}
            className="grid size-8 place-items-center rounded-lg border border-border bg-surface text-muted-ink hover:border-accent-warm/40 hover:bg-accent-peach hover:text-accent-warm"
          >
            <TrashIcon className="size-3.5" />
          </button>
        </div>
      </div>

      {block.type === 'text' && (
        <BlockTextEditor
          html={block.html}
          onChange={(nextHtml) => update({ html: nextHtml })}
          lessonTitle={lessonTitle}
          courseTitle={courseTitle}
        />
      )}

      {(block.type === 'image' ||
        block.type === 'video' ||
        block.type === 'pdf' ||
        block.type === 'audio' ||
        block.type === 'resource' ||
        block.type === 'embed') && (
        <BlockMediaFields
          block={block}
          workspaceSlug={workspaceSlug}
          courseId={courseId}
          demoMode={demoMode}
          onUpdate={update}
        />
      )}

      {block.type === 'banner' && (
        <div className="grid gap-2">
          <select
            value={block.tone}
            onChange={(e) => update({ tone: e.target.value })}
            aria-label="Banner tone"
            className="min-h-10 rounded-xl border border-border bg-background px-3 text-sm"
          >
            <option value="lavender">Lavender</option>
            <option value="peach">Peach</option>
            <option value="sage">Sage</option>
            <option value="dark">Dark</option>
          </select>
          <input
            value={block.heading}
            onChange={(e) => update({ heading: e.target.value })}
            placeholder="Callout heading"
            aria-label="Callout heading"
            className="min-h-10 rounded-xl border border-border bg-background px-3 text-sm"
          />
          <textarea
            value={block.body}
            onChange={(e) => update({ body: e.target.value })}
            rows={3}
            placeholder="Callout message"
            aria-label="Callout body"
            className="rounded-xl border border-border bg-background p-3 text-sm"
          />
        </div>
      )}

      {block.type === 'code' && <AuthorCodeBlockEditor block={block} onUpdate={update} />}

      {block.type === 'web' && <AuthorWebBlockEditor block={block} onUpdate={update} />}

      {block.type === 'notebook' && (
        <div className="space-y-2.5">
          <input
            value={block.objective}
            onChange={(e) => update({ objective: e.target.value })}
            placeholder="Notebook objective"
            aria-label="Notebook objective"
            className="min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
          />
          <div className="h-[200px] overflow-hidden rounded-xl border border-border">
            <MonacoCodeEditor
              value={block.starterPython}
              onChange={(next) => update({ starterPython: next })}
              language="python"
              ariaLabel="Notebook starter Python Monaco editor"
              height={200}
            />
          </div>
        </div>
      )}

      {block.type === 'quiz' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <input
              value={block.question}
              onChange={(e) => update({ question: e.target.value })}
              aria-label="Quiz question"
              placeholder="Ask a checkpoint question"
              className="min-h-10 min-w-56 flex-1 rounded-xl border border-border bg-background px-3 text-sm"
            />
            <select
              value={block.selectionMode}
              onChange={(e) =>
                update(
                  e.target.value === 'multiple'
                    ? { selectionMode: 'multiple', correctIndex: undefined, correctIndexes: [] }
                    : { selectionMode: 'single', correctIndex: 0, correctIndexes: undefined },
                )
              }
              aria-label="Answer mode"
              className="min-h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
            >
              <option value="single">Single answer</option>
              <option value="multiple">Multiple answers</option>
            </select>
          </div>
          {block.choices.map((choice, i) => {
            const checked =
              block.selectionMode === 'multiple'
                ? (block.correctIndexes ?? []).includes(i)
                : block.correctIndex === i;
            return (
              <label key={i} className="flex items-center gap-2">
                <input
                  type={block.selectionMode === 'multiple' ? 'checkbox' : 'radio'}
                  name={`correct-${block.id}`}
                  checked={checked}
                  onChange={() =>
                    update(
                      block.selectionMode === 'multiple'
                        ? {
                            correctIndexes: checked
                              ? (block.correctIndexes ?? []).filter((value) => value !== i)
                              : [...(block.correctIndexes ?? []), i],
                          }
                        : { correctIndex: i },
                    )
                  }
                  aria-label={`Mark option ${i + 1} correct`}
                />
                <input
                  value={choice}
                  onChange={(e) =>
                    update({
                      choices: block.choices.map((item, n) => (n === i ? e.target.value : item)),
                    })
                  }
                  aria-label={`Quiz option ${i + 1}`}
                  className="min-h-9 flex-1 rounded-lg border border-border bg-background px-3 text-xs"
                />
              </label>
            );
          })}
          <button
            type="button"
            onClick={() =>
              update({
                choices: [...block.choices, `Option ${String.fromCharCode(65 + block.choices.length)}`],
              })
            }
            disabled={block.choices.length >= 10}
            className="rounded-lg border border-border px-3 py-1.5 text-xs font-bold disabled:opacity-40"
          >
            + Add option
          </button>
        </div>
      )}

      {block.type === 'open_ended' && (
        <div className="grid gap-2">
          <textarea
            value={block.prompt}
            onChange={(e) => update({ prompt: e.target.value })}
            rows={3}
            placeholder="Learner prompt"
            aria-label="Open-ended prompt"
            className="rounded-xl border border-border bg-background p-3 text-sm"
          />
          <textarea
            value={block.rubric}
            onChange={(e) => update({ rubric: e.target.value })}
            rows={2}
            placeholder="Evaluation rubric"
            aria-label="Evaluation rubric"
            className="rounded-xl border border-border bg-background p-3 text-sm"
          />
        </div>
      )}

      {(block.type === 'cyber_lab' || block.type === 'ai_lab') && (
        <div className="grid gap-2">
          <input
            value={block.presetId}
            onChange={(e) => update({ presetId: e.target.value })}
            placeholder="Lab preset ID"
            aria-label="Lab preset ID"
            className="min-h-10 rounded-xl border border-border bg-background px-3 text-sm"
          />
          <textarea
            value={block.objective}
            onChange={(e) => update({ objective: e.target.value })}
            rows={3}
            placeholder="Lab objective"
            aria-label="Lab objective"
            className="rounded-xl border border-border bg-background p-3 text-sm"
          />
        </div>
      )}

      {block.type === 'whiteboard' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={block.title}
              onChange={(e) => update({ title: e.target.value })}
              placeholder="Whiteboard title"
              aria-label="Whiteboard title"
              className="min-h-10 flex-1 rounded-xl border border-border bg-background px-3 text-sm"
            />
            <button
              type="button"
              onClick={() => setWhiteboardOpen((v) => !v)}
              className="min-h-10 rounded-xl border border-border bg-surface px-3 text-xs font-bold"
            >
              {whiteboardOpen ? 'Hide Canvas' : 'Edit Canvas'}
            </button>
          </div>
          {whiteboardOpen && (
            <DynamicExcalidrawEditor
              initialScene={block.scene}
              onSceneChange={(nextScene) => update({ scene: nextScene })}
              heightClassName="h-[340px]"
            />
          )}
        </div>
      )}

      {block.type === 'upsell' && (
        <div className="grid gap-2 sm:grid-cols-2">
          <input
            value={block.headline}
            onChange={(e) => update({ headline: e.target.value })}
            placeholder="Promotion headline"
            aria-label="Promotion headline"
            className="min-h-10 rounded-xl border border-border bg-background px-3 text-sm"
          />
          <input
            value={block.ctaLabel}
            onChange={(e) => update({ ctaLabel: e.target.value })}
            placeholder="Button label"
            aria-label="Button label"
            className="min-h-10 rounded-xl border border-border bg-background px-3 text-sm"
          />
          <input
            value={block.targetCourseId ?? ''}
            onChange={(e) => update({ targetCourseId: e.target.value || undefined })}
            placeholder="Target course ID (optional)"
            aria-label="Target course ID"
            className="min-h-10 rounded-xl border border-border bg-background px-3 text-sm sm:col-span-2"
          />
        </div>
      )}

      {block.type === 'referral' && (
        <div className="grid gap-2">
          <textarea
            value={block.sharePrompt}
            onChange={(e) => update({ sharePrompt: e.target.value })}
            rows={2}
            placeholder="Share prompt"
            aria-label="Share prompt"
            className="rounded-xl border border-border bg-background p-3 text-sm"
          />
          <textarea
            value={block.rewardText}
            onChange={(e) => update({ rewardText: e.target.value })}
            rows={2}
            placeholder="Reward message"
            aria-label="Reward message"
            className="rounded-xl border border-border bg-background p-3 text-sm"
          />
        </div>
      )}
    </article>
  );
}
