'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowSquareOutIcon } from '@phosphor-icons/react/dist/ssr/ArrowSquareOut';
import { CopyIcon } from '@phosphor-icons/react/dist/ssr/Copy';
import { LinkIcon } from '@phosphor-icons/react/dist/ssr/Link';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { toast } from 'sonner';
import { createAssessmentExamAction } from '@/app/w/[slug]/exam/actions';
import type { ExamMode } from './types';

export interface HrExamLinkBuilderCardProps {
  workspaceSlug: string;
  defaultRoomId?: string;
  defaultTitle?: string;
  defaultCandidateEmail?: string;
  onExamCreated?: (created: {
    assessmentId: string;
    examPath: string;
    livekitRoomId: string | null;
    examMode: ExamMode;
  }) => void;
}

export function HrExamLinkBuilderCard({
  workspaceSlug,
  defaultRoomId = 'acme-voice-stage-01',
  defaultTitle = 'Staff Systems Technical Assessment',
  defaultCandidateEmail = '',
  onExamCreated,
}: HrExamLinkBuilderCardProps) {
  const [title, setTitle] = useState(defaultTitle);
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [examMode, setExamMode] = useState<ExamMode>('hr_live_interview');
  const [requireCamera, setRequireCamera] = useState(true);
  const [requireScreenShare, setRequireScreenShare] = useState(true);
  const [livekitRoomId, setLivekitRoomId] = useState(defaultRoomId);
  const [candidateEmail, setCandidateEmail] = useState(defaultCandidateEmail);

  const [creating, setCreating] = useState(false);
  const [createdExam, setCreatedExam] = useState<{
    assessmentId: string;
    title: string;
    examPath: string;
    examMode: ExamMode;
    livekitRoomId: string | null;
    requireCamera: boolean;
    requireScreenShare: boolean;
  } | null>(null);

  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await createAssessmentExamAction({
        workspaceSlug,
        title,
        durationMinutes,
        examMode,
        requireCamera,
        requireScreenShare,
        livekitRoomId,
        candidateEmail,
      });
      if (res.error || !res.assessmentId || !res.examPath) {
        toast.error(res.error ?? 'Could not create interview exam link.');
        return;
      }
      const next = {
        assessmentId: res.assessmentId,
        title: res.title ?? title,
        examPath: res.examPath,
        examMode: res.examMode ?? examMode,
        livekitRoomId: res.livekitRoomId ?? null,
        requireCamera: Boolean(res.requireCamera),
        requireScreenShare: Boolean(res.requireScreenShare),
      };
      setCreatedExam(next);
      onExamCreated?.({
        assessmentId: next.assessmentId,
        examPath: next.examPath,
        livekitRoomId: next.livekitRoomId,
        examMode: next.examMode,
      });
      toast.success('Interview exam link created.');
    } finally {
      setCreating(false);
    }
  };

  const fullShareUrl =
    createdExam && typeof window !== 'undefined'
      ? `${window.location.origin}${createdExam.examPath}`
      : createdExam?.examPath ?? '';

  const copyLink = async () => {
    if (!createdExam) return;
    try {
      await navigator.clipboard.writeText(fullShareUrl);
      toast.success('Exam link copied to clipboard.');
    } catch {
      toast.info(`Exam path: ${createdExam.examPath}`);
    }
  };

  return (
    <section className="glass-card space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold">Create Interview Exam &amp; Link</h2>
          <p className="text-xs text-muted-ink">
            Configure an AI-proctored or HR Live Interview coding &amp; rubric exam and generate a candidate link.
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-accent-peach px-3 py-1 text-[11px] font-bold text-accent-warm">
          <ShieldCheckIcon weight="duotone" className="size-3.5" />
          Modular Exam + LiveKit PiP
        </span>
      </div>

      <form onSubmit={handleCreateExam} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2">
          <label htmlFor="hr-exam-title" className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">
            Exam Title
          </label>
          <input
            id="hr-exam-title"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Staff Systems Technical Assessment"
            className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label htmlFor="hr-exam-duration" className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">
            Duration (min)
          </label>
          <input
            id="hr-exam-duration"
            type="number"
            min={5}
            max={360}
            required
            value={durationMinutes}
            onChange={(e) => setDurationMinutes(Number(e.target.value) || 45)}
            className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 font-mono text-sm"
          />
        </div>

        <div>
          <label htmlFor="hr-exam-mode" className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">
            Mode
          </label>
          <select
            id="hr-exam-mode"
            value={examMode}
            onChange={(e) => setExamMode(e.target.value as ExamMode)}
            className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold"
          >
            <option value="hr_live_interview">hr_live_interview</option>
            <option value="ai_proctored">ai_proctored</option>
          </select>
        </div>

        <div>
          <label htmlFor="hr-exam-room-id" className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">
            LiveKit Room ID
          </label>
          <input
            id="hr-exam-room-id"
            value={livekitRoomId}
            onChange={(e) => setLivekitRoomId(e.target.value)}
            placeholder="acme-voice-stage-01"
            className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 font-mono text-sm"
          />
        </div>

        <div>
          <label htmlFor="hr-exam-candidate-email" className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">
            Candidate Email (Optional)
          </label>
          <input
            id="hr-exam-candidate-email"
            type="email"
            value={candidateEmail}
            onChange={(e) => setCandidateEmail(e.target.value)}
            placeholder="ada@example.org"
            className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-5 sm:col-span-2">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-foreground">
            <input
              type="checkbox"
              checked={requireCamera}
              onChange={(e) => setRequireCamera(e.target.checked)}
              className="rounded border-border"
            />
            <span>Require Camera</span>
          </label>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-foreground">
            <input
              type="checkbox"
              checked={requireScreenShare}
              onChange={(e) => setRequireScreenShare(e.target.checked)}
              className="rounded border-border"
            />
            <span>Require Screen Share</span>
          </label>

          <button
            type="submit"
            disabled={creating}
            className="ml-auto inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-xs hover:opacity-95 disabled:opacity-60"
          >
            <LinkIcon weight="bold" className="size-4" />
            {creating ? 'Creating Link…' : 'Create Interview Exam Link'}
          </button>
        </div>
      </form>

      {createdExam && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-accent-sage/45 px-4 py-3 text-xs">
          <div className="min-w-0">
            <div className="font-bold text-foreground">
              Shareable Exam Link ({createdExam.examMode})
            </div>
            <div className="mt-0.5 truncate font-mono text-[11px] text-primary">
              {createdExam.examPath}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void copyLink()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-bold text-foreground hover:bg-surface-muted"
            >
              <CopyIcon weight="bold" className="size-3.5" />
              Copy Link
            </button>
            <Link
              href={createdExam.examPath}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground hover:opacity-95"
            >
              <ArrowSquareOutIcon weight="bold" className="size-3.5" />
              Open
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
