'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { DragDropProvider } from '@dnd-kit/react';
import { isSortable, useSortable } from '@dnd-kit/react/sortable';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { ReactFlow, Background, Controls, type Edge, type Node } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  CourseCategorySchema,
  type CourseBlueprint,
  type LessonContentDraft,
} from '@mentrily/contracts';
import { CloudArrowUpIcon } from '@phosphor-icons/react/dist/ssr/CloudArrowUp';
import { DotsSixVerticalIcon } from '@phosphor-icons/react/dist/ssr/DotsSixVertical';
import { GitBranchIcon } from '@phosphor-icons/react/dist/ssr/GitBranch';
import { LockKeyIcon } from '@phosphor-icons/react/dist/ssr/LockKey';
import { LockKeyOpenIcon } from '@phosphor-icons/react/dist/ssr/LockKeyOpen';
import { SparkleIcon } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { TreeStructureIcon } from '@phosphor-icons/react/dist/ssr/TreeStructure';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/ssr/WarningCircle';
import { AppIcon } from '@/components/icons/AppIcon';
import { saveAiBlueprintAction } from '@/app/w/[slug]/builder/actions';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

const DRAFT_STORAGE_PREFIX = 'mentrily_builder_draft_v2';
const DEFAULT_TOPIC = 'Zero-Trust Cloud Security';
const DEFAULT_CATEGORY: CourseCategory = 'cybersecurity';
const DEFAULT_STYLE: PedagogicalStyle = 'deep_bootcamp';
const DEFAULT_MODULE_COUNT = 3;
const DEFAULT_TARGET_AUDIENCE = 'Practitioners';

type CourseCategory = CourseBlueprint['category'];
type PedagogicalStyle = CourseBlueprint['pedagogicalStyle'];
type BlueprintModule = CourseBlueprint['modules'][number] & { id: string; locked?: boolean };

const CATEGORY_OPTIONS: ReadonlyArray<{ value: CourseCategory; label: string }> = [
  { value: 'cybersecurity', label: 'Cybersecurity (E2B / Kata)' },
  { value: 'ai_ml', label: 'AI & ML (JupyterLite / Modal GPU)' },
  { value: 'software', label: 'Software Engineering (OnlineCompiler / WebContainer)' },
  { value: 'data_science', label: 'Data Science (JupyterLite / Python)' },
  { value: 'cloud_devops', label: 'Cloud & DevOps (E2B / Container)' },
  { value: 'general', label: 'General Curriculum' },
];

const VALID_STYLES = new Set<PedagogicalStyle>(['deep_bootcamp', 'micro_learning', 'socratic_workshop']);

function getDraftStorageKey(workspaceSlug?: string): string {
  return `${DRAFT_STORAGE_PREFIX}:${workspaceSlug?.trim() || 'default'}`;
}

async function extractApiErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as {
      message?: string | string[];
      error?: string;
      issues?: Array<{ path?: string; message?: string }>;
    };
    const issueText = Array.isArray(body.issues)
      ? body.issues
          .map((i) => [i.path, i.message].filter(Boolean).join(': '))
          .filter(Boolean)
          .join('; ')
      : '';
    if (issueText) return `${fallback} (${issueText})`;
    if (Array.isArray(body.message) && body.message.length > 0) {
      return `${fallback} (${body.message.join('; ')})`;
    }
    if (typeof body.message === 'string' && body.message.trim()) {
      return body.message;
    }
    if (typeof body.error === 'string' && body.error.trim()) {
      return body.error;
    }
  } catch {
    // Ignore non-JSON error responses
  }
  return `${fallback} (HTTP ${res.status})`;
}

function buildDefaultNotesHtml(mod: BlueprintModule): string {
  const unitList = mod.units.map((u) => `<li><strong>${u.kind}</strong>: ${u.title} (${u.estimatedMinutes}m)</li>`).join('');
  return `<h3>${mod.title}</h3><p>${mod.summary}</p><ul>${unitList}</ul>`;
}

const INITIAL_MODULES: BlueprintModule[] = [
  {
    id: 'mod-1',
    title: 'Module 1: Threat Modeling & Network Triage',
    summary: 'Inspect packet anomalies inside an isolated Firecracker VM.',
    locked: true,
    units: [
      {
        title: 'TCP/TLS Handshake SVG Whiteboard',
        kind: 'WHITEBOARD',
        objective: 'Trace handshake anomalies step-by-step.',
        estimatedMinutes: 10,
        recommendedRuntime: 'none',
      },
      {
        title: 'tcpdump Live Capture Lab',
        kind: 'CYBER_LAB',
        objective: 'Isolate beacon traffic in E2B microVM.',
        estimatedMinutes: 25,
        recommendedRuntime: 'e2b',
      },
    ],
  },
  {
    id: 'mod-2',
    title: 'Module 2: Automated Python Log Detection',
    summary: 'Write anomaly parsers tested via OnlineCompiler Pytest suite.',
    locked: false,
    units: [
      {
        title: 'Parser Challenge (Pytest Suite)',
        kind: 'CODE',
        objective: 'Pass 8/8 edge cases against real timestamps.',
        estimatedMinutes: 20,
        recommendedRuntime: 'onlinecompiler',
      },
    ],
  },
];

function SortableModuleRow({
  mod,
  index,
  selected,
  onSelect,
  onToggleLock,
}: {
  mod: BlueprintModule;
  index: number;
  selected: boolean;
  onSelect: () => void;
  onToggleLock: () => void;
}) {
  const { ref, handleRef } = useSortable({ id: mod.id, index });

  return (
    <div
      ref={ref}
      className={`rounded-xl border p-3 transition ${
        selected ? 'border-primary bg-accent-lavender/70' : 'border-border bg-background'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          ref={handleRef}
          aria-label={`Reorder ${mod.title}`}
          className="mt-0.5 grid size-6 shrink-0 cursor-grab place-items-center rounded text-muted-ink hover:bg-surface-muted active:cursor-grabbing"
        >
          <DotsSixVerticalIcon weight="bold" className="size-4" />
        </button>
        <button type="button" onClick={onSelect} className="flex-1 text-left">
          <div className="text-xs font-bold">{mod.title}</div>
          <div className="mt-0.5 text-[11px] text-muted-ink">{mod.units.length} interactive units</div>
        </button>
        <button
          type="button"
          onClick={onToggleLock}
          aria-label={mod.locked ? 'Unlock module' : 'Lock module against regeneration'}
          className="grid size-7 place-items-center rounded-lg hover:bg-surface-muted"
        >
          {mod.locked ? (
            <LockKeyIcon weight="duotone" className="size-4 text-primary" />
          ) : (
            <LockKeyOpenIcon weight="duotone" className="size-4 text-muted-ink" />
          )}
        </button>
      </div>
    </div>
  );
}

export function AiCourseBuilderWorkspace({
  workspaceSlug,
  organizationId,
  isLiveWorkspace = false,
}: {
  workspaceSlug?: string;
  organizationId?: string;
  isLiveWorkspace?: boolean;
}) {
  const router = useRouter();
  const draftStorageKey = getDraftStorageKey(workspaceSlug);
  const [topic, setTopic] = useState(DEFAULT_TOPIC);
  const [category, setCategory] = useState<CourseCategory>(DEFAULT_CATEGORY);
  const [style, setStyle] = useState<PedagogicalStyle>(DEFAULT_STYLE);
  const [moduleCount, setModuleCount] = useState(DEFAULT_MODULE_COUNT);
  const [targetAudience, setTargetAudience] = useState(DEFAULT_TARGET_AUDIENCE);
  const [modules, setModules] = useState<BlueprintModule[]>(INITIAL_MODULES);
  const [selectedId, setSelectedId] = useState(INITIAL_MODULES[0]!.id);
  const [notesById, setNotesById] = useState<Record<string, string>>(() =>
    Object.fromEntries(INITIAL_MODULES.map((m) => [m.id, buildDefaultNotesHtml(m)])),
  );
  const [viewMode, setViewMode] = useState<'outline' | 'mindmap'>('outline');
  const [lessonById, setLessonById] = useState<Record<string, LessonContentDraft>>({});
  const [selectedQuizChoice, setSelectedQuizChoice] = useState<Record<string, number>>({});
  const [generatingOutline, setGeneratingOutline] = useState(false);
  const [synthesizing, setSynthesizing] = useState(false);
  const [savingBlueprint, setSavingBlueprint] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const hydratedRef = useRef(false);

  // Restore draft strictly post-mount to guarantee SSR and initial hydration HTML match cleanly.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(draftStorageKey);
      if (raw) {
        const saved = JSON.parse(raw) as {
          topic?: unknown;
          category?: unknown;
          style?: unknown;
          moduleCount?: unknown;
          targetAudience?: unknown;
          modules?: BlueprintModule[];
          notesById?: Record<string, string>;
          lessonById?: Record<string, LessonContentDraft>;
        };
        if (typeof saved.topic === 'string' && saved.topic.trim()) setTopic(saved.topic);
        const parsedCat = CourseCategorySchema.safeParse(saved.category);
        if (parsedCat.success) setCategory(parsedCat.data);
        if (typeof saved.style === 'string' && VALID_STYLES.has(saved.style as PedagogicalStyle)) {
          setStyle(saved.style as PedagogicalStyle);
        }
        if (
          typeof saved.moduleCount === 'number' &&
          Number.isInteger(saved.moduleCount) &&
          saved.moduleCount >= 2 &&
          saved.moduleCount <= 6
        ) {
          setModuleCount(saved.moduleCount);
        }
        if (typeof saved.targetAudience === 'string' && saved.targetAudience.trim()) {
          setTargetAudience(saved.targetAudience);
        }
        if (Array.isArray(saved.modules) && saved.modules.length > 0) {
          setModules(saved.modules);
          setSelectedId(saved.modules[0]!.id);
        }
        if (saved.notesById) setNotesById(saved.notesById);
        if (saved.lessonById) setLessonById(saved.lessonById);
      }
    } catch {
      // Ignore malformed browser drafts cleanly
    } finally {
      hydratedRef.current = true;
    }
  }, [draftStorageKey]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      window.localStorage.setItem(
        draftStorageKey,
        JSON.stringify({
          topic,
          category,
          style,
          moduleCount,
          targetAudience,
          modules,
          notesById,
          lessonById,
        }),
      );
    } catch {
      // Ignore storage quota limits cleanly
    }
  }, [draftStorageKey, topic, category, style, moduleCount, targetAudience, modules, notesById, lessonById]);

  // Critical Next 16 + TipTap v3 rule: immediatelyRender: false avoids SSR hydration mismatch.
  const editor = useEditor({
    extensions: [StarterKit],
    immediatelyRender: false,
    content: notesById[INITIAL_MODULES[0]!.id] ?? '',
    onUpdate: ({ editor: activeEditor }) => {
      const id = selectedIdRef.current;
      const html = activeEditor.getHTML();
      setNotesById((prev) => (prev[id] === html ? prev : { ...prev, [id]: html }));
    },
  });

  useEffect(() => {
    if (!editor) return;
    const mod = modules.find((m) => m.id === selectedId) ?? modules[0];
    if (!mod) return;
    const desired = notesById[mod.id] ?? buildDefaultNotesHtml(mod);
    if (editor.getHTML() !== desired) {
      editor.commands.setContent(desired, { emitUpdate: false });
    }
  }, [editor, modules, notesById, selectedId]);

  const generateOutline = async () => {
    setApiError(null);
    setGeneratingOutline(true);
    try {
      const res = await authorizedApiFetch('/v1/ai/course-blueprint', {
        method: 'POST',
        body: JSON.stringify({
          ...(organizationId ? { organizationId } : {}),
          topic,
          category,
          pedagogicalStyle: style,
          targetAudience,
          moduleCount,
        }),
      });
      if (!res.ok) {
        throw new Error(await extractApiErrorMessage(res, 'Could not generate course outline'));
      }
      const data = (await res.json()) as { engine: string; blueprint: CourseBlueprint };
      startTransition(() => {
        const nextMods = data.blueprint.modules.map((m, idx) => ({
          ...m,
          id: `gen-${Date.now()}-${idx}`,
          locked: false,
        }));
        setModules((prev) => [...prev.filter((m) => m.locked), ...nextMods]);
        if (nextMods[0]) setSelectedId(nextMods[0].id);
      });
      toast.success(`Paused outline generated via ${data.engine}. Review & lock modules before building lessons.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to reach AI outline generator.';
      setApiError(message);
      toast.error(message);
    } finally {
      setGeneratingOutline(false);
    }
  };

  const synthesizeLesson = async () => {
    const mod = modules.find((m) => m.id === selectedId) ?? modules[0];
    if (!mod) return;
    setApiError(null);
    setSynthesizing(true);
    try {
      const res = await authorizedApiFetch('/v1/ai/course-lesson', {
        method: 'POST',
        body: JSON.stringify({
          ...(organizationId ? { organizationId } : {}),
          topic,
          category,
          moduleTitle: mod.title,
          moduleSummary: mod.summary,
        }),
      });
      if (!res.ok) {
        throw new Error(await extractApiErrorMessage(res, 'Could not synthesize module lesson'));
      }
      const data = (await res.json()) as { engine: string; lesson: LessonContentDraft };
      setNotesById((prev) => ({ ...prev, [mod.id]: data.lesson.html }));
      setLessonById((prev) => ({ ...prev, [mod.id]: data.lesson }));
      editor?.commands.setContent(data.lesson.html, { emitUpdate: false });
      toast.success(`Synthesized lesson, checkpoint quiz & starter code via ${data.engine}.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to reach AI lesson synthesizer.';
      setApiError(message);
      toast.error(message);
    } finally {
      setSynthesizing(false);
    }
  };

  const saveBlueprintToWorkspace = async () => {
    if (!isLiveWorkspace || !workspaceSlug) return;
    setApiError(null);
    setSavingBlueprint(true);
    try {
      const res = await saveAiBlueprintAction({
        workspaceSlug,
        title: topic,
        category,
        modules: modules.map((mod) => ({
          title: mod.title,
          summary: mod.summary,
          lessonHtml: notesById[mod.id],
          quizQuestion: lessonById[mod.id]?.quizQuestion,
          quizChoices: lessonById[mod.id]?.quizChoices,
          correctChoiceIndex: lessonById[mod.id]?.correctChoiceIndex,
          starterCode: lessonById[mod.id]?.starterCode,
          language: lessonById[mod.id]?.language,
          units: mod.units.map((u) => ({
            title: u.title,
            kind: u.kind,
            objective: u.objective,
            estimatedMinutes: u.estimatedMinutes,
            recommendedRuntime: u.recommendedRuntime,
          })),
        })),
      });
      if (res.error || !res.courseId) {
        const message = res.error ?? 'Could not save blueprint.';
        setApiError(message);
        toast.error(message);
        return;
      }
      toast.success('Saved AI blueprint modules & units into workspace Postgres.');
      router.push(`/w/${workspaceSlug}/courses/${res.courseId}`);
    } finally {
      setSavingBlueprint(false);
    }
  };

  const resetDraft = () => {
    setTopic(DEFAULT_TOPIC);
    setCategory(DEFAULT_CATEGORY);
    setStyle(DEFAULT_STYLE);
    setModuleCount(DEFAULT_MODULE_COUNT);
    setTargetAudience(DEFAULT_TARGET_AUDIENCE);
    setModules(INITIAL_MODULES);
    setSelectedId(INITIAL_MODULES[0]!.id);
    const defaults = Object.fromEntries(INITIAL_MODULES.map((m) => [m.id, buildDefaultNotesHtml(m)]));
    setNotesById(defaults);
    setLessonById({});
    setSelectedQuizChoice({});
    setApiError(null);
    window.localStorage.removeItem(draftStorageKey);
    editor?.commands.setContent(defaults[INITIAL_MODULES[0]!.id] ?? '', { emitUpdate: false });
    toast.success('Reset course draft to clean baseline.');
  };

  const flowNodes: Node[] = modules.map((m, idx) => ({
    id: m.id,
    position: { x: 40 + idx * 270, y: idx % 2 === 0 ? 40 : 140 },
    data: { label: `${m.title} (${m.units.length} units)` },
    selected: m.id === selectedId,
    style:
      m.id === selectedId
        ? { borderColor: '#5b3cc4', borderWidth: 2, background: '#f3edff' }
        : undefined,
  }));

  const flowEdges: Edge[] = modules.slice(1).map((m, idx) => ({
    id: `e-${modules[idx]!.id}-${m.id}`,
    source: modules[idx]!.id,
    target: m.id,
    animated: true,
  }));

  const selectedModule = modules.find((m) => m.id === selectedId) ?? modules[0];

  return (
    <div className="space-y-6">
      {apiError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent-warm/40 bg-accent-peach/80 px-4 py-3 text-xs text-foreground shadow-xs"
        >
          <div className="flex items-center gap-2 font-semibold">
            <WarningCircleIcon weight="duotone" className="size-4 shrink-0 text-accent-warm" />
            <span>{apiError}</span>
          </div>
          <button
            type="button"
            onClick={() => setApiError(null)}
            className="rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] font-bold hover:bg-surface-muted"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 3-Click Intent Capture Bar */}
      <section className="glass-card p-5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <label htmlFor="builder-topic" className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">
              1. Course Topic
            </label>
            <input
              id="builder-topic"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="builder-category" className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">
              2. Domain Track
            </label>
            <select
              id="builder-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as CourseCategory)}
              className="mt-1 block rounded-xl border border-border bg-background px-3 py-2 text-sm"
            >
              {CATEGORY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="builder-style" className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">
              3. Format
            </label>
            <select
              id="builder-style"
              value={style}
              onChange={(e) => setStyle(e.target.value as PedagogicalStyle)}
              className="mt-1 block rounded-xl border border-border bg-background px-3 py-2 text-sm"
            >
              <option value="deep_bootcamp">Deep Bootcamp</option>
              <option value="micro_learning">Micro-Learning</option>
              <option value="socratic_workshop">Socratic Workshop</option>
            </select>
          </div>
          <div className="w-28">
            <label htmlFor="builder-module-count" className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">
              Modules
            </label>
            <select
              id="builder-module-count"
              value={moduleCount}
              onChange={(e) => setModuleCount(Number.parseInt(e.target.value, 10))}
              className="mt-1 block w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            >
              {[2, 3, 4, 5, 6].map((count) => (
                <option key={count} value={count}>
                  {count} modules
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-[160px] flex-1 sm:max-w-[220px]">
            <label htmlFor="builder-audience" className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">
              Target Audience
            </label>
            <input
              id="builder-audience"
              value={targetAudience}
              maxLength={120}
              onChange={(e) => setTargetAudience(e.target.value)}
              placeholder="e.g. Practitioners"
              className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
          </div>
          <button
            type="button"
            onClick={generateOutline}
            disabled={generatingOutline || isPending}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-xs disabled:opacity-60"
          >
            <SparkleIcon weight="duotone" className="size-4" />
            {generatingOutline || isPending ? 'Generating...' : 'Generate Paused Outline'}
          </button>
        </div>
      </section>

      {/* Tri-Pane Studio: Outline / @xyflow Mindmap + TipTap v3 Canvas */}
      <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
        <section className="glass-card p-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-ink">Curriculum Tree</span>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setViewMode('outline')}
                className={`rounded-lg p-1.5 ${viewMode === 'outline' ? 'bg-accent-lavender text-primary' : 'text-muted-ink'}`}
              >
                <TreeStructureIcon weight="duotone" className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('mindmap')}
                className={`rounded-lg p-1.5 ${viewMode === 'mindmap' ? 'bg-accent-lavender text-primary' : 'text-muted-ink'}`}
              >
                <GitBranchIcon weight="duotone" className="size-4" />
              </button>
            </div>
          </div>

          {viewMode === 'outline' ? (
            <div className="mt-3 space-y-2.5">
              <DragDropProvider
                onDragEnd={(event) => {
                  if (event.canceled) return;
                  const { source } = event.operation;
                  if (!isSortable(source) || source.initialIndex === source.index) return;
                  setModules((items) => {
                    if (
                      source.initialIndex < 0 ||
                      source.index < 0 ||
                      source.initialIndex >= items.length ||
                      source.index >= items.length
                    ) {
                      return items;
                    }
                    const copy = [...items];
                    const [moved] = copy.splice(source.initialIndex, 1);
                    if (moved) copy.splice(source.index, 0, moved);
                    return copy;
                  });
                }}
              >
                {modules.map((mod, idx) => (
                  <SortableModuleRow
                    key={mod.id}
                    mod={mod}
                    index={idx}
                    selected={mod.id === selectedId}
                    onSelect={() => setSelectedId(mod.id)}
                    onToggleLock={() =>
                      setModules((prev) => prev.map((m) => (m.id === mod.id ? { ...m, locked: !m.locked } : m)))
                    }
                  />
                ))}
              </DragDropProvider>
            </div>
          ) : (
            <div className="mt-3 h-[340px] w-full overflow-hidden rounded-xl border border-border">
              <ReactFlow
                nodes={flowNodes}
                edges={flowEdges}
                nodesDraggable={false}
                onNodeClick={(_event, node) => setSelectedId(node.id)}
                fitView
              >
                <Background />
                <Controls />
              </ReactFlow>
            </div>
          )}
        </section>

        <section className="glass-card p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-accent-warm">
                TipTap v3 Block Editor · Pause Gate Active
              </span>
              <h2 className="font-display text-xl font-medium">{selectedModule?.title}</h2>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {selectedModule?.units.map((u) => (
                <span key={u.title} className="rounded-full bg-accent-sage px-2.5 py-1 text-[11px] font-semibold">
                  {u.kind} · {u.recommendedRuntime}
                </span>
              ))}
              <button
                type="button"
                onClick={synthesizeLesson}
                disabled={synthesizing || !selectedModule}
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent-lavender px-3 py-1.5 text-[11px] font-bold text-primary transition hover:opacity-90 disabled:opacity-60"
              >
                <SparkleIcon weight="duotone" className="size-3.5" />
                {synthesizing ? 'Synthesizing...' : 'Synthesize Lesson & Quiz'}
              </button>
              {isLiveWorkspace && workspaceSlug && (
                <button
                  type="button"
                  onClick={saveBlueprintToWorkspace}
                  disabled={savingBlueprint || modules.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-[11px] font-bold text-primary-foreground shadow-xs disabled:opacity-60"
                >
                  <CloudArrowUpIcon weight="duotone" className="size-3.5" />
                  {savingBlueprint ? 'Saving...' : 'Save Blueprint to Workspace'}
                </button>
              )}
              <button
                type="button"
                onClick={resetDraft}
                className="rounded-xl border border-border bg-background px-2.5 py-1.5 text-[11px] font-semibold text-muted-ink hover:bg-surface-muted"
              >
                Reset Draft
              </button>
            </div>
          </div>

          <div className="mt-4 min-h-[260px] rounded-xl border border-border bg-background p-4 text-sm leading-relaxed [&_h3]:mb-2 [&_h3]:font-display [&_h3]:text-lg [&_h3]:font-medium [&_li]:mt-1 [&_p]:mb-2 [&_ul]:list-disc [&_ul]:pl-5">
            <EditorContent editor={editor} />
          </div>

          {selectedModule && lessonById[selectedModule.id] && (
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-border bg-accent-lavender/50 p-4 text-xs">
                <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-primary">
                  <AppIcon icon="ph:check-circle-duotone" className="size-4" />
                  <span>Checkpoint Quiz</span>
                </div>
                <p className="mt-1.5 font-semibold text-foreground">{lessonById[selectedModule.id]!.quizQuestion}</p>
                <div className="mt-2.5 space-y-1.5">
                  {lessonById[selectedModule.id]!.quizChoices.map((choice, idx) => {
                    const picked = selectedQuizChoice[selectedModule.id];
                    const isPicked = picked === idx;
                    const isCorrect = idx === lessonById[selectedModule.id]!.correctChoiceIndex;
                    return (
                      <button
                        key={choice}
                        type="button"
                        onClick={() => setSelectedQuizChoice((prev) => ({ ...prev, [selectedModule.id]: idx }))}
                        className={`block w-full rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition ${
                          isPicked
                            ? isCorrect
                              ? 'border-emerald-500 bg-accent-sage font-semibold'
                              : 'border-accent-warm bg-accent-peach font-semibold'
                            : 'border-border bg-background hover:bg-surface-muted'
                        }`}
                      >
                        {choice}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-border bg-[#22192f] p-4 font-mono text-[11px] text-[#f6f1fc]">
                <div className="flex items-center justify-between border-b border-white/15 pb-2 text-[#cbbbe6]">
                  <span>Starter Challenge ({lessonById[selectedModule.id]!.language})</span>
                  <span>POST /v1/ai/course-lesson</span>
                </div>
                <pre className="mt-2 whitespace-pre-wrap leading-relaxed">
                  {lessonById[selectedModule.id]!.starterCode}
                </pre>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
