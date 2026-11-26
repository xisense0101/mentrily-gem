'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { DragDropProvider } from '@dnd-kit/react';
import { isSortable, useSortable } from '@dnd-kit/react/sortable';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { ReactFlow, Background, Controls, type Edge, type Node } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { type CourseBlueprint, type LessonContentDraft } from '@mentrily/contracts';
import { CloudArrowUpIcon } from '@phosphor-icons/react/dist/ssr/CloudArrowUp';
import { DotsSixVerticalIcon } from '@phosphor-icons/react/dist/ssr/DotsSixVertical';
import { GitBranchIcon } from '@phosphor-icons/react/dist/ssr/GitBranch';
import { LockKeyIcon } from '@phosphor-icons/react/dist/ssr/LockKey';
import { LockKeyOpenIcon } from '@phosphor-icons/react/dist/ssr/LockKeyOpen';
import { SparkleIcon } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { TreeStructureIcon } from '@phosphor-icons/react/dist/ssr/TreeStructure';
import { AppIcon } from '@/components/icons/AppIcon';
import { saveAiBlueprintAction } from '@/app/w/[slug]/builder/actions';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

const DRAFT_STORAGE_KEY = 'mentrily_builder_draft_v1';

type BlueprintModule = CourseBlueprint['modules'][number] & { id: string; locked?: boolean };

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
  isLiveWorkspace = false,
}: {
  workspaceSlug?: string;
  isLiveWorkspace?: boolean;
}) {
  const router = useRouter();
  const [topic, setTopic] = useState('Zero-Trust Cloud Security');
  const [category, setCategory] = useState<'cybersecurity' | 'ai_ml' | 'software'>('cybersecurity');
  const [style, setStyle] = useState<'deep_bootcamp' | 'micro_learning' | 'socratic_workshop'>('deep_bootcamp');
  const [modules, setModules] = useState<BlueprintModule[]>(INITIAL_MODULES);
  const [selectedId, setSelectedId] = useState(INITIAL_MODULES[0]!.id);
  const [notesById, setNotesById] = useState<Record<string, string>>(() =>
    Object.fromEntries(INITIAL_MODULES.map((m) => [m.id, buildDefaultNotesHtml(m)])),
  );
  const [viewMode, setViewMode] = useState<'outline' | 'mindmap'>('outline');
  const [lessonById, setLessonById] = useState<Record<string, LessonContentDraft>>({});
  const [selectedQuizChoice, setSelectedQuizChoice] = useState<Record<string, number>>({});
  const [synthesizing, setSynthesizing] = useState(false);
  const [savingBlueprint, setSavingBlueprint] = useState(false);
  const [isPending, startTransition] = useTransition();
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const hydratedRef = useRef(false);

  // Restore draft strictly post-mount to guarantee SSR and initial hydration HTML match cleanly.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as {
          modules?: BlueprintModule[];
          notesById?: Record<string, string>;
          lessonById?: Record<string, LessonContentDraft>;
        };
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
  }, []);

  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ modules, notesById, lessonById }));
    } catch {
      // Ignore storage quota limits cleanly
    }
  }, [modules, notesById, lessonById]);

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
    try {
      const res = await authorizedApiFetch('/v1/ai/course-blueprint', {
        method: 'POST',
        body: JSON.stringify({
          topic,
          category,
          pedagogicalStyle: style,
          targetAudience: 'Practitioners',
          moduleCount: 3,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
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
    } catch {
      startTransition(() => {
        const fallbackId = `local-${Date.now()}`;
        setModules((prev) => [
          ...prev.filter((m) => m.locked),
          {
            id: fallbackId,
            title: `Module: ${topic} Core Lab`,
            summary: 'Offline structured outline generated cleanly while API is stopped.',
            units: [
              {
                title: `${topic} Concept Board`,
                kind: category === 'ai_ml' ? 'AI_LAB' : 'CYBER_LAB',
                objective: 'Hands-on mastery milestone.',
                estimatedMinutes: 20,
                recommendedRuntime: category === 'ai_ml' ? 'modal' : 'e2b',
              },
            ],
          },
        ]);
        setSelectedId(fallbackId);
      });
      toast.info('Generated local structured draft (start apps/api on :4000 to invoke Vercel AI SDK v7 endpoint).');
    }
  };

  const synthesizeLesson = async () => {
    const mod = modules.find((m) => m.id === selectedId) ?? modules[0];
    if (!mod) return;
    setSynthesizing(true);
    try {
      const res = await authorizedApiFetch('/v1/ai/course-lesson', {
        method: 'POST',
        body: JSON.stringify({
          topic,
          category,
          moduleTitle: mod.title,
          moduleSummary: mod.summary,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { engine: string; lesson: LessonContentDraft };
      setNotesById((prev) => ({ ...prev, [mod.id]: data.lesson.html }));
      setLessonById((prev) => ({ ...prev, [mod.id]: data.lesson }));
      editor?.commands.setContent(data.lesson.html, { emitUpdate: false });
      toast.success(`Synthesized lesson, checkpoint quiz & starter code via ${data.engine}.`);
    } catch {
      const fallback: LessonContentDraft = {
        html: `<h3>${mod.title}</h3><p>${mod.summary}</p><ul><li><strong>Objective:</strong> Apply ${topic} safeguards cleanly inside a testable lab unit.</li></ul>`,
        quizQuestion: `What is the primary goal of "${mod.title}"?`,
        quizChoices: [
          `Verify ${topic} controls inside isolated reproducible sandboxes`,
          'Skip validation checks during rapid deployments',
        ],
        correctChoiceIndex: 0,
        starterCode: `print("${topic} verification passed")`,
        language: 'python',
      };
      setNotesById((prev) => ({ ...prev, [mod.id]: fallback.html }));
      setLessonById((prev) => ({ ...prev, [mod.id]: fallback }));
      editor?.commands.setContent(fallback.html, { emitUpdate: false });
      toast.info('Generated offline lesson & quiz draft (start apps/api on :4000 for live endpoint synthesis).');
    } finally {
      setSynthesizing(false);
    }
  };

  const saveBlueprintToWorkspace = async () => {
    if (!isLiveWorkspace || !workspaceSlug) return;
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
        toast.error(res.error ?? 'Could not save blueprint.');
        return;
      }
      toast.success('Saved AI blueprint modules & units into workspace Postgres.');
      router.push(`/w/${workspaceSlug}/courses/${res.courseId}`);
    } finally {
      setSavingBlueprint(false);
    }
  };

  const resetDraft = () => {
    setModules(INITIAL_MODULES);
    setSelectedId(INITIAL_MODULES[0]!.id);
    const defaults = Object.fromEntries(INITIAL_MODULES.map((m) => [m.id, buildDefaultNotesHtml(m)]));
    setNotesById(defaults);
    setLessonById({});
    setSelectedQuizChoice({});
    window.localStorage.removeItem(DRAFT_STORAGE_KEY);
    editor?.commands.setContent(defaults[INITIAL_MODULES[0]!.id] ?? '', { emitUpdate: false });
    toast.success('Reset course draft to clean baseline.');
  };

  const flowNodes: Node[] = modules.map((m, idx) => ({
    id: m.id,
    position: { x: 40 + idx * 270, y: idx % 2 === 0 ? 40 : 140 },
    data: { label: `${m.title} (${m.units.length} units)` },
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
      {/* 3-Click Intent Capture Bar */}
      <section className="glass-card p-5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <label className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">1. Course Topic</label>
            <input
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">2. Domain Track</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as typeof category)}
              className="mt-1 block rounded-xl border border-border bg-background px-3 py-2 text-sm"
            >
              <option value="cybersecurity">Cybersecurity (E2B / Kata)</option>
              <option value="ai_ml">AI & ML (JupyterLite / Modal GPU)</option>
              <option value="software">Software (OnlineCompiler / WebContainer)</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">3. Format</label>
            <select
              value={style}
              onChange={(e) => setStyle(e.target.value as typeof style)}
              className="mt-1 block rounded-xl border border-border bg-background px-3 py-2 text-sm"
            >
              <option value="deep_bootcamp">Deep Bootcamp</option>
              <option value="micro_learning">Micro-Learning</option>
              <option value="socratic_workshop">Socratic Workshop</option>
            </select>
          </div>
          <button
            type="button"
            onClick={generateOutline}
            disabled={isPending}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-xs"
          >
            <SparkleIcon weight="duotone" className="size-4" /> Generate Paused Outline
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
              <ReactFlow nodes={flowNodes} edges={flowEdges} nodesDraggable={false} fitView>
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
