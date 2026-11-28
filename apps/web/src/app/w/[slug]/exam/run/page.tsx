import { ModularExamWorkspace } from '@/components/exam/ModularExamWorkspace';
import { loadExamPageContext } from '../load-exam-context';

export default async function StandaloneExamRunPage({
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
    <div className="min-h-dvh w-full bg-background text-foreground">
      <ModularExamWorkspace
        workspaceSlug={ctx.workspace.slug}
        organizationId={ctx.workspace.organizationId}
        userId={ctx.userId}
        userRole={ctx.workspace.role}
        isLiveWorkspace={ctx.directory.mode === 'live'}
        assessment={ctx.assessment}
        initialSession={ctx.initialExamSession}
      />
    </div>
  );
}
