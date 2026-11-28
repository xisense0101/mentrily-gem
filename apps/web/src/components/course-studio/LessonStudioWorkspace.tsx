'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DragDropProvider, DragOverlay, KeyboardSensor, PointerSensor } from '@dnd-kit/react';
import { isSortable, isSortableOperation } from '@dnd-kit/react/sortable';
import {
  UnitDraftPayloadSchema,
  getResponseBlock,
  isResponseBlockType,
  type LessonBlock,
  type LessonBlockType,
} from '@mentrily/contracts';
import { CheckIcon } from '@phosphor-icons/react/dist/ssr/Check';
import { CloudCheckIcon } from '@phosphor-icons/react/dist/ssr/CloudCheck';
import { EyeIcon } from '@phosphor-icons/react/dist/ssr/Eye';
import { FloppyDiskIcon } from '@phosphor-icons/react/dist/ssr/FloppyDisk';
import { RocketLaunchIcon } from '@phosphor-icons/react/dist/ssr/RocketLaunch';
import { SparkleIcon } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/ssr/WarningCircle';
import { toast } from 'sonner';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import {
  publishLessonAction,
  saveLessonDraftAction,
} from '@/app/w/[slug]/courses/[courseId]/lessons/[unitId]/actions';
import { BlockCanvasRenderer } from '@/components/course-player/BlockCanvasRenderer';
import { AppIcon } from '@/components/icons/AppIcon';
import { PluginSlotRenderer, type PluginSlotSummary } from '@/components/plugins/PluginSlotRenderer';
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
  organizationId?: string;
  courseId: string;
  courseTitle?: string;
  unitId: string;
  initialTitle: string;
  initialMinutes: number;
  initialBlocks: LessonBlock[];
  initialStatus?: 'draft' | 'published';
  demoMode?: boolean;
  plugins?: PluginSlotSummary[];
  userRole?: string;
  curriculum?: Array<{
    id: string;
    title: string;
    units: Array<{ id: string; title: string; status: 'draft' | 'published' }>;
  }>;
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
  organizationId,
  courseId,
  courseTitle = 'Course Curriculum',
  unitId,
  initialTitle,
  initialMinutes,
  initialBlocks,
  initialStatus = 'draft',
  demoMode = false,
  plugins,
  userRole = 'instructor',
  curriculum = [],
}: LessonStudioWorkspaceProps) {
  const router = useRouter();
  const [preview, setPreview] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [generatingAiUnit, setGeneratingAiUnit] = useState(false);
  const initialResponseType = getResponseBlock(initialBlocks)?.type;
  const [aiUnitKind, setAiUnitKind] = useState<'code' | 'quiz' | 'open_ended' | 'notebook'>(
    initialResponseType === 'quiz' ||
      initialResponseType === 'open_ended' ||
      initialResponseType === 'notebook' ||
      initialResponseType === 'code'
      ? initialResponseType
      : 'code',
  );
  const [aiLanguage, setAiLanguage] = useState<'python' | 'javascript' | 'typescript'>('python');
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
  const replaceResponseBlock = useLessonStudioStore((s) => s.replaceResponseBlock);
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

  const applyGeneratedBlocks = (nextBlocks: LessonBlock[]) => {
    const store = useLessonStudioStore.getState() as ReturnType<typeof useLessonStudioStore.getState> & {
      replaceBlocks?: (next: LessonBlock[]) => void;
    };
    if (typeof store.replaceBlocks === 'function') {
      store.replaceBlocks(nextBlocks);
      return;
    }
    const clone = (item: LessonBlock) =>
      typeof globalThis.structuredClone === 'function'
        ? globalThis.structuredClone(item)
        : (JSON.parse(JSON.stringify(item)) as LessonBlock);
    useLessonStudioStore.setState((state) => ({
      blocks: nextBlocks.map(clone),
      history: [
        ...state.history.slice(-29),
        {
          blocks: state.blocks.map(clone),
          title: state.title,
          minutes: state.minutes,
        },
      ],
      lastEditMeta: null,
      saveGeneration: state.saveGeneration + 1,
      saveStatus: 'dirty',
    }));
  };

  const handleGenerateWithAi = async () => {
    setGeneratingAiUnit(true);
    try {
      const resolvedTitle = title.trim() || initialTitle.trim() || 'Interactive Unit';
      const resolvedTopic = courseTitle.trim() || resolvedTitle;
      const res = await authorizedApiFetch('/v1/ai/course-unit-blocks', {
        method: 'POST',
        body: JSON.stringify({
          ...(organizationId ? { organizationId } : {}),
          unitTitle: resolvedTitle,
          unitKind: aiUnitKind,
          topic: resolvedTopic,
          ...(aiUnitKind === 'code' ? { language: aiLanguage } : {}),
        }),
      });
      if (!res.ok) {
        let message = `AI unit generation failed (HTTP ${res.status})`;
        try {
          const errBody = (await res.json()) as { message?: string | string[] };
          if (Array.isArray(errBody.message)) {
            message = errBody.message.join(', ');
          } else if (typeof errBody.message === 'string' && errBody.message.trim()) {
            message = errBody.message;
          }
        } catch {
          // Use default HTTP status error message
        }
        throw new Error(message);
      }

      const data = (await res.json()) as { engine?: string; blocks?: unknown };
      const parsed = UnitDraftPayloadSchema.safeParse({ blocks: data.blocks });
      if (!parsed.success || parsed.data.blocks.length === 0) {
        throw new Error('AI returned invalid unit blocks.');
      }

      applyGeneratedBlocks(parsed.data.blocks);
      toast.success(`Generated ${parsed.data.blocks.length} unit blocks via ${data.engine ?? 'AI'}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to generate unit blocks with AI.');
    } finally {
      setGeneratingAiUnit(false);
    }
  };

  const courseBackHref = demoMode ? '/demo/course-player' : `/w/${workspaceSlug}/courses/${courseId}`;
  const responseBlock = getResponseBlock(blocks);

  const addBlock = (blockType: LessonBlockType, index = blocks.length) => {
    if (!isResponseBlockType(blockType) || !responseBlock) {
      insertBlockAt(blockType, index);
      return;
    }
    if (responseBlock.type === blockType) {
      toast.info(`This unit already uses ${getBlockLabel(blockType)} as its response workspace.`);
      return;
    }
    const shouldReplace = window.confirm(
      `This unit can have one response workspace. Replace ${getBlockLabel(responseBlock.type)} with ${getBlockLabel(blockType)}?`,
    );
    if (shouldReplace) {
      replaceResponseBlock(blockType);
      toast.success(`Response workspace changed to ${getBlockLabel(blockType)}.`);
    }
  };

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
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="AI unit kind"
              value={aiUnitKind}
              onChange={(e) => setAiUnitKind(e.target.value as 'code' | 'quiz' | 'open_ended' | 'notebook')}
              disabled={generatingAiUnit}
              className="min-h-10 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-foreground outline-none focus:border-primary disabled:opacity-50"
            >
              <option value="code">Code Challenge</option>
              <option value="quiz">Multi-select Quiz</option>
              <option value="open_ended">Open-Ended Rubric</option>
              <option value="notebook">Python Notebook</option>
            </select>
            {aiUnitKind === 'code' && (
              <select
                aria-label="AI coding language"
                value={aiLanguage}
                onChange={(e) => setAiLanguage(e.target.value as 'python' | 'javascript' | 'typescript')}
                disabled={generatingAiUnit}
                className="min-h-10 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-foreground outline-none focus:border-primary disabled:opacity-50"
              >
                <option value="python">Python</option>
                <option value="javascript">JavaScript</option>
                <option value="typescript">TypeScript</option>
              </select>
            )}
            <button
              type="button"
              disabled={generatingAiUnit}
              onClick={() => void handleGenerateWithAi()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-primary/30 bg-accent-lavender px-3.5 text-xs font-black text-primary shadow-xs transition hover:bg-primary/15 disabled:opacity-50"
            >
              <SparkleIcon weight="fill" className="size-4" />
              {generatingAiUnit ? 'Generating…' : 'Generate Unit with AI'}
            </button>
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
              addBlock(sourceData.blockType, insertIdx);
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
          <div className={`grid gap-5 ${curriculum.length > 0 ? 'xl:grid-cols-[250px_minmax(0,1fr)_340px]' : 'xl:grid-cols-[minmax(0,1fr)_360px]'}`}>
            {curriculum.length > 0 && (
              <aside className="h-fit rounded-[1.65rem] border border-border bg-surface p-3 shadow-[0_18px_42px_oklch(0.268_0.055_308_/_0.06)] xl:sticky xl:top-5">
                <div className="border-b border-border px-2 pb-3">
                  <p className="text-[10px] font-black uppercase tracking-[.14em] text-primary">Curriculum</p>
                  <h2 className="mt-1 font-display text-base font-black text-foreground">Sections &amp; units</h2>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-ink">Move between units without leaving the authoring workflow.</p>
                </div>
                <nav className="mt-3 max-h-[calc(100vh-12rem)] space-y-4 overflow-y-auto" aria-label="Course curriculum editor">
                  {curriculum.map((section, sectionIndex) => (
                    <section key={section.id}>
                      <h3 className="px-2 text-[10px] font-black uppercase tracking-[.12em] text-muted-ink">
                        {sectionIndex + 1}. {section.title}
                      </h3>
                      <div className="mt-1.5 space-y-1">
                        {section.units.map((unit, unitIndex) => {
                          const active = unit.id === unitId;
                          return (
                            <Link
                              key={unit.id}
                              href={demoMode ? '/demo/course-studio' : `/w/${workspaceSlug}/courses/${courseId}/lessons/${unit.id}`}
                              aria-current={active ? 'page' : undefined}
                              className={`flex items-center gap-2 rounded-xl px-2.5 py-2.5 text-xs transition ${active ? 'bg-[#22192f] font-bold text-white shadow-sm' : 'text-muted-ink hover:bg-surface-muted hover:text-foreground'}`}
                            >
                              <span className={`grid size-6 shrink-0 place-items-center rounded-lg text-[10px] font-black ${active ? 'bg-white/15 text-white' : 'bg-accent-lavender text-primary'}`}>
                                {unitIndex + 1}
                              </span>
                              <span className="min-w-0 flex-1 truncate">{unit.title}</span>
                              <span className={`size-1.5 shrink-0 rounded-full ${unit.status === 'published' ? 'bg-emerald-500' : 'bg-amber-400'}`} aria-label={unit.status} />
                            </Link>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </nav>
              </aside>
            )}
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

            <div className="space-y-4">
              <ContentBlockPalette
                onInsertBlock={(blockType) => addBlock(blockType)}
                activeResponseType={responseBlock?.type}
                mobileOpen={mobilePaletteOpen}
                onMobileOpenChange={setMobilePaletteOpen}
              />
              <PluginSlotRenderer
                slot="creator.unit.inspector"
                plugins={plugins}
                workspaceSlug={workspaceSlug}
                organizationId={organizationId}
                courseId={courseId}
                unitId={unitId}
                userRole={userRole}
                skipFetch={demoMode}
              />
            </div>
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
