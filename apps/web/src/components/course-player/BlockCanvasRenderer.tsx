'use client';

import { useMemo } from 'react';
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
  onComplete?: () => void | Promise<void>;
  onSubmitUnit?: (
    payload: UnitSubmissionPayload,
  ) => Promise<SubmitCourseUnitResult | null | void> | SubmitCourseUnitResult | null | void;
  onAttemptRecorded?: (attempt: { summary: string; passed: boolean; timestamp: string }) => void;
}

function SecondaryLabBlock({
  block,
  onAttemptRecorded,
}: {
  block: LessonBlock;
  onAttemptRecorded?: (attempt: { summary: string; passed: boolean; timestamp: string }) => void;
}) {
  if (block.type === 'code') {
    return (
      <div className="overflow-hidden rounded-2xl border border-border">
        <CodeWorkspace
          language={block.language}
          initialCode={block.starterCode}
          expectedStdout={block.expectedStdout}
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
  onComplete,
  onSubmitUnit,
  onAttemptRecorded,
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
                  : false,
      ),
    [blocks, profile],
  );

  const profileLabel = profile.replaceAll('_', ' ');

  if (profile === 'READING') {
    return (
      <article className="mx-auto max-w-4xl space-y-6 px-5 py-8 sm:px-8">
        <div>
          <span className="rounded-full bg-accent-lavender px-3 py-1 text-[10px] font-black uppercase tracking-wider text-primary">
            {profileLabel}
          </span>
          <h1 className="mt-3 font-display text-3xl font-black text-foreground">{title}</h1>
          <div className="mt-4 h-1.5 w-16 rounded-full bg-primary" />
        </div>
        {blocks.map((block) => (
          <SupportingBlock key={block.id} block={block} />
        ))}
        <button
          type="button"
          onClick={onComplete}
          className="min-h-11 rounded-xl bg-primary px-6 text-sm font-bold text-primary-foreground shadow-xs hover:opacity-95"
        >
          Mark complete
        </button>
      </article>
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
    <section className="h-full overflow-y-auto bg-surface px-5 py-7 sm:px-7 lg:px-8">
      <span className="rounded-full bg-accent-lavender px-3 py-1 text-[10px] font-black uppercase tracking-wider text-primary">
        {profileLabel}
      </span>
      <h1 className="mt-3 font-display text-2xl font-black leading-tight text-foreground sm:text-3xl">
        {title}
      </h1>
      <div className="mt-4 h-1 w-14 rounded-full bg-primary" />
      <div className="mt-6 space-y-5">
        {promptSupportingBlocks.map((block) => {
          if (block.type === 'quiz' || block.type === 'open_ended') {
            return null;
          }
          if (block.type === 'code' || block.type === 'web' || block.type === 'notebook') {
            return <SecondaryLabBlock key={block.id} block={block} onAttemptRecorded={onAttemptRecorded} />;
          }
          return <SupportingBlock key={block.id} block={block} />;
        })}

        {hasSecondaryQuizzesInCodeMode && (
          <div className="border-t border-border pt-5">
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
    </section>
  );

  const workspacePane = (
    <section
      className={`min-w-0 flex-1 overflow-y-auto bg-[#fbfaf8] ${
        isQuizOrDescriptive ? 'p-4 sm:p-6' : ''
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
          language={primary.language}
          initialCode={primary.starterCode}
          expectedStdout={primary.expectedStdout}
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
