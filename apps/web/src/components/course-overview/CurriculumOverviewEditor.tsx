'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DragDropProvider, DragOverlay, KeyboardSensor, PointerSensor } from '@dnd-kit/react';
import { isSortableOperation } from '@dnd-kit/react/sortable';
import type { CourseModule, CourseStructure, CourseSummary } from '@/lib/courses/repository';
import { DotsSixVerticalIcon } from '@phosphor-icons/react/dist/ssr/DotsSixVertical';
import { GitBranchIcon } from '@phosphor-icons/react/dist/ssr/GitBranch';
import { ListBulletsIcon } from '@phosphor-icons/react/dist/ssr/ListBullets';
import { PlusIcon } from '@phosphor-icons/react/dist/ssr/Plus';
import { SparkleIcon } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { toast } from 'sonner';
import {
  moveUnitAction,
  reorderModulesAction,
  reorderUnitsAction,
} from '@/app/w/[slug]/courses/[courseId]/actions';
import { CourseDistributionCard } from './CourseDistributionCard';
import { CourseOverviewSidebar, type CourseStorageAsset } from './CourseOverviewSidebar';
import { CurriculumFlowMap } from './CurriculumFlowMap';
import { CurriculumModuleCard } from './CurriculumModuleCard';
import {
  cloneModules,
  findUnitLocation,
  moveUnitAcrossModules,
  reorderModuleList,
  reorderUnitsInModule,
} from './curriculum-dnd';
import { useCurriculumMutations } from './useCurriculumMutations';

const SENSORS = [PointerSensor, KeyboardSensor];

export interface CurriculumOverviewEditorProps {
  workspaceSlug: string;
  course: CourseStructure;
  assets: CourseStorageAsset[];
  localPreview?: boolean;
  onLocalCourseChange?: (updater: (prev: CourseStructure) => CourseStructure) => void;
}

export function CurriculumOverviewEditor({
  workspaceSlug,
  course,
  assets,
  localPreview = false,
  onLocalCourseChange,
}: CurriculumOverviewEditorProps) {
  const router = useRouter();
  const [viewMode, setViewMode] = useState<'list' | 'flow'>('list');
  const [courseTitle, setCourseTitle] = useState(course.title);
  const [courseDescription, setCourseDescription] = useState(course.description);
  const [moduleTitle, setModuleTitle] = useState('');
  const [moduleSummary, setModuleSummary] = useState('');
  const [showAddModule, setShowAddModule] = useState(course.modules.length === 0);
  const [visibility, setVisibility] = useState<CourseSummary['visibility']>(course.visibility);
  const [priceDollars, setPriceDollars] = useState((course.priceCents / 100).toFixed(2));
  const [activeDrag, setActiveDrag] = useState<{ entity: 'module' | 'unit'; title: string } | null>(
    null,
  );
  const modulesBeforeDragRef = useRef<CourseModule[] | null>(null);

  const {
    modules,
    modulesRef,
    busy,
    setModulesSynced,
    commitModules,
    saveOverview,
    addModule,
    renameModule,
    deleteModule,
    moveModule,
    addUnit,
    moveUnitWithinModule,
    deleteUnit,
    saveDistribution,
    publishCourse,
  } = useCurriculumMutations({
    workspaceSlug,
    course,
    localPreview,
    onLocalCourseChange,
  });

  useEffect(() => {
    setCourseTitle(course.title);
    setCourseDescription(course.description);
    setVisibility(course.visibility);
    setPriceDollars((course.priceCents / 100).toFixed(2));
  }, [course.title, course.description, course.visibility, course.priceCents]);

  const totalUnits = modules.reduce((acc, mod) => acc + mod.units.length, 0);

  const handleAddModule = async () => {
    const ok = await addModule(moduleTitle, moduleSummary);
    if (ok) {
      setModuleTitle('');
      setModuleSummary('');
      setShowAddModule(false);
    }
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(310px,0.6fr)]">
      <div className="space-y-5">
        <section className="rounded-[1.45rem] border border-border bg-surface p-5 shadow-[0_10px_26px_oklch(0.268_0.055_308_/_0.04)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.13em] text-primary">
                Course details
              </p>
              <h2 className="mt-0.5 font-display text-lg font-bold">Title &amp; Summary</h2>
            </div>
            <button
              type="button"
              disabled={busy || !courseTitle.trim()}
              onClick={() => void saveOverview(courseTitle, courseDescription)}
              className="min-h-9 rounded-xl border border-border bg-surface px-3.5 text-xs font-bold text-foreground hover:border-primary disabled:opacity-45"
            >
              Save Details
            </button>
          </div>
          <div className="mt-3 grid gap-2.5">
            <input
              value={courseTitle}
              onChange={(e) => setCourseTitle(e.target.value)}
              aria-label="Course title"
              placeholder="Course title"
              className="min-h-10 rounded-xl border border-border bg-background px-3 text-sm font-bold"
            />
            <textarea
              rows={2}
              value={courseDescription}
              onChange={(e) => setCourseDescription(e.target.value)}
              aria-label="Course description"
              placeholder="Concise course overview for learners and marketplace"
              className="rounded-xl border border-border bg-background p-3 text-xs leading-relaxed"
            />
          </div>
        </section>

        <section className="overflow-hidden rounded-[1.45rem] border border-border bg-surface shadow-[0_10px_26px_oklch(0.268_0.055_308_/_0.04)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.13em] text-primary">
                Curriculum preview
              </p>
              <h2 className="mt-1 font-display text-xl font-bold">Organize modules &amp; lessons</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-accent-lavender px-3 py-1 text-xs font-bold text-primary">
                {modules.length} {modules.length === 1 ? 'module' : 'modules'} · {totalUnits}{' '}
                {totalUnits === 1 ? 'lesson' : 'lessons'}
              </span>
              <div
                role="tablist"
                aria-label="Curriculum view mode"
                className="inline-flex rounded-xl border border-border bg-surface-muted p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'list'}
                  onClick={() => setViewMode('list')}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition ${
                    viewMode === 'list'
                      ? 'bg-surface text-foreground shadow-xs'
                      : 'text-muted-ink hover:text-foreground'
                  }`}
                >
                  <ListBulletsIcon className="size-3.5" />
                  List View
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'flow'}
                  onClick={() => setViewMode('flow')}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition ${
                    viewMode === 'flow'
                      ? 'bg-surface text-foreground shadow-xs'
                      : 'text-muted-ink hover:text-foreground'
                  }`}
                >
                  <GitBranchIcon className="size-3.5" />
                  Curriculum Flow
                </button>
              </div>
            </div>
          </div>

          <div className="bg-surface-muted/30 p-5 sm:p-6">
            {viewMode === 'flow' ? (
              <CurriculumFlowMap workspaceSlug={workspaceSlug} courseId={course.id} modules={modules} />
            ) : (
              <div className="space-y-4">
                {modules.length === 0 ? (
                  <div className="flex items-center gap-4 rounded-2xl border border-dashed border-primary/30 bg-accent-lavender/35 p-5">
                    <SparkleIcon weight="duotone" className="size-7 shrink-0 text-primary" />
                    <p className="text-sm text-muted-ink">
                      Start with a module. Each module groups reading, code, lab, and quiz lessons.
                    </p>
                  </div>
                ) : (
                  <DragDropProvider
                    sensors={SENSORS}
                    onDragStart={(event) => {
                      modulesBeforeDragRef.current = cloneModules(modulesRef.current);
                      const data = event.operation.source?.data as
                        | { entity?: 'module' | 'unit'; title?: string }
                        | undefined;
                      if (data?.entity) {
                        setActiveDrag({ entity: data.entity, title: data.title ?? 'Item' });
                      }
                    }}
                    onDragOver={(event) => {
                      const { source, target } = event.operation;
                      if (!source || !target) return;
                      const sourceData = source.data as { entity?: string; unitId?: string } | undefined;
                      const targetData = target.data as
                        | { entity?: string; moduleId?: string; unitId?: string }
                        | undefined;
                      if (sourceData?.entity !== 'unit' || !sourceData.unitId) return;

                      const targetModuleId =
                        targetData?.entity === 'unit' || targetData?.entity === 'module-container'
                          ? targetData.moduleId
                          : undefined;
                      if (!targetModuleId) return;

                      const current = modulesRef.current;
                      const loc = findUnitLocation(current, sourceData.unitId);
                      if (!loc || loc.moduleId === targetModuleId) return;

                      const targetMod = current.find((m) => m.id === targetModuleId);
                      const insertIdx =
                        targetData?.entity === 'unit' && targetData.unitId && targetMod
                          ? Math.max(0, targetMod.units.findIndex((u) => u.id === targetData.unitId))
                          : undefined;
                      setModulesSynced(
                        moveUnitAcrossModules(current, sourceData.unitId, targetModuleId, insertIdx),
                      );
                    }}
                    onDragEnd={async (event) => {
                      setActiveDrag(null);
                      const snapshot = modulesBeforeDragRef.current;
                      modulesBeforeDragRef.current = null;
                      if (!snapshot) return;

                      if (event.canceled) {
                        commitModules(snapshot);
                        return;
                      }

                      const { source, target } = event.operation;
                      if (!source) return;
                      const sourceData = source.data as
                        | { entity?: 'module' | 'unit'; unitId?: string }
                        | undefined;

                      if (sourceData?.entity === 'module') {
                        if (!isSortableOperation(event.operation)) return;
                        const fromIdx = event.operation.source?.initialIndex;
                        const toIdx = event.operation.target?.index;
                        if (typeof fromIdx === 'number' && typeof toIdx === 'number' && fromIdx !== toIdx) {
                          const reordered = reorderModuleList(snapshot, fromIdx, toIdx);
                          commitModules(reordered);
                          if (!localPreview) {
                            const res = await reorderModulesAction({
                              workspaceSlug,
                              courseId: course.id,
                              moduleIds: reordered.map((m) => m.id),
                            });
                            if (res.error) {
                              commitModules(snapshot);
                              toast.error(res.error);
                            } else {
                              router.refresh();
                            }
                          }
                        }
                        return;
                      }

                      if (sourceData?.entity === 'unit' && sourceData.unitId) {
                        const unitId = sourceData.unitId;
                        const latest = modulesRef.current;
                        const origLoc = findUnitLocation(snapshot, unitId);
                        const currLoc = findUnitLocation(latest, unitId);
                        if (!origLoc || !currLoc) return;

                        if (origLoc.moduleId === currLoc.moduleId) {
                          if (!isSortableOperation(event.operation)) return;
                          const fromIdx = event.operation.source?.initialIndex;
                          const toIdx = event.operation.target?.index;
                          if (typeof fromIdx === 'number' && typeof toIdx === 'number' && fromIdx !== toIdx) {
                            const nextModules = reorderUnitsInModule(snapshot, origLoc.moduleId, fromIdx, toIdx);
                            commitModules(nextModules);
                            if (!localPreview) {
                              const unitIds =
                                nextModules.find((m) => m.id === origLoc.moduleId)?.units.map((u) => u.id) ??
                                [];
                              const res = await reorderUnitsAction({
                                workspaceSlug,
                                courseId: course.id,
                                moduleId: origLoc.moduleId,
                                unitIds,
                              });
                              if (res.error) {
                                commitModules(snapshot);
                                toast.error(res.error);
                              } else {
                                router.refresh();
                              }
                            }
                          }
                          return;
                        }

                        const targetData = target?.data as { entity?: string; moduleId?: string } | undefined;
                        const targetPos =
                          targetData?.entity === 'unit' &&
                          targetData.moduleId === currLoc.moduleId &&
                          isSortableOperation(event.operation) &&
                          typeof event.operation.target?.index === 'number'
                            ? event.operation.target.index
                            : currLoc.unitIndex;

                        const movedModules = moveUnitAcrossModules(
                          latest,
                          unitId,
                          currLoc.moduleId,
                          targetPos,
                        );
                        commitModules(movedModules);

                        if (!localPreview) {
                          const finalIndex =
                            findUnitLocation(movedModules, unitId)?.unitIndex ?? currLoc.unitIndex;
                          const res = await moveUnitAction({
                            workspaceSlug,
                            courseId: course.id,
                            unitId,
                            targetModuleId: currLoc.moduleId,
                            targetPosition: finalIndex,
                          });
                          if (res.error) {
                            commitModules(snapshot);
                            toast.error(res.error);
                          } else {
                            router.refresh();
                          }
                        }
                      }
                    }}
                  >
                    <ol className="space-y-4">
                      {modules.map((mod, moduleIndex) => (
                        <CurriculumModuleCard
                          key={mod.id}
                          workspaceSlug={workspaceSlug}
                          courseId={course.id}
                          module={mod}
                          moduleIndex={moduleIndex}
                          totalModules={modules.length}
                          busy={busy}
                          onRenameModule={renameModule}
                          onDeleteModule={(id) => void deleteModule(id)}
                          onMoveModule={(from, to) => void moveModule(from, to)}
                          onMoveUnitWithinModule={(modId, from, to) =>
                            void moveUnitWithinModule(modId, from, to)
                          }
                          onDeleteUnit={(modId, unitId) => void deleteUnit(modId, unitId)}
                          onAddUnit={addUnit}
                        />
                      ))}
                    </ol>

                    <DragOverlay dropAnimation={null}>
                      {activeDrag ? (
                        <div className="flex items-center gap-2.5 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold text-primary-foreground shadow-2xl ring-4 ring-primary/25">
                          <DotsSixVerticalIcon weight="bold" className="size-4" />
                          <span className="max-w-[240px] truncate">{activeDrag.title}</span>
                        </div>
                      ) : null}
                    </DragOverlay>
                  </DragDropProvider>
                )}

                {showAddModule ? (
                  <div className="space-y-2.5 rounded-2xl border border-dashed border-primary/40 bg-surface p-4">
                    <h3 className="font-display text-sm font-bold">New curriculum module</h3>
                    <input
                      value={moduleTitle}
                      onChange={(e) => setModuleTitle(e.target.value)}
                      placeholder="Module title (e.g. Zero-Trust Packet Capture)"
                      aria-label="New module title"
                      className="min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                    />
                    <input
                      value={moduleSummary}
                      onChange={(e) => setModuleSummary(e.target.value)}
                      placeholder="Module learning outcome summary"
                      aria-label="New module summary"
                      className="min-h-10 w-full rounded-xl border border-border bg-background px-3 text-xs"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy || !moduleTitle.trim()}
                        onClick={() => void handleAddModule()}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-50"
                      >
                        <PlusIcon weight="bold" className="size-3.5" /> Add Module
                      </button>
                      {modules.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowAddModule(false)}
                          className="min-h-9 rounded-xl border border-border px-3 text-xs font-bold text-muted-ink"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowAddModule(true)}
                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-primary/45 bg-surface px-4 text-xs font-bold text-primary hover:bg-accent-lavender/35"
                  >
                    <PlusIcon weight="bold" className="size-4" /> Add Module
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        <CourseDistributionCard
          courseStatus={course.status}
          visibility={visibility}
          priceDollars={priceDollars}
          busy={busy}
          onVisibilityChange={setVisibility}
          onPriceChange={setPriceDollars}
          onSaveDistribution={() => void saveDistribution(visibility, priceDollars)}
          onPublish={() => void publishCourse(totalUnits)}
        />
      </div>

      <CourseOverviewSidebar
        workspaceSlug={workspaceSlug}
        courseId={course.id}
        courseTitle={courseTitle}
        courseDescription={courseDescription}
        thumbnailPath={course.thumbnailPath}
        thumbnailUrl={course.thumbnailUrl}
        assets={assets}
        localPreview={localPreview}
        onLocalThumbnailChange={(nextUrl) => {
          onLocalCourseChange?.((prev) => ({
            ...prev,
            thumbnailUrl: nextUrl,
            thumbnailPath: nextUrl ? 'local-preview' : undefined,
          }));
        }}
      />
    </div>
  );
}
