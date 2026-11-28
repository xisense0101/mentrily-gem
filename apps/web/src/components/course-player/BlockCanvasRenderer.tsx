'use client';

import { useMemo, type ReactNode } from 'react';
import { deriveUnitExperienceProfile, type LessonBlock } from '@mentrily/contracts';
import type { SubmitCourseUnitResult } from '@/lib/courses/repository-parsers';
import { CodeWorkspace } from './CodeWorkspace';
import { NotebookWorkspace } from './NotebookWorkspace';
import { QuizAndResponseSection, type UnitSubmissionPayload } from './QuizAndResponseSection';
import { ResizableLearnerSplit } from './ResizableLearnerSplit';
import { SupportingBlock } from './SupportingBlock';
import { WebWorkspace } from './WebWorkspace';

export type { UnitSubmissionPayload } from './QuizAndResponseSection';

export interface BlockCanvasRendererProps {
  blocks: LessonBlock[];
  title: string;
  unitId?: string;
  demoMode?: boolean;
  workspaceSlug?: string;
  onComplete?: () => void | Promise<void>;
  onSubmitUnit?: (
    payload: UnitSubmissionPayload,
  ) => Promise<SubmitCourseUnitResult | null | void> | SubmitCourseUnitResult | null | void;
  onAttemptRecorded?: (attempt: { summary: string; passed: boolean; timestamp: string }) => void;
  leftHeader?: ReactNode;
  leftFooter?: ReactNode;
  activeTab?: 'question' | 'attempts';
  attemptsPanel?: ReactNode;
}

function SecondaryLabBlock({
  block,
  unitId,
  demoMode,
  onAttemptRecorded,
}: {
  block: LessonBlock;
  unitId?: string;
  demoMode?: boolean;
  onAttemptRecorded?: (attempt: { summary: string; passed: boolean; timestamp: string }) => void;
}) {
  if (block.type === 'code') {
    return (
      <div className="overflow-hidden rounded-2xl border border-border">
        <CodeWorkspace
          unitId={unitId}
          demoMode={demoMode}
          language={block.language}
          initialCode={block.starterCode}
          expectedStdout={block.expectedStdout}
          testCases={block.testCases}
          onAttemptRecorded={onAttemptRecorded}
        />
      </div>
    );
  }
  if (block.type === 'notebook') {
    return (
      <div className="overflow-hidden rounded-2xl border border-border">
        <NotebookWorkspace block={block} onAttemptRecorded={onAttemptRecorded} />
      </div>
    );
  }
  if (block.type === 'web') {
    return (
      <div className="overflow-hidden rounded-2xl border border-border">
        <WebWorkspace block={block} />
      </div>
    );
  }
  return null;
}

export function BlockCanvasRenderer({
  blocks,
  title,
  unitId,
  demoMode,
  workspaceSlug,
  onComplete,
  onSubmitUnit,
  onAttemptRecorded,
  leftHeader,
  leftFooter,
  activeTab = 'question',
  attemptsPanel,
}: BlockCanvasRendererProps) {
  const profile = deriveUnitExperienceProfile(blocks);

  const primary = useMemo(
    () =>
      blocks.find((block) =>
        profile === 'WEB'
          ? block.type === 'web'
          : profile === 'NOTEBOOK'
            ? block.type === 'notebook'
            : profile === 'CODING'
              ? block.type === 'code'
              : profile === 'MCQ' || profile === 'MULTI_SELECT'
                ? block.type === 'quiz'
                : profile === 'DESCRIPTIVE'
                  ? block.type === 'open_ended'
                  : profile === 'CYBER_LAB'
                    ? block.type === 'cyber_lab'
                    : profile === 'AI_LAB'
                      ? block.type === 'ai_lab'
                  : false,
      ),
    [blocks, profile],
  );

  const profileLabel = profile.replaceAll('_', ' ');

  if (profile === 'READING') {
    return (
      <div className="flex h-full min-h-0 flex-col bg-surface">
        {leftHeader}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {activeTab === 'attempts' && attemptsPanel ? (
            <div className="mx-auto max-w-3xl px-5 py-6">{attemptsPanel}</div>
          ) : (
            <article className="mx-auto max-w-3xl space-y-5 px-5 py-6 sm:px-8">
              <div>
                <span className="rounded-full bg-accent-lavender px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-primary">
                  {profileLabel}
                </span>
                <h1 className="mt-2 font-display text-2xl font-black text-foreground sm:text-3xl">{title}</h1>
                <div className="mt-3 h-1 w-14 rounded-full bg-primary" />
              </div>
              {blocks.map((block) => (
                <SupportingBlock
                  key={block.id}
                  block={block}
                  unitId={unitId}
                  workspaceSlug={workspaceSlug}
                />
              ))}
              <button
                type="button"
                onClick={onComplete}
                className="min-h-10 rounded-xl bg-primary px-5 text-xs font-bold text-primary-foreground shadow-xs transition hover:-translate-y-0.5 hover:opacity-95 active:scale-95"
              >
                Mark complete
              </button>
            </article>
          )}
        </div>
        {leftFooter}
      </div>
    );
  }

  const isQuizOrDescriptive = profile === 'MCQ' || profile === 'MULTI_SELECT' || profile === 'DESCRIPTIVE';
  const remainingBlocks = blocks.filter((block) => block.id !== primary?.id);
  const promptSupportingBlocks = isQuizOrDescriptive
    ? remainingBlocks.filter((b) => b.type !== 'quiz' && b.type !== 'open_ended')
    : remainingBlocks;

  const hasSecondaryQuizzesInCodeMode =
    !isQuizOrDescriptive && remainingBlocks.some((b) => b.type === 'quiz' || b.type === 'open_ended');

  const promptPane = (
    <section className="flex h-full min-h-0 flex-col bg-surface">
      {leftHeader}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5 sm:py-5">
        {activeTab === 'attempts' && attemptsPanel ? (
          attemptsPanel
        ) : (
          <>
            <span className="rounded-full bg-accent-lavender px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-primary">
              {profileLabel}
            </span>
            <h1 className="mt-2 font-display text-xl font-black leading-snug text-foreground sm:text-2xl">
              {title}
            </h1>
            <div className="mt-3 h-1 w-12 rounded-full bg-primary" />
            <div className="mt-4 space-y-4">
              {promptSupportingBlocks.map((block) => {
                if (block.type === 'quiz' || block.type === 'open_ended') {
                  return null;
                }
                if (block.type === 'code' || block.type === 'web' || block.type === 'notebook') {
                  return (
                    <SecondaryLabBlock
                      key={block.id}
                      block={block}
                      unitId={unitId}
                      demoMode={demoMode}
                      onAttemptRecorded={onAttemptRecorded}
                    />
                  );
                }
                return (
                  <SupportingBlock
                    key={block.id}
                    block={block}
                    unitId={unitId}
                    workspaceSlug={workspaceSlug}
                  />
                );
              })}

              {hasSecondaryQuizzesInCodeMode && (
                <div className="border-t border-border pt-4">
                  <QuizAndResponseSection
                    blocks={remainingBlocks}
                    onSubmitUnit={onSubmitUnit}
                    onComplete={onComplete}
                    onAttemptRecorded={onAttemptRecorded}
                    compact
                  />
                </div>
              )}
            </div>
          </>
        )}
      </div>
      {leftFooter}
    </section>
  );

  const workspacePane = (
    <section
      className={`min-w-0 flex-1 overflow-y-auto bg-[#fbfaf8] ${
        isQuizOrDescriptive ? 'p-3 sm:p-5' : ''
      }`}
    >
      {isQuizOrDescriptive && (
        <QuizAndResponseSection
          blocks={blocks}
          onSubmitUnit={onSubmitUnit}
          onComplete={onComplete}
          onAttemptRecorded={onAttemptRecorded}
        />
      )}
      {profile === 'CODING' && primary?.type === 'code' && (
        <CodeWorkspace
          unitId={unitId}
          demoMode={demoMode}
          language={primary.language}
          initialCode={primary.starterCode}
          expectedStdout={primary.expectedStdout}
          testCases={primary.testCases}
          onSubmitPassed={onComplete}
          onAttemptRecorded={onAttemptRecorded}
        />
      )}
      {profile === 'NOTEBOOK' && primary?.type === 'notebook' && (
        <NotebookWorkspace
          block={primary}
          onSubmitPassed={onComplete}
          onAttemptRecorded={onAttemptRecorded}
        />
      )}
      {profile === 'WEB' && primary?.type === 'web' && <WebWorkspace block={primary} />}
      {(profile === 'CYBER_LAB' || profile === 'AI_LAB') && primary && (
        <div className="p-4 sm:p-6">
          <SupportingBlock block={primary} />
        </div>
      )}
    </section>
  );

  return (
    <ResizableLearnerSplit
      prompt={promptPane}
      workspace={workspacePane}
      promptLabel="Question"
      workspaceLabel={
        profile === 'MCQ' || profile === 'MULTI_SELECT'
          ? 'Answer'
          : profile === 'DESCRIPTIVE'
            ? 'Response'
            : 'Workspace'
      }
      initialPromptPercent={
        profile === 'CODING' || profile === 'WEB' || profile === 'NOTEBOOK' ? 38 : 44
      }
    />
  );
}
