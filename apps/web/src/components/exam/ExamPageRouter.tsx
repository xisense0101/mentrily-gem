'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowSquareOutIcon } from '@phosphor-icons/react/dist/ssr/ArrowSquareOut';
import { CameraIcon } from '@phosphor-icons/react/dist/ssr/Camera';
import { ClipboardTextIcon } from '@phosphor-icons/react/dist/ssr/ClipboardText';
import { ClockIcon } from '@phosphor-icons/react/dist/ssr/Clock';
import { CodeIcon } from '@phosphor-icons/react/dist/ssr/Code';
import { MonitorIcon } from '@phosphor-icons/react/dist/ssr/Monitor';
import { PlayIcon } from '@phosphor-icons/react/dist/ssr/Play';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { VideoCameraIcon } from '@phosphor-icons/react/dist/ssr/VideoCamera';
import { AppIcon } from '@/components/icons/AppIcon';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import { InvigilatorAuditPanel } from '@/components/proctoring/InvigilatorAuditPanel';
import {
  ProctoringSandboxWorkspace,
  type PersistedAuditRow,
  type PersistedProctoringSession,
} from '@/components/proctoring/ProctoringSandboxWorkspace';
import { AppShell } from '@/components/shell/AppShell';
import type { WorkspaceNavContext } from '@/lib/workspace-context';
import { getExamModeLabel } from './exam-helpers';
import type { ExamAssessment, ExamSessionSnapshot } from './types';

export type ExamConsoleView = 'exam' | 'audit' | 'sandbox';

export interface ExamPageRouterProps {
  workspace: WorkspaceNavContext;
  workspaces: WorkspaceNavContext[];
  userId?: string;
  isLiveWorkspace: boolean;
  initialView: ExamConsoleView;
  assessment: ExamAssessment;
  initialExamSession: ExamSessionSnapshot | null;
  initialSandboxSession: PersistedProctoringSession | null;
  initialAuditEvents: PersistedAuditRow[];
}

export function ExamPageRouter({
  workspace,
  workspaces,
  userId,
  isLiveWorkspace,
  initialView,
  assessment,
  initialExamSession,
  initialSandboxSession,
  initialAuditEvents,
}: ExamPageRouterProps) {
  const [view, setView] = useState<ExamConsoleView>(initialView);
  const activeAuditSessionId =
    initialExamSession?.sessionId ??
    initialSandboxSession?.id ??
    'bbbbbbbb-0000-4000-8000-000000000001';

  const runParams = new URLSearchParams();
  if (assessment.id && assessment.id !== 'default-modular-exam') {
    runParams.set('assessmentId', assessment.id);
  }
  if (assessment.examMode === 'hr_live_interview') {
    runParams.set('mode', 'hr_live_interview');
  }
  const runHref = `/w/${workspace.slug}/exam/run${runParams.toString() ? `?${runParams.toString()}` : ''}`;

  return (
    <AppShell workspace={workspace} workspaces={workspaces}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 py-3">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-peach px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-accent-warm">
              <ShieldCheckIcon weight="duotone" className="size-3.5" /> Exam &amp; Proctoring Console
            </span>
            <h1 className="mt-1 truncate font-display text-xl font-bold text-foreground">
              {assessment.title}
            </h1>
          </div>

          <div className="inline-flex rounded-xl border border-border bg-background p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => setView('exam')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                view === 'exam' ? 'bg-primary text-primary-foreground' : 'text-muted-ink hover:text-foreground'
              }`}
            >
              <ShieldCheckIcon weight="duotone" className="size-4" />
              Launch Exam Room
            </button>
            <button
              type="button"
              onClick={() => setView('audit')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                view === 'audit' ? 'bg-primary text-primary-foreground' : 'text-muted-ink hover:text-foreground'
              }`}
            >
              <ClipboardTextIcon weight="duotone" className="size-4" />
              Invigilator Audit
            </button>
            <button
              type="button"
              onClick={() => setView('sandbox')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                view === 'sandbox' ? 'bg-primary text-primary-foreground' : 'text-muted-ink hover:text-foreground'
              }`}
            >
              <CodeIcon weight="duotone" className="size-4" />
              Practice / Sandbox
            </button>
          </div>
        </div>

        {view === 'exam' && (
          <div className="glass-card grid gap-6 p-6 sm:p-8 lg:grid-cols-[1fr_auto] lg:items-center">
            <div className="min-w-0 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wider ${
                    assessment.examMode === 'hr_live_interview'
                      ? 'bg-accent-peach text-accent-warm'
                      : 'bg-accent-lavender text-primary'
                  }`}
                >
                  {assessment.examMode === 'hr_live_interview' ? (
                    <VideoCameraIcon weight="duotone" className="size-3.5" />
                  ) : (
                    <ShieldCheckIcon weight="duotone" className="size-3.5" />
                  )}
                  {getExamModeLabel(assessment.examMode)}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-[11px] font-bold text-sky-800">
                  <ClockIcon weight="duotone" className="size-3.5" />
                  {assessment.durationMinutes} min · {assessment.questions.length} Questions
                </span>
                {initialExamSession && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-bold uppercase text-emerald-800">
                    Session: {initialExamSession.status}
                  </span>
                )}
              </div>

              <div>
                <h2 className="font-display text-2xl font-bold text-foreground">
                  Dedicated Full-Page Exam Environment
                </h2>
                <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-muted-ink">
                  Exams always launch in a clean, distraction-free full-page window with pre-flight camera/screen
                  check-in, the collapsible question sidebar, resizable coding &amp; response workspace, and the
                  full-page review &amp; submit gate.
                </p>
              </div>

              <div className="flex flex-wrap gap-2.5 text-xs">
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-muted/70 px-3 py-1.5 font-semibold text-foreground">
                  <CameraIcon weight="duotone" className="size-4 text-primary" />
                  Camera: {assessment.requireCamera ? 'Required' : 'Optional'}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-muted/70 px-3 py-1.5 font-semibold text-foreground">
                  <MonitorIcon weight="duotone" className="size-4 text-primary" />
                  Screen Share: {assessment.requireScreenShare ? 'Required' : 'Optional'}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-muted/70 px-3 py-1.5 font-semibold text-foreground">
                  <ShieldCheckIcon weight="duotone" className="size-4 text-primary" />
                  Max Warnings: {assessment.maxWarnings}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href={runHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-6 text-xs font-bold text-primary-foreground shadow-sm transition hover:opacity-95"
                >
                  <PlayIcon weight="fill" className="size-4" />
                  <span>
                    {initialExamSession?.status === 'active'
                      ? 'Resume Full-Page Exam'
                      : 'Launch Full-Page Exam'}
                  </span>
                  <ArrowSquareOutIcon weight="bold" className="size-4" />
                </Link>
                <button
                  type="button"
                  onClick={() => setView('audit')}
                  className="inline-flex h-11 items-center gap-2 rounded-xl border border-border bg-surface px-4 text-xs font-bold text-foreground hover:bg-surface-muted"
                >
                  <ClipboardTextIcon weight="duotone" className="size-4 text-primary" />
                  <span>Open Invigilator Audit</span>
                </button>
              </div>
            </div>

            <div className="flex justify-center lg:justify-end">
              <EditorialIllustration
                name={assessment.examMode === 'hr_live_interview' ? 'video-call' : 'online-test'}
                accent="primary"
                className="h-44 w-auto shrink-0 sm:h-52"
              />
            </div>
          </div>
        )}

        {view === 'audit' && (
          <InvigilatorAuditPanel
            organizationId={workspace.organizationId}
            activeSessionId={activeAuditSessionId}
            userRole={workspace.role}
            defaultLivekitRoomId={assessment.livekitRoomId ?? undefined}
          />
        )}

        {view === 'sandbox' && (
          <div className="space-y-5">
            <div className="glass-card grid gap-6 p-6 md:grid-cols-[1fr_auto] md:items-center">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-peach px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-accent-warm">
                  <ShieldCheckIcon weight="duotone" className="size-3.5" /> Practice &amp; Proctoring Sandbox
                </span>
                <h2 className="mt-2.5 font-display text-2xl font-bold">{workspace.name} · Sandbox Diagnostics</h2>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-ink">
                  Test @skilliq/proctoring-sdk, clipboard guards, Supabase Realtime / Go WS failover, and
                  OnlineCompiler.io / Judge0 execution without starting a timed exam session.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {[
                    'skill-icons:python-light',
                    'skill-icons:nodejs-light',
                    'skill-icons:golang',
                    'skill-icons:postgresql-light',
                  ].map((badge) => (
                    <AppIcon key={badge} icon={badge} className="size-6" />
                  ))}
                </div>
              </div>
              <EditorialIllustration name="online-test" accent="warm" className="h-32 w-auto shrink-0 sm:h-36" />
            </div>

            <ProctoringSandboxWorkspace
              workspaceSlug={workspace.slug}
              organizationId={workspace.organizationId}
              userId={userId}
              userRole={workspace.role}
              isLiveWorkspace={isLiveWorkspace}
              initialSession={initialSandboxSession}
              initialAuditEvents={initialAuditEvents}
            />
          </div>
        )}
      </div>
    </AppShell>
  );
}
