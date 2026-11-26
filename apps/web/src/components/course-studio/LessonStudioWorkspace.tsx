'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DragDropProvider, DragOverlay, KeyboardSensor, PointerSensor } from '@dnd-kit/react';
import { isSortable, isSortableOperation } from '@dnd-kit/react/sortable';
import type { LessonBlock, LessonBlockType } from '@mentrily/contracts';
import { CheckIcon } from '@phosphor-icons/react/dist/ssr/Check';
import { CloudCheckIcon } from '@phosphor-icons/react/dist/ssr/CloudCheck';
import { EyeIcon } from '@phosphor-icons/react/dist/ssr/Eye';
import { FloppyDiskIcon } from '@phosphor-icons/react/dist/ssr/FloppyDisk';
import { RocketLaunchIcon } from '@phosphor-icons/react/dist/ssr/RocketLaunch';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/ssr/WarningCircle';
import { toast } from 'sonner';
import {
  publishLessonAction,
  saveLessonDraftAction,
} from '@/app/w/[slug]/courses/[courseId]/lessons/[unitId]/actions';
import { BlockCanvasRenderer } from '@/components/course-player/BlockCanvasRenderer';
import { AppIcon } from '@/components/icons/AppIcon';
import { BlockEditorCanvas } from './BlockEditorCanvas';
import { ContentBlockPalette } from './ContentBlockPalette';
import { BLOCK_VISUAL, getBlockLabel } from './block-visuals';
import {
  createLessonSaveFlusher,
  useLessonStudioStore,
  type LessonSaveSnapshot,
  type LessonSaveStatus,
} from './lesson-store';

export interface LessonStudioWorkspaceProps {
  workspaceSlug: string;
  courseId: string;
  courseTitle?: string;
  unitId: string;
  initialTitle: string;
  initialMinutes: number;
  initialBlocks: LessonBlock[];
  initialStatus?: 'draft' | 'published';
  demoMode?: boolean;
}

interface ActiveDragState {
  source: 'palette' | 'canvas';
  blockType: LessonBlockType;
}

const SENSORS = [PointerSensor, KeyboardSensor];

function SaveStatusPill({
  saveStatus,
  onSaveClick,
}: {
  saveStatus: LessonSaveStatus;
  onSaveClick: () => void;
}) {
  const pillStyle =
    saveStatus === 'dirty'
      ? 'border-amber-300 bg-amber-50 text-amber-800'
      : saveStatus === 'saving'
        ? 'border-primary/30 bg-accent-lavender text-primary'
        : saveStatus === 'error'
          ? 'border-rose-300 bg-rose-50 text-rose-700'
          : 'border-emerald-300 bg-emerald-50 text-emerald-800';

  const label =
    saveStatus === 'dirty'
      ? '● Unsaved'
      : saveStatus === 'saving'
        ? 'Saving...'
        : saveStatus === 'error'
          ? 'Save failed'
          : 'Saved';

  return (
    <div className="inline-flex items-center gap-1.5">
      <span
        role="status"
        aria-live="polite"
        className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-bold ${pillStyle}`}
      >
        {saveStatus === 'saved' && <CloudCheckIcon className="size-3.5" />}
        {saveStatus === 'error' && <WarningCircleIcon className="size-3.5" />}
        {label}
      </span>
      <button
        type="button"
        onClick={onSaveClick}
        disabled={saveStatus === 'saving'}
        aria-label="Save lesson draft"
        title="Save (Ctrl/Cmd+S)"
        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-foreground hover:border-primary disabled:opacity-50"
      >
        <FloppyDiskIcon className="size-3.5" />
        Save
      </button>
    </div>
  );
}

export function LessonStudioWorkspace({
  workspaceSlug,
  courseId,
  courseTitle = 'Course Curriculum',
  unitId,
  initialTitle,
  initialMinutes,
  initialBlocks,
  initialStatus = 'draft',
  demoMode = false,
}: LessonStudioWorkspaceProps) {
  const router = useRouter();
  const [preview, setPreview] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [mobilePaletteOpen, setMobilePaletteOpen] = useState(false);
  const [activeDrag, setActiveDrag] = useState<ActiveDragState | null>(null);

  const title = useLessonStudioStore((s) => s.title);
  const minutes = useLessonStudioStore((s) => s.minutes);
  const blocks = useLessonStudioStore((s) => s.blocks);
  const status = useLessonStudioStore((s) => s.status);
  const historyLength = useLessonStudioStore((s) => s.history.length);
  const saveStatus = useLessonStudioStore((s) => s.saveStatus);

  const initLesson = useLessonStudioStore((s) => s.initLesson);
  const setTitle = useLessonStudioStore((s) => s.setTitle);
  const setMinutes = useLessonStudioStore((s) => s.setMinutes);
  const insertBlockAt = useLessonStudioStore((s) => s.insertBlockAt);
  const reorderBlocks = useLessonStudioStore((s) => s.reorderBlocks);
  const updateBlock = useLessonStudioStore((s) => s.updateBlock);
  const duplicateBlock = useLessonStudioStore((s) => s.duplicateBlock);
  const removeBlock = useLessonStudioStore((s) => s.removeBlock);
  const undo = useLessonStudioStore((s) => s.undo);
  const setStatus = useLessonStudioStore((s) => s.setStatus);

  const initializedUnitIdRef = useRef<string | null>(null);
  const saveContextRef = useRef({ demoMode, workspaceSlug, courseId, unitId });
  saveContextRef.current = { demoMode, workspaceSlug, courseId, unitId };

  const flusherRef = useRef<((force?: boolean) => Promise<boolean>) | null>(null);
  if (!flusherRef.current) {
    flusherRef.current = createLessonSaveFlusher(async (snapshot: LessonSaveSnapshot) => {
      const ctx = saveContextRef.current;
      if (ctx.demoMode) {
        try {
          window.localStorage.setItem(
            'mentrily-course-studio-demo',
            JSON.stringify({
              title: snapshot.title,
              minutes: snapshot.minutes,
              blocks: snapshot.blocks,
            }),
          );
          return true;
        } catch {
          toast.error('Could not save demo draft locally.');
          return false;
        }
      }

      const result = await saveLessonDraftAction({
        workspaceSlug: ctx.workspaceSlug,
        courseId: ctx.courseId,
        unitId: snapshot.unitId || ctx.unitId,
        title: snapshot.title,
        estimatedMinutes: snapshot.minutes,
        blocks: snapshot.blocks,
      });

      if (result.error) {
        toast.error(result.error);
        return false;
      }

      return true;
    });
  }

  useEffect(() => {
    if (initializedUnitIdRef.current === unitId) return;
    initializedUnitIdRef.current = unitId;
    initLesson({
      unitId,
      title: initialTitle,
      minutes: initialMinutes,
      blocks: initialBlocks,
      status: initialStatus,
    });
  }, [unitId, initialTitle, initialMinutes, initialBlocks, initialStatus, initLesson]);

  const flushSave = useCallback(async (force = false): Promise<boolean> => {
    return flusherRef.current ? flusherRef.current(force) : true;
  }, []);

  useEffect(() => {
    if (saveStatus !== 'dirty') return;
    const timer = window.setTimeout(() => {
      void flushSave(false);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [saveStatus, title, minutes, blocks, flushSave]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void flushSave(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flushSave]);

  const handleTogglePreview = async () => {
    if (!preview) {
      await flushSave(false);
    }
    setPreview((v) => !v);
  };

  const handleDone = async () => {
    const ok = await flushSave(false);
    if (!ok) return;
    if (demoMode) {
      toast.success('Demo lesson saved.');
      router.push('/demo/course-player');
      return;
    }
    router.push(`/w/${workspaceSlug}/courses/${courseId}`);
  };

  const handlePublish = async () => {
    setPublishing(true);
    try {
      const savedOk = await flushSave(false);
      if (!savedOk) return;
      if (demoMode) {
        setStatus('published');
        toast.success('Demo lesson published locally.');
        return;
      }
      const res = await publishLessonAction({ workspaceSlug, courseId, unitId });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      setStatus('published');
      toast.success('Lesson published.');
    } finally {
      setPublishing(false);
    }
  };

  const courseBackHref = demoMode ? '/demo/course-player' : `/w/${workspaceSlug}/courses/${courseId}`;

  return (
    <div className="mx-auto max-w-[1500px] space-y-5 bg-[radial-gradient(circle_at_85%_0%,oklch(0.962_0.021_292_/_0.75),transparent_28rem)] px-4 py-5 sm:px-6">
      <header className="rounded-[1.45rem] border border-border bg-surface p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-muted-ink">
              <Link href={courseBackHref} className="hover:text-primary hover:underline">
                Courses
              </Link>
              <span aria-hidden="true">/</span>
              <span>Edit</span>
              <span aria-hidden="true">/</span>
              <span className="truncate font-bold text-foreground">{courseTitle}</span>
            </nav>
            <div className="mt-1 flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-xl font-black text-foreground sm:text-2xl">
                Curriculum Lesson
              </h1>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider ${
                  status === 'published'
                    ? 'bg-emerald-500/15 text-emerald-700'
                    : 'bg-accent-lavender text-primary'
                }`}
              >
                {status}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SaveStatusPill saveStatus={saveStatus} onSaveClick={() => void flushSave(true)} />
            <button
              type="button"
              onClick={() => void handleTogglePreview()}
              className={`inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-xs font-bold transition ${
                preview
                  ? 'border border-border bg-surface text-foreground'
                  : 'bg-[#22192f] text-white hover:opacity-95'
              }`}
            >
              <EyeIcon className="size-4" />
              {preview ? 'Back to Edit' : 'Preview'}
            </button>
            <button
              type="button"
              onClick={() => void handleDone()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-surface px-4 text-xs font-bold text-foreground hover:border-primary"
            >
              <CheckIcon weight="bold" className="size-3.5" />
              Done
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-background/70 p-3">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Lesson title"
            placeholder="Lesson title"
            className="min-h-10 min-w-[220px] flex-1 bg-transparent px-2 font-display text-lg font-bold text-foreground outline-none sm:text-xl"
          />
          <button
            type="button"
            disabled={publishing}
            onClick={() => void handlePublish()}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-black text-primary-foreground shadow-xs hover:opacity-95 disabled:opacity-50"
          >
            <RocketLaunchIcon className="size-4" />
            {publishing ? 'Publishing…' : status === 'published' ? 'Republish' : 'Publish'}
          </button>
        </div>
      </header>

      {preview ? (
        <section className="overflow-hidden rounded-[1.65rem] border border-border bg-surface shadow-[0_18px_42px_oklch(0.268_0.055_308_/_0.06)]">
          <BlockCanvasRenderer key={`${unitId}-${blocks.length}`} blocks={blocks} title={title} />
        </section>
      ) : (
        <DragDropProvider
          sensors={SENSORS}
          onDragStart={(event) => {
            const sourceData = event.operation.source?.data as
              | { source?: 'palette' | 'canvas'; blockType?: LessonBlockType }
              | undefined;
            if (sourceData?.blockType) {
              setActiveDrag({
                source: sourceData.source ?? 'canvas',
                blockType: sourceData.blockType,
              });
            }
          }}
          onDragEnd={(event) => {
            setActiveDrag(null);
            if (event.canceled) return;
            const { source, target } = event.operation;
            if (!source) return;

            const sourceData = source.data as
              | { source?: 'palette' | 'canvas'; blockType?: LessonBlockType }
              | undefined;

            if (sourceData?.source === 'palette' && sourceData.blockType) {
              if (!target) return;
              let insertIdx: number | null = null;
              if (target.id === 'empty-canvas') {
                insertIdx = 0;
              } else if (typeof target.id === 'string' && target.id.startsWith('dropzone:')) {
                const parsed = Number(target.id.slice('dropzone:'.length));
                if (Number.isInteger(parsed)) insertIdx = parsed;
              } else if (isSortable(target)) {
                insertIdx = target.index;
              }
              if (insertIdx === null) return;
              insertBlockAt(sourceData.blockType, insertIdx);
              return;
            }

            if (isSortableOperation(event.operation)) {
              const fromIdx = event.operation.source?.initialIndex;
              const toIdx = event.operation.target?.index;
              if (typeof fromIdx === 'number' && typeof toIdx === 'number') {
                reorderBlocks(fromIdx, toIdx);
              }
              return;
            }

            if (isSortable(source) && typeof target?.id === 'string' && target.id.startsWith('dropzone:')) {
              const slot = Number(target.id.slice('dropzone:'.length));
              if (Number.isInteger(slot)) {
                const fromIdx = source.initialIndex;
                const nextIdx = fromIdx < slot ? slot - 1 : slot;
                reorderBlocks(fromIdx, Math.max(0, Math.min(blocks.length - 1, nextIdx)));
              }
            }
          }}
        >
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
            <BlockEditorCanvas
              blocks={blocks}
              minutes={minutes}
              canUndo={historyLength > 0}
              isDraggingFromPalette={activeDrag?.source === 'palette'}
              workspaceSlug={workspaceSlug}
              courseId={courseId}
              courseTitle={courseTitle}
              lessonTitle={title}
              demoMode={demoMode}
              onMinutesChange={setMinutes}
              onUndo={undo}
              onUpdateBlock={updateBlock}
              onReorderBlocks={reorderBlocks}
              onDuplicateBlock={duplicateBlock}
              onRemoveBlock={removeBlock}
            />

            <ContentBlockPalette
              onInsertBlock={(blockType) => insertBlockAt(blockType, blocks.length)}
              mobileOpen={mobilePaletteOpen}
              onMobileOpenChange={setMobilePaletteOpen}
            />
          </div>

          <DragOverlay dropAnimation={null}>
            {activeDrag ? (
              <div className="flex rotate-2 items-center gap-3 rounded-2xl bg-[#6f33f0] px-4 py-3 text-white shadow-2xl ring-4 ring-[#6f33f0]/25">
                <AppIcon icon={BLOCK_VISUAL[activeDrag.blockType].icon} className="size-8 shrink-0" />
                <div>
                  <p className="text-xs font-black uppercase tracking-wider">
                    {getBlockLabel(activeDrag.blockType)}
                  </p>
                  <p className="text-[11px] text-white/80">
                    {activeDrag.source === 'palette' ? 'Drop onto canvas' : 'Moving block'}
                  </p>
                </div>
              </div>
            ) : null}
          </DragOverlay>
        </DragDropProvider>
      )}
    </div>
  );
}
