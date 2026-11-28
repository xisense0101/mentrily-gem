import { ExamPageRouter } from '@/components/exam/ExamPageRouter';
import { loadExamPageContext } from './load-exam-context';

export default async function WorkspaceExamPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const resolvedSearch = searchParams ? await searchParams : {};
  const ctx = await loadExamPageContext(slug, resolvedSearch);

  return (
    <ExamPageRouter
      workspace={ctx.workspace}
      workspaces={ctx.directory.workspaces}
      userId={ctx.userId}
      isLiveWorkspace={ctx.directory.mode === 'live'}
      initialView={ctx.initialView}
      assessment={ctx.assessment}
      initialExamSession={ctx.initialExamSession}
      initialSandboxSession={ctx.initialSandboxSession}
      initialAuditEvents={ctx.initialAuditEvents}
    />
  );
}
