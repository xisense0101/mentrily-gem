'use client';

import { useState, type ChangeEvent } from 'react';
import Link from 'next/link';
import { BookOpenTextIcon } from '@phosphor-icons/react/dist/ssr/BookOpenText';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { CloudArrowUpIcon } from '@phosphor-icons/react/dist/ssr/CloudArrowUp';
import { FileArrowDownIcon } from '@phosphor-icons/react/dist/ssr/FileArrowDown';
import { PlusCircleIcon } from '@phosphor-icons/react/dist/ssr/PlusCircle';
import { RocketLaunchIcon } from '@phosphor-icons/react/dist/ssr/RocketLaunch';
import { StorefrontIcon } from '@phosphor-icons/react/dist/ssr/Storefront';
import type { AddCourseUnitInput, CourseStructure, CourseSummary } from '@/lib/courses/repository';
import { getSupabaseBrowserClient } from '@/lib/supabase/browser';
import { toast } from 'sonner';
import {
  addModuleAction,
  addUnitAction,
  completeUnitAction,
  createSignedAssetUploadAction,
  enrollCourseAction,
  publishCourseAction,
  updateDistributionAction,
} from './actions';

export interface CourseStorageAsset {
  name: string;
  path: string;
  signedUrl: string | null;
}

const RUNTIME_BY_KIND: Record<AddCourseUnitInput['kind'], NonNullable<AddCourseUnitInput['executionProvider']>> = {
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

export function CourseStudioPlayer({
  workspaceSlug,
  course,
  isAuthor,
  isEnrolled,
  completedUnitIds,
  assets,
}: {
  workspaceSlug: string;
  course: CourseStructure;
  isAuthor: boolean;
  isEnrolled: boolean;
  completedUnitIds: string[];
  assets: CourseStorageAsset[];
}) {
  const [tab, setTab] = useState<'studio' | 'player'>(isAuthor && course.status === 'draft' ? 'studio' : 'player');
  const [moduleTitle, setModuleTitle] = useState('');
  const [moduleSummary, setModuleSummary] = useState('');
  const [unitTitle, setUnitTitle] = useState('');
  const [unitModuleId, setUnitModuleId] = useState(course.modules[0]?.id ?? '');
  const [unitKind, setUnitKind] = useState<AddCourseUnitInput['kind']>('CYBER_LAB');
  const [unitText, setUnitText] = useState('');
  const [unitMinutes, setUnitMinutes] = useState(15);
  const [visibility, setVisibility] = useState<CourseSummary['visibility']>(course.visibility);
  const [priceDollars, setPriceDollars] = useState(String((course.priceCents / 100).toFixed(2)));
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(
    course.modules[0]?.units[0]?.id ?? null,
  );
  const [quizChoice, setQuizChoice] = useState<number | null>(null);

  const allUnits = course.modules.flatMap((m) => m.units);
  const selectedUnit = allUnits.find((u) => u.id === selectedUnitId) ?? allUnits[0] ?? null;
  const completedSet = new Set(completedUnitIds);
  const completionPct = allUnits.length > 0 ? Math.round((completedUnitIds.length / allUnits.length) * 100) : 0;

  const handleAddModule = async () => {
    if (!moduleTitle.trim()) return;
    setBusy(true);
    const res = await addModuleAction({
      workspaceSlug,
      courseId: course.id,
      title: moduleTitle,
      summary: moduleSummary,
    });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    setModuleTitle('');
    setModuleSummary('');
    toast.success(res.success ?? 'Module added.');
  };

  const handleAddUnit = async () => {
    const targetModId = unitModuleId || course.modules[0]?.id;
    if (!targetModId || !unitTitle.trim()) return;
    setBusy(true);
    const res = await addUnitAction({
      workspaceSlug,
      courseId: course.id,
      moduleId: targetModId,
      title: unitTitle,
      kind: unitKind,
      executionProvider: RUNTIME_BY_KIND[unitKind],
      estimatedMinutes: unitMinutes,
      lessonText: unitText,
    });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    setUnitTitle('');
    setUnitText('');
    toast.success(res.success ?? 'Unit added.');
  };

  const handleSaveDistribution = async () => {
    const parsedDollars = Number.parseFloat(priceDollars);
    const priceCents = Number.isFinite(parsedDollars) && parsedDollars >= 0 ? Math.round(parsedDollars * 100) : 0;
    setBusy(true);
    const res = await updateDistributionAction({
      workspaceSlug,
      courseId: course.id,
      visibility,
      priceCents,
    });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.success(res.success ?? 'Distribution updated.');
  };

  const handlePublish = async () => {
    setBusy(true);
    const res = await publishCourseAction({ workspaceSlug, courseId: course.id });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.success(res.success ?? 'Course published.');
  };

  const handleEnroll = async () => {
    setBusy(true);
    const res = await enrollCourseAction({ workspaceSlug, courseId: course.id });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.success(res.success ?? 'Enrolled!');
  };

  const handleCompleteUnit = async (unitId: string) => {
    setBusy(true);
    const res = await completeUnitAction({ workspaceSlug, courseId: course.id, unitId });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.success(res.success ?? 'Unit marked complete.');
  };

  const handleFileUpload = async (evt: ChangeEvent<HTMLInputElement>) => {
    const file = evt.target.files?.[0];
    if (!file) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      toast.error('Browser Supabase Storage client unavailable.');
      return;
    }

    setUploading(true);
    try {
      const signed = await createSignedAssetUploadAction({
        workspaceSlug,
        courseId: course.id,
        fileName: file.name,
      });
      if (signed.error || !signed.path || !signed.token) {
        toast.error(signed.error ?? 'Could not sign upload.');
        return;
      }
      const { error: uploadErr } = await supabase.storage
        .from('mentrily-assets')
        .uploadToSignedUrl(signed.path, signed.token, file);
      if (uploadErr) {
        toast.error(`Storage upload failed: ${uploadErr.message}`);
        return;
      }
      toast.success(`Uploaded "${file.name}" to Supabase Storage (mentrily-assets). Refresh to view signed download.`);
    } finally {
      setUploading(false);
      evt.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-card flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex flex-wrap items-center gap-2">
          {isAuthor && (
            <button
              type="button"
              onClick={() => setTab('studio')}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-bold ${
                tab === 'studio' ? 'bg-primary text-primary-foreground' : 'border border-border bg-surface'
              }`}
            >
              <PlusCircleIcon weight="duotone" className="size-4" /> Author Studio
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('player')}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-bold ${
              tab === 'player' ? 'bg-primary text-primary-foreground' : 'border border-border bg-surface'
            }`}
          >
            <BookOpenTextIcon weight="duotone" className="size-4" /> Learner View ({completionPct}% done)
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full bg-accent-lavender px-3 py-1 font-bold capitalize text-primary">
            {course.status} · rev {course.currentRevision}
          </span>
          <span className="rounded-full bg-accent-peach px-3 py-1 font-bold uppercase text-accent-warm">
            {course.visibility} · {course.priceCents === 0 ? 'Free' : `$${(course.priceCents / 100).toFixed(2)}`}
          </span>
          {!isEnrolled && course.status === 'published' && (
            <button
              type="button"
              disabled={busy}
              onClick={handleEnroll}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-700 px-4 font-bold text-white"
            >
              Enroll Now
            </button>
          )}
          {isAuthor && (
            <button
              type="button"
              disabled={busy}
              onClick={handlePublish}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-accent-warm px-4 font-bold text-white"
            >
              <RocketLaunchIcon weight="duotone" className="size-4" />
              {course.status === 'published' ? 'Republish Revision' : 'Publish Course'}
            </button>
          )}
        </div>
      </div>

      {tab === 'studio' && isAuthor ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="glass-card space-y-5 p-6">
            <h2 className="font-display text-xl font-bold">1. Add Curriculum Module</h2>
            <div className="space-y-3">
              <input
                value={moduleTitle}
                onChange={(e) => setModuleTitle(e.target.value)}
                placeholder="Module title (e.g. Zero-Trust Packet Capture)"
                className="min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 text-sm"
              />
              <input
                value={moduleSummary}
                onChange={(e) => setModuleSummary(e.target.value)}
                placeholder="Module learning outcome summary"
                className="min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 text-sm"
              />
              <button
                type="button"
                disabled={busy || !moduleTitle.trim()}
                onClick={handleAddModule}
                className="min-h-11 w-full rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-50"
              >
                Add Module
              </button>
            </div>

            <div className="border-t border-border pt-5">
              <h2 className="font-display text-xl font-bold">2. Add Lesson / Lab Unit</h2>
              <div className="mt-3 space-y-3">
                <select
                  value={unitModuleId || course.modules[0]?.id || ''}
                  onChange={(e) => setUnitModuleId(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm"
                >
                  {course.modules.length === 0 ? (
                    <option value="">Create a module first</option>
                  ) : (
                    course.modules.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.title}
                      </option>
                    ))
                  )}
                </select>
                <div className="grid gap-3 sm:grid-cols-2">
                  <select
                    value={unitKind}
                    onChange={(e) => setUnitKind(e.target.value as AddCourseUnitInput['kind'])}
                    className="min-h-11 rounded-xl border border-border bg-surface px-3 text-sm"
                  >
                    <option value="TEXT">Text / Reading</option>
                    <option value="WHITEBOARD">SVG Whiteboard</option>
                    <option value="CODE">Code Suite (OnlineCompiler)</option>
                    <option value="CYBER_LAB">Cyber Lab (E2B Firecracker)</option>
                    <option value="AI_LAB">AI GPU Lab (Modal)</option>
                    <option value="NOTEBOOK">Python Notebook (JupyterLite)</option>
                    <option value="QUIZ">Checkpoint Quiz</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={600}
                    value={unitMinutes}
                    onChange={(e) => setUnitMinutes(Number.parseInt(e.target.value || '10', 10))}
                    className="min-h-11 rounded-xl border border-border bg-surface px-3 text-sm"
                  />
                </div>
                <input
                  value={unitTitle}
                  onChange={(e) => setUnitTitle(e.target.value)}
                  placeholder="Unit title (e.g. Inspect TLS anomalies in tcpdump)"
                  className="min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 text-sm"
                />
                <textarea
                  rows={3}
                  value={unitText}
                  onChange={(e) => setUnitText(e.target.value)}
                  placeholder="Lesson instructions or starter objective"
                  className="w-full rounded-xl border border-border bg-surface p-3 text-sm"
                />
                <button
                  type="button"
                  disabled={busy || course.modules.length === 0 || !unitTitle.trim()}
                  onClick={handleAddUnit}
                  className="min-h-11 w-full rounded-xl bg-foreground px-4 text-xs font-bold text-surface disabled:opacity-50"
                >
                  Add Lesson Unit ({RUNTIME_BY_KIND[unitKind]})
                </button>
              </div>
            </div>
          </section>

          <section className="glass-card space-y-6 p-6">
            <div>
              <h2 className="flex items-center gap-2 font-display text-xl font-bold">
                <StorefrontIcon weight="duotone" className="size-5 text-accent-warm" />
                <span>3. Marketplace Visibility &amp; Price</span>
              </h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <select
                  aria-label="Course visibility"
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as CourseSummary['visibility'])}
                  className="min-h-11 rounded-xl border border-border bg-surface px-3 text-sm"
                >
                  <option value="organization">Workspace Members Only</option>
                  <option value="marketplace">Public Course Marketplace</option>
                  <option value="unlisted">Unlisted Link</option>
                </select>
                <input
                  aria-label="Price in USD"
                  value={priceDollars}
                  onChange={(e) => setPriceDollars(e.target.value)}
                  placeholder="0.00"
                  className="min-h-11 rounded-xl border border-border bg-surface px-3 text-sm"
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleSaveDistribution}
                className="mt-3 min-h-10 rounded-xl border border-border bg-accent-peach px-4 text-xs font-bold text-accent-warm"
              >
                Save Marketplace Settings
              </button>
            </div>

            <div className="border-t border-border pt-5">
              <h2 className="flex items-center gap-2 font-display text-xl font-bold">
                <CloudArrowUpIcon weight="duotone" className="size-5 text-primary" />
                <span>4. Supabase Storage Resources (`mentrily-assets`)</span>
              </h2>
              <p className="mt-1 text-xs text-muted-ink">
                Upload PDFs, diagrams, or lab kits up to 10 MB under RLS-protected org folder paths.
              </p>
              <label className="mt-3 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-primary/50 bg-accent-lavender/45 px-4 text-xs font-bold text-primary">
                <CloudArrowUpIcon weight="duotone" className="size-4" />
                <span>{uploading ? 'Uploading via Signed URL...' : 'Upload Course Asset'}</span>
                <input type="file" onChange={handleFileUpload} disabled={uploading} className="hidden" />
              </label>

              {assets.length > 0 && (
                <ul className="mt-3 space-y-1.5 text-xs">
                  {assets.map((asset) => (
                    <li key={asset.path} className="flex items-center justify-between rounded-lg bg-surface-muted px-3 py-2">
                      <span className="truncate font-mono">{asset.name}</span>
                      {asset.signedUrl && (
                        <a
                          href={asset.signedUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-bold text-primary underline"
                        >
                          <FileArrowDownIcon weight="duotone" className="size-3.5" /> Open
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
          <aside className="glass-card p-5">
            <div className="mb-3 flex items-center justify-between text-xs font-bold">
              <span>Syllabus Outline</span>
              <span className="text-primary">{completedUnitIds.length}/{allUnits.length} completed</span>
            </div>
            <div className="mb-4 h-2 w-full overflow-hidden rounded-full bg-surface-muted">
              <div className="h-full rounded-full bg-primary" style={{ width: `${completionPct}%` }} />
            </div>

            {course.modules.length === 0 ? (
              <p className="text-xs text-muted-ink">No modules created yet. Switch to Author Studio to add modules.</p>
            ) : (
              <div className="space-y-4">
                {course.modules.map((mod) => (
                  <div key={mod.id}>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-ink">{mod.title}</h3>
                    <div className="mt-1.5 space-y-1">
                      {mod.units.map((u) => {
                        const active = selectedUnit?.id === u.id;
                        const done = completedSet.has(u.id);
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => {
                              setSelectedUnitId(u.id);
                              setQuizChoice(null);
                            }}
                            className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs ${
                              active ? 'bg-accent-lavender font-bold text-primary' : 'hover:bg-surface-muted'
                            }`}
                          >
                            <span className="truncate">{u.title}</span>
                            {done && <CheckCircleIcon weight="fill" className="size-4 shrink-0 text-emerald-700" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </aside>

          <section className="glass-card p-6">
            {selectedUnit ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <span className="rounded-full bg-accent-peach px-2.5 py-0.5 text-[10px] font-bold uppercase text-accent-warm">
                      {selectedUnit.kind} · {selectedUnit.executionProvider} · {selectedUnit.estimatedMinutes} min
                    </span>
                    <h2 className="mt-2 font-display text-2xl font-bold">{selectedUnit.title}</h2>
                  </div>
                  {(isEnrolled || isAuthor) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleCompleteUnit(selectedUnit.id)}
                      className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-bold ${
                        completedSet.has(selectedUnit.id)
                          ? 'bg-accent-sage text-foreground'
                          : 'bg-primary text-primary-foreground'
                      }`}
                    >
                      <CheckCircleIcon weight="duotone" className="size-4" />
                      {completedSet.has(selectedUnit.id) ? 'Completed' : 'Mark Unit Complete'}
                    </button>
                  )}
                </div>

                {typeof selectedUnit.content.html === 'string' && (
                  <div
                    className="prose prose-sm max-w-none rounded-xl border border-border bg-surface p-4 text-sm"
                    dangerouslySetInnerHTML={{ __html: selectedUnit.content.html }}
                  />
                )}

                {typeof selectedUnit.content.summary === 'string' && (
                  <p className="rounded-xl bg-surface-muted p-4 text-sm leading-relaxed">
                    {selectedUnit.content.summary}
                  </p>
                )}

                {typeof selectedUnit.content.objective === 'string' && (
                  <p className="rounded-xl bg-accent-lavender/45 p-3.5 text-xs font-semibold text-foreground">
                    Learning Objective: {selectedUnit.content.objective}
                  </p>
                )}

                {typeof selectedUnit.content.quizQuestion === 'string' &&
                  Array.isArray(selectedUnit.content.quizChoices) && (
                    <div className="rounded-xl border border-border bg-surface p-4 text-xs">
                      <div className="font-bold text-primary">Checkpoint Quiz</div>
                      <p className="mt-1 font-semibold">{selectedUnit.content.quizQuestion}</p>
                      <div className="mt-2.5 space-y-1.5">
                        {selectedUnit.content.quizChoices.map((choice, idx) => (
                          <button
                            key={String(choice)}
                            type="button"
                            onClick={() => setQuizChoice(idx)}
                            className={`block w-full rounded-lg border px-3 py-2 text-left ${
                              quizChoice === idx
                                ? idx === selectedUnit.content.correctChoiceIndex
                                  ? 'border-emerald-600 bg-accent-sage font-bold'
                                  : 'border-accent-warm bg-accent-peach font-bold'
                                : 'border-border bg-background hover:bg-surface-muted'
                            }`}
                          >
                            {String(choice)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                {typeof selectedUnit.content.starterCode === 'string' && (
                  <div className="rounded-xl bg-[#22192f] p-4 font-mono text-xs text-[#f6f1fc]">
                    <div className="mb-2 flex items-center justify-between text-[11px] text-[#cbbbe6]">
                      <span>Starter Code</span>
                      <Link href={`/w/${workspaceSlug}/exam`} className="underline">
                        Open Assessment Code Runner
                      </Link>
                    </div>
                    <pre className="whitespace-pre-wrap">{selectedUnit.content.starterCode}</pre>
                  </div>
                )}

                {['CYBER_LAB', 'AI_LAB', 'NOTEBOOK'].includes(selectedUnit.kind) && (
                  <Link
                    href={`/w/${workspaceSlug}/labs`}
                    className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-accent-lavender px-4 text-xs font-bold text-primary"
                  >
                    Launch {selectedUnit.executionProvider.toUpperCase()} Lab Environment
                  </Link>
                )}

                {assets.length > 0 && (
                  <div className="border-t border-border pt-4">
                    <div className="text-xs font-bold uppercase tracking-wider text-muted-ink">Course Files</div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {assets.map((asset) => (
                        <a
                          key={asset.path}
                          href={asset.signedUrl ?? '#'}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-primary"
                        >
                          <FileArrowDownIcon weight="duotone" className="size-4" />
                          {asset.name}
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-ink">
                {course.status === 'published' && !isEnrolled
                  ? 'Click Enroll Now above to unlock unit content and track completions.'
                  : 'Select or create a unit in Author Studio to preview it here.'}
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
