'use client';

import { Fragment } from 'react';
import { useDroppable } from '@dnd-kit/react';
import { isResponseBlockType, type LessonBlock } from '@mentrily/contracts';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowCounterClockwise';
import { SquaresFourIcon } from '@phosphor-icons/react/dist/ssr/SquaresFour';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import { BlockEditorItem } from './BlockEditorItem';

function InsertionSlot({ index, isDraggingFromPalette }: { index: number; isDraggingFromPalette: boolean }) {
  const { ref, isDropTarget } = useDroppable({
    id: `dropzone:${index}`,
    data: { slotIndex: index },
  });

  return (
    <div
      ref={ref}
      className={`flex items-center justify-center rounded-xl border border-dashed text-xs font-bold transition-all duration-200 ${
        isDropTarget
          ? 'min-h-14 border-primary bg-[#6f33f0]/12 text-[#6f33f0] ring-2 ring-[#6f33f0]/30'
          : isDraggingFromPalette
            ? 'min-h-9 border-primary/45 bg-accent-lavender/45 text-primary'
            : 'min-h-3 border-transparent bg-transparent text-transparent'
      }`}
    >
      {(isDropTarget || isDraggingFromPalette) && 'Drop block here'}
    </div>
  );
}

function EmptyCanvasDropzone({ isDragging }: { isDragging: boolean }) {
  const { ref, isDropTarget } = useDroppable({
    id: 'empty-canvas',
    data: { slotIndex: 0 },
  });

  return (
    <div
      ref={ref}
      className={`relative grid min-h-64 place-items-center rounded-2xl border-2 border-dashed p-8 text-center transition-all duration-200 ${
        isDropTarget
          ? 'border-[#6f33f0] bg-[#6f33f0]/10 ring-4 ring-[#6f33f0]/15'
          : isDragging
            ? 'border-primary bg-accent-lavender/45'
            : 'border-primary/30 bg-accent-lavender/20'
      }`}
    >
      <div className="max-w-sm">
        <EditorialIllustration
          name="designer-mindset"
          accent="primary"
          className="mx-auto h-36 w-auto"
        />
        <p className="mt-4 font-display text-base font-bold text-foreground">
          Drop your first lesson block here
        </p>
        <p className="mt-1 text-xs text-muted-ink">
          Drag a tile from Add Content on the right, or click any tile to start building.
        </p>
      </div>
    </div>
  );
}

export interface BlockEditorCanvasProps {
  blocks: LessonBlock[];
  minutes: number;
  canUndo: boolean;
  isDraggingFromPalette: boolean;
  workspaceSlug: string;
  courseId: string;
  courseTitle?: string;
  lessonTitle?: string;
  demoMode: boolean;
  onMinutesChange: (minutes: number) => void;
  onUndo: () => void;
  onUpdateBlock: (block: LessonBlock) => void;
  onReorderBlocks: (fromIndex: number, toIndex: number) => void;
  onDuplicateBlock: (index: number) => void;
  onRemoveBlock: (index: number) => void;
}

export function BlockEditorCanvas({
  blocks,
  minutes,
  canUndo,
  isDraggingFromPalette,
  workspaceSlug,
  courseId,
  courseTitle,
  lessonTitle,
  demoMode,
  onMinutesChange,
  onUndo,
  onUpdateBlock,
  onReorderBlocks,
  onDuplicateBlock,
  onRemoveBlock,
}: BlockEditorCanvasProps) {
  const contentBlocks = blocks
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => !isResponseBlockType(block.type));
  const responseEntry = blocks
    .map((block, index) => ({ block, index }))
    .find(({ block }) => isResponseBlockType(block.type));

  return (
    <main
      className={`relative overflow-hidden rounded-[1.65rem] border bg-surface p-4 shadow-[0_18px_42px_oklch(0.268_0.055_308_/_0.06)] transition-all duration-200 sm:p-6 ${
        isDraggingFromPalette ? 'border-primary ring-4 ring-primary/10' : 'border-border'
      }`}
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="grid size-8 place-items-center rounded-xl bg-primary text-primary-foreground">
              <SquaresFourIcon className="size-4" weight="fill" />
            </span>
            <h2 className="font-display text-xl font-bold text-foreground">Unit Composer</h2>
          </div>
          <p className="mt-1 text-xs text-muted-ink">
            Build the learner prompt, then choose one answer workspace. With no workspace, this becomes a full-width reading unit.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-2.5 py-1.5 text-xs font-bold text-muted-ink">
            <span>Minutes</span>
            <input
              type="number"
              min={1}
              max={600}
              value={minutes}
              onChange={(e) => onMinutesChange(Number(e.target.value))}
              aria-label="Estimated minutes"
              className="w-14 bg-transparent text-right text-xs font-bold text-foreground outline-none"
            />
          </label>
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            aria-label="Undo last edit"
            title="Undo"
            className="grid size-9 place-items-center rounded-xl border border-border bg-surface text-foreground hover:bg-surface-muted disabled:opacity-40"
          >
            <ArrowCounterClockwiseIcon className="size-4" />
          </button>
        </div>
      </div>

      {blocks.length === 0 ? (
        <EmptyCanvasDropzone isDragging={isDraggingFromPalette} />
      ) : (
        <div className="space-y-5">
          <section className="rounded-[1.35rem] border border-[#d9ccef] bg-[#fcfaff] p-3 sm:p-4">
            <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
              <div>
                <span className="text-[10px] font-black uppercase tracking-[.15em] text-primary">Learner prompt · left pane</span>
                <h3 className="mt-1 font-display text-base font-black text-foreground">Lesson content</h3>
                <p className="mt-0.5 text-xs text-muted-ink">Text, media, audio, resources and whiteboards remain scrollable beside the answer.</p>
              </div>
              <span className="rounded-full border border-primary/20 bg-white px-2.5 py-1 text-[10px] font-bold text-primary">Any number</span>
            </div>
            <div className="space-y-1.5">
              <InsertionSlot index={0} isDraggingFromPalette={isDraggingFromPalette} />
              {contentBlocks.length === 0 && (
                <div className="rounded-xl border border-dashed border-primary/25 bg-white/70 px-4 py-6 text-center text-xs text-muted-ink">
                  Add instructions, context or media here. This side is optional for immersive workspaces.
                </div>
              )}
              {contentBlocks.map(({ block, index }) => (
                <Fragment key={block.id}>
                  <BlockEditorItem
                    block={block}
                    index={index}
                    totalCount={blocks.length}
                    workspaceSlug={workspaceSlug}
                    courseId={courseId}
                    courseTitle={courseTitle}
                    lessonTitle={lessonTitle}
                    demoMode={demoMode}
                    onChange={onUpdateBlock}
                    onMoveUp={() => onReorderBlocks(index, index - 1)}
                    onMoveDown={() => onReorderBlocks(index, index + 1)}
                    onDuplicate={() => onDuplicateBlock(index)}
                    onRemove={() => onRemoveBlock(index)}
                  />
                  <InsertionSlot index={index + 1} isDraggingFromPalette={isDraggingFromPalette} />
                </Fragment>
              ))}
            </div>
          </section>

          <section className="rounded-[1.35rem] border border-[#c9dcff] bg-[#f6f9ff] p-3 sm:p-4">
            <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
              <div>
                <span className="text-[10px] font-black uppercase tracking-[.15em] text-[#2456b7]">Answer workspace · right pane</span>
                <h3 className="mt-1 font-display text-base font-black text-foreground">Primary learner interaction</h3>
                <p className="mt-0.5 text-xs text-muted-ink">Choose one: MCQ, multi-select, written answer, coding, web project, notebook or lab.</p>
              </div>
              <span className="rounded-full border border-[#2456b7]/20 bg-white px-2.5 py-1 text-[10px] font-bold text-[#2456b7]">Maximum one</span>
            </div>
            {responseEntry ? (
              <BlockEditorItem
                block={responseEntry.block}
                index={responseEntry.index}
                totalCount={blocks.length}
                workspaceSlug={workspaceSlug}
                courseId={courseId}
                courseTitle={courseTitle}
                lessonTitle={lessonTitle}
                demoMode={demoMode}
                fixedLane
                onChange={onUpdateBlock}
                onMoveUp={() => undefined}
                onMoveDown={() => undefined}
                onDuplicate={() => undefined}
                onRemove={() => onRemoveBlock(responseEntry.index)}
              />
            ) : (
              <div className="rounded-xl border-2 border-dashed border-[#7ca5ed]/45 bg-white px-5 py-7 text-center">
                <p className="text-sm font-black text-foreground">No answer workspace</p>
                <p className="mt-1 text-xs text-muted-ink">Learners will see this as a focused, full-width reading page. Add one blue/purple response tile when they need to answer or build.</p>
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
