'use client';

import Link from 'next/link';
import { ArrowRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowRight';
import { MicrophoneIcon } from '@phosphor-icons/react/dist/ssr/Microphone';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { VideoCameraIcon } from '@phosphor-icons/react/dist/ssr/VideoCamera';
import { AppIcon } from '@/components/icons/AppIcon';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import type { RoleDashboardProps } from './types';

export function HrHiringDashboardView({
  workspace,
  hiringSessions,
  exams,
}: RoleDashboardProps) {
  const hrExams = exams.filter((e) => e.examMode === 'hr_live_interview');
  const completedCount = hiringSessions.filter((s) => s.status === 'completed').length;

  return (
    <div className="min-w-0 space-y-6">
      <section className="glass-card p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-lavender px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-primary">
              HR &amp; Technical Hiring Command Center
            </span>
            <h2 className="font-display text-2xl font-bold text-foreground sm:text-3xl">
              {workspace.name} · Interviews &amp; Candidate Evaluation
            </h2>
            <p className="max-w-2xl text-xs text-muted-ink">
              Launch AI voice interviews, create timed HR interview exam links with camera &amp; screen-share rules, and join LiveKit rooms directly.
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              <Link
                href={`/w/${workspace.slug}/hiring`}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground"
              >
                <MicrophoneIcon weight="duotone" className="size-4" />
                Open Hiring &amp; Voice Studio
              </Link>
              <Link
                href={`/w/${workspace.slug}/live`}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-surface px-4 text-xs font-bold text-foreground hover:bg-surface-muted"
              >
                <VideoCameraIcon weight="duotone" className="size-4 text-primary" />
                LiveKit Interview Rooms
              </Link>
              <Link
                href={`/w/${workspace.slug}/exam?view=audit`}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-surface px-4 text-xs font-bold text-foreground hover:bg-surface-muted"
              >
                <ShieldCheckIcon weight="duotone" className="size-4 text-primary" />
                Candidate Proctoring Monitor
              </Link>
            </div>
          </div>
          <EditorialIllustration name="hire" accent="warm" className="h-32 w-auto shrink-0" />
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: 'Voice Interview Sessions', value: String(hiringSessions.length), icon: 'solar:microphone-3-bold-duotone' },
          { label: 'Completed Scorecards', value: String(completedCount), icon: 'solar:clipboard-check-bold-duotone' },
          { label: 'HR Interview Exams', value: String(hrExams.length), icon: 'solar:videocamera-record-bold-duotone' },
        ].map((kpi) => (
          <div key={kpi.label} className="glass-card flex items-center justify-between p-5">
            <div>
              <div className="text-xs font-bold text-muted-ink">{kpi.label}</div>
              <div className="mt-1 font-display text-3xl font-bold">{kpi.value}</div>
            </div>
            <span className="grid size-11 place-items-center rounded-2xl bg-accent-lavender text-primary">
              <AppIcon icon={kpi.icon} className="size-6" />
            </span>
          </div>
        ))}
      </div>

      <section className="glass-card p-6">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-display text-lg font-bold">Recent Candidate Voice &amp; Rubric Sessions</h3>
          <Link href={`/w/${workspace.slug}/hiring`} className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline">
            Manage All <ArrowRightIcon weight="bold" className="size-3.5" />
          </Link>
        </div>
        {hiringSessions.length === 0 ? (
          <p className="text-xs text-muted-ink">
            No hiring sessions recorded yet. Create an AI voice interview or HR interview exam link from Hiring &amp; Voice.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {hiringSessions.slice(0, 6).map((session) => (
              <div key={session.id} className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-background/75 p-4">
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-foreground">{session.candidateName}</div>
                  <div className="truncate text-xs text-muted-ink">{session.roleTitle}</div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {session.overallScore !== null && (
                    <span className="rounded-full bg-accent-lavender px-2.5 py-0.5 font-mono text-xs font-bold text-primary">
                      {session.overallScore}/100
                    </span>
                  )}
                  <Link
                    href={`/w/${workspace.slug}/live/${session.roomId}`}
                    className="rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-bold text-foreground hover:bg-surface-muted"
                  >
                    Room
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
