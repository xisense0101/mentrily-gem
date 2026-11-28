import { notFound } from 'next/navigation';
import { SparkleIcon } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { AppShell } from '@/components/shell/AppShell';
import { AiCourseBuilderWorkspace } from '@/components/builder/AiCourseBuilderWorkspace';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import { EditorialHighlight } from '@/components/ui/MentoriHighlights';
import { AppIcon } from '@/components/icons/AppIcon';
import { CourseRepositoryError, type CourseSummary } from '@/lib/courses/repository';
import { listCreatorCoursesForRequest } from '@/lib/courses/server';
import { canAccessWorkspaceArea, findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';
import { CreatorCourseLibrary } from './CreatorCourseLibrary';

export default async function WorkspaceBuilderPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const directory = await getWorkspaceDirectory();
  const workspace = findAccessibleWorkspace(directory, slug);
  if (!workspace || !canAccessWorkspaceArea(workspace, 'builder')) notFound();

  let courses: CourseSummary[] = [];
  let loadError: string | undefined;
  const isLiveWorkspace = directory.mode === 'live' && Boolean(workspace.organizationId);
  if (isLiveWorkspace && workspace.organizationId) {
    try {
      courses = await listCreatorCoursesForRequest(workspace.organizationId);
    } catch (error) {
      loadError = error instanceof CourseRepositoryError ? error.message : 'Courses could not be loaded.';
    }
  }

  return (
    <AppShell workspace={workspace} workspaces={directory.workspaces}>
      <div className="space-y-5">
        <div className="glass-card grid gap-6 p-6 md:grid-cols-[1fr_auto] md:items-center">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-lavender px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-primary">
              <SparkleIcon weight="duotone" className="size-3.5" /> Dual-Mode Course Studio · {workspace.name}
            </span>
            <h1 className="mt-2.5 font-display text-3xl font-bold">Reimagined AI Course Builder</h1>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-ink">
              Capture 3-click intent, review and lock generated outlines behind a{' '}
              <EditorialHighlight>human pause gate</EditorialHighlight>, switch seamlessly between @dnd-kit outline and
              React Flow mindmap, and edit rich lessons in TipTap v3.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] font-semibold text-muted-ink">
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-surface-muted px-2.5 py-1">
                <AppIcon icon="logos:vercel-ai-sdk" className="size-4" /> AI SDK v7 Output.object
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-surface-muted px-2.5 py-1">
                <AppIcon icon="logos:openai-icon" className="size-3.5" /> Omniroute / Local Fallback
              </span>
            </div>
          </div>

          <EditorialIllustration
            name="designer-mindset"
            accent="primary"
            className="h-36 w-auto shrink-0 sm:h-40"
          />
        </div>
        {isLiveWorkspace && (
          <CreatorCourseLibrary workspaceSlug={workspace.slug} courses={courses} loadError={loadError} />
        )}
        <AiCourseBuilderWorkspace
          workspaceSlug={workspace.slug}
          organizationId={workspace.organizationId}
          isLiveWorkspace={isLiveWorkspace}
        />
      </div>
    </AppShell>
  );
}
