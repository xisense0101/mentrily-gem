'use client';

import { useMemo, useState } from 'react';
import {
  BriefcaseIcon,
  GraduationCapIcon,
  ShieldCheckIcon,
  SparkleIcon,
} from '@phosphor-icons/react/dist/ssr';
import { WorkspaceHomeDashboard } from './WorkspaceHomeDashboard';
import { LearnerDashboardView } from './LearnerDashboardView';
import { HrHiringDashboardView } from './HrHiringDashboardView';
import { AdminPartnerDashboardView } from './AdminPartnerDashboardView';
import type { DashboardLens, RoleDashboardProps } from './types';

function resolveDefaultLens(role: string): Exclude<DashboardLens, 'auto'> {
  if (role === 'member') return 'learner';
  if (role === 'hr_interviewer') return 'hr';
  if (role === 'admin' || role === 'partner_admin') return 'admin';
  return 'creator';
}

export function RoleDashboardRouter(props: RoleDashboardProps) {
  const { workspace, stats, courses, isPreviewData } = props;
  const defaultLens = resolveDefaultLens(workspace.role);
  const canSwitchLens =
    workspace.role === 'owner' ||
    workspace.role === 'admin' ||
    workspace.role === 'partner_admin' ||
    Boolean(workspace.isPreview);

  const [selectedLens, setSelectedLens] = useState<DashboardLens>('auto');
  const activeLens = selectedLens === 'auto' ? defaultLens : selectedLens;

  const legacyCourses = useMemo(
    () =>
      courses.map((c) => ({
        id: c.id,
        title: c.title,
        status: c.status,
        visibility: c.visibility,
        ...(c.category ? { category: c.category } : {}),
        thumbnailUrl: c.thumbnailUrl ?? null,
        moduleCount: c.moduleCount,
        unitCount: c.unitCount,
      })),
    [courses],
  );

  const lensPills: Array<{ id: DashboardLens; label: string; icon: typeof SparkleIcon }> = [
    { id: 'creator', label: 'Creator Studio', icon: SparkleIcon },
    { id: 'learner', label: 'Learner View', icon: GraduationCapIcon },
    { id: 'hr', label: 'HR Hiring', icon: BriefcaseIcon },
    { id: 'admin', label: 'Admin Portal', icon: ShieldCheckIcon },
  ];

  return (
    <div className="min-w-0 space-y-5">
      {canSwitchLens && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/80 bg-surface px-4 py-2.5">
          <div className="text-xs font-bold text-muted-ink">
            Role Dashboard Lens ·{' '}
            <span className="text-foreground capitalize">{activeLens}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Dashboard role lens">
            {lensPills.map(({ id, label, icon: Icon }) => {
              const isActive = activeLens === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setSelectedLens(id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    isActive
                      ? 'bg-[#191423] text-white shadow-xs'
                      : 'bg-surface-muted/70 text-muted-ink hover:bg-accent-lavender/50 hover:text-foreground'
                  }`}
                >
                  <Icon weight="duotone" className="size-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {activeLens === 'learner' && <LearnerDashboardView {...props} />}
      {activeLens === 'hr' && <HrHiringDashboardView {...props} />}
      {activeLens === 'admin' && <AdminPartnerDashboardView {...props} />}
      {activeLens === 'creator' && (
        <WorkspaceHomeDashboard
          workspace={workspace}
          stats={stats}
          courses={legacyCourses}
          isPreviewData={Boolean(isPreviewData)}
        />
      )}
    </div>
  );
}
