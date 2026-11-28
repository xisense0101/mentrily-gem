'use client';

import { useEffect } from 'react';
import { useDraggable } from '@dnd-kit/react';
import {
  isResponseBlockType,
  type LessonBlockType,
  type PaletteBlockCatalogEntry,
} from '@mentrily/contracts';
import { PlusIcon } from '@phosphor-icons/react/dist/ssr/Plus';
import { XIcon } from '@phosphor-icons/react/dist/ssr/X';
import { AppIcon } from '@/components/icons/AppIcon';
import { BLOCK_VISUAL, STUDIO_PALETTE_GROUPS } from './block-visuals';

function TileContent({ entry }: { entry: PaletteBlockCatalogEntry }) {
  const visual = BLOCK_VISUAL[entry.type];
  return (
    <>
      <AppIcon icon={visual.icon} className="mx-auto mb-1 size-10 transition group-hover:scale-110" />
      <span className="block leading-tight">{entry.label}</span>
      <span className="mt-0.5 block text-[9px] font-semibold opacity-65">{visual.caption}</span>
    </>
  );
}

function DraggablePaletteTile({
  entry,
  onInsertBlock,
  activeResponseType,
}: {
  entry: PaletteBlockCatalogEntry;
  onInsertBlock: (type: LessonBlockType) => void;
  activeResponseType?: LessonBlockType;
}) {
  const { ref, isDragging } = useDraggable({
    id: `palette:${entry.type}`,
    data: {
      source: 'palette',
      blockType: entry.type,
    },
  });

  const visual = BLOCK_VISUAL[entry.type];
  const replacesResponse = isResponseBlockType(entry.type) && Boolean(activeResponseType) && activeResponseType !== entry.type;
  const isActiveResponse = activeResponseType === entry.type;

  return (
    <button
      ref={ref}
      type="button"
      title={`${entry.description}. ${replacesResponse ? `Replaces the current ${activeResponseType} response.` : 'Drag onto canvas or click to add.'}`}
      aria-label={isActiveResponse ? `${entry.label} is the current response workspace` : `${replacesResponse ? 'Replace response with' : 'Add'} ${entry.label}`}
      onClick={() => onInsertBlock(entry.type)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.stopPropagation();
          onInsertBlock(entry.type);
        }
      }}
      className={`group flex min-h-24 cursor-grab flex-col items-center justify-center rounded-2xl border border-transparent p-2 text-center text-[11px] font-bold transition duration-150 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-md active:cursor-grabbing ${visual.toneClass} ${
        isDragging ? 'opacity-45 ring-2 ring-primary' : ''
      }`}
    >
      <TileContent entry={entry} />
      {isActiveResponse && <span className="mt-1 rounded-full bg-white/75 px-2 py-0.5 text-[8px] font-black uppercase">Active</span>}
      {replacesResponse && <span className="mt-1 text-[8px] font-black uppercase opacity-70">Replace response</span>}
    </button>
  );
}

function ClickPaletteTile({
  entry,
  onInsertBlock,
  activeResponseType,
}: {
  entry: PaletteBlockCatalogEntry;
  onInsertBlock: (type: LessonBlockType) => void;
  activeResponseType?: LessonBlockType;
}) {
  const visual = BLOCK_VISUAL[entry.type];
  const replacesResponse = isResponseBlockType(entry.type) && Boolean(activeResponseType) && activeResponseType !== entry.type;
  const isActiveResponse = activeResponseType === entry.type;

  return (
    <button
      type="button"
      title={`${entry.description}. Tap to add.`}
      aria-label={`Add ${entry.label} block`}
      onClick={() => onInsertBlock(entry.type)}
      className={`group flex min-h-24 flex-col items-center justify-center rounded-2xl border border-transparent p-2 text-center text-[11px] font-bold transition duration-150 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-md ${visual.toneClass}`}
    >
      <TileContent entry={entry} />
      {isActiveResponse && <span className="mt-1 rounded-full bg-white/75 px-2 py-0.5 text-[8px] font-black uppercase">Active</span>}
      {replacesResponse && <span className="mt-1 text-[8px] font-black uppercase opacity-70">Replace response</span>}
    </button>
  );
}

function PaletteGroups({
  onInsertBlock,
  draggable,
  activeResponseType,
}: {
  onInsertBlock: (type: LessonBlockType) => void;
  draggable: boolean;
  activeResponseType?: LessonBlockType;
}) {
  return (
    <div className="space-y-5">
      {STUDIO_PALETTE_GROUPS.map((group) => (
        <section key={group.title}>
          <h3 className="mb-2 text-[11px] font-black uppercase tracking-[.12em] text-muted-ink">
            {group.title}
          </h3>
          <div className="grid grid-cols-3 gap-2">
            {group.entries.map((entry) =>
              draggable ? (
                <DraggablePaletteTile
                  key={entry.type}
                  entry={entry}
                  onInsertBlock={onInsertBlock}
                  activeResponseType={activeResponseType}
                />
              ) : (
                <ClickPaletteTile
                  key={entry.type}
                  entry={entry}
                  onInsertBlock={onInsertBlock}
                  activeResponseType={activeResponseType}
                />
              ),
            )}
          </div>
        </section>
      ))}
    </div>
  );
}

export interface ContentBlockPaletteProps {
  onInsertBlock: (type: LessonBlockType) => void;
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
  activeResponseType?: LessonBlockType;
}

export function ContentBlockPalette({
  onInsertBlock,
  mobileOpen,
  onMobileOpenChange,
  activeResponseType,
}: ContentBlockPaletteProps) {
  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onMobileOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onMobileOpenChange]);

  return (
    <>
      <aside
        aria-label="Add Content"
        className="hidden max-h-[calc(100dvh-2.5rem)] overflow-y-auto rounded-[1.65rem] border border-border bg-surface p-4 shadow-[0_18px_42px_oklch(0.268_0.055_308_/_0.06)] xl:sticky xl:top-5 xl:block"
      >
        <h2 className="font-display text-xl font-bold text-foreground">Add Content</h2>
        <p className="mt-1 mb-4 text-xs text-muted-ink">
          Drag a tile onto the canvas or click/press Enter to append.
        </p>
        <PaletteGroups onInsertBlock={onInsertBlock} draggable activeResponseType={activeResponseType} />
      </aside>

      <div className="fixed right-4 bottom-5 z-30 xl:hidden">
        <button
          type="button"
          onClick={() => onMobileOpenChange(true)}
          aria-haspopup="dialog"
          aria-expanded={mobileOpen}
          className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-xs font-black text-primary-foreground shadow-lg"
        >
          <PlusIcon weight="bold" className="size-4" />
          Add Content
        </button>
      </div>

      {mobileOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Add Content palette"
          className="fixed inset-0 z-50 flex justify-end bg-[#22192f]/35 backdrop-blur-[2px] xl:hidden"
        >
          <button
            type="button"
            aria-label="Close Add Content drawer"
            onClick={() => onMobileOpenChange(false)}
            className="flex-1 cursor-default"
          />
          <div className="flex h-full w-full max-w-[380px] flex-col border-l border-border bg-surface p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-border pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-foreground">Add Content</h2>
                <p className="text-[11px] text-muted-ink">Tap any tile to append to your lesson.</p>
              </div>
              <button
                type="button"
                onClick={() => onMobileOpenChange(false)}
                aria-label="Close Add Content drawer"
                className="grid size-9 place-items-center rounded-xl border border-border text-muted-ink hover:text-foreground"
              >
                <XIcon className="size-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              <PaletteGroups
                draggable={false}
                activeResponseType={activeResponseType}
                onInsertBlock={(type) => {
                  onInsertBlock(type);
                  onMobileOpenChange(false);
                }}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
