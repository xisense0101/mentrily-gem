import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/ssr/ArrowLeft';
import { AppShell } from '@/components/shell/AppShell';
import { getCourseWorkspaceViewForRequest } from '@/lib/courses/server';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import type { WorkspaceNavContext } from '@/lib/workspace-context';
import { canAccessWorkspaceArea, findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';
import { CourseStudioPlayer, type CourseStorageAsset } from './CourseStudioPlayer';

export const dynamic = 'force-dynamic';

export default async function WorkspaceCourseDetailPage({
  params,
}: {
  params: Promise<{ slug: string; courseId: string }>;
}) {
  const { slug, courseId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(courseId)) notFound();

  const directory = await getWorkspaceDirectory();
  if (directory.mode !== 'live' || !getSupabaseConfig()) {
    notFound();
  }

  let workspace = findAccessibleWorkspace(directory, slug);
  const supabase = await createSupabaseServerClient();

  if (!workspace?.organizationId) {
    const { data: orgRow } = await supabase
      .from('organizations')
      .select('id, slug, name, workspace_type, max_seats')
      .eq('slug', slug)
      .maybeSingle();

    if (!orgRow) notFound();
    workspace = {
      organizationId: String(orgRow.id),
      slug: String(orgRow.slug),
      name: String(orgRow.name),
      workspaceType: (orgRow.workspace_type as WorkspaceNavContext['workspaceType']) ?? 'creator',
      role: 'member',
      maxSeats: Number(orgRow.max_seats ?? 25),
      usedSeats: null,
    };
  }

  const view = await getCourseWorkspaceViewForRequest(workspace.organizationId!, courseId);
  if (!view) notFound();

  const isAuthor = canAccessWorkspaceArea(workspace, 'builder');
  const assets: CourseStorageAsset[] = [];
  try {
    const folderPrefix = `${workspace.organizationId}/${courseId}`;
    const { data: fileRows } = await supabase.storage.from('mentrily-assets').list(folderPrefix, { limit: 20 });
    if (Array.isArray(fileRows) && fileRows.length > 0) {
      for (const file of fileRows) {
        if (!file.name || file.name.startsWith('.')) continue;
        const fullPath = `${folderPrefix}/${file.name}`;
        const { data: signed } = await supabase.storage.from('mentrily-assets').createSignedUrl(fullPath, 3600);
        assets.push({
          name: file.name,
          path: fullPath,
          signedUrl: signed?.signedUrl ?? null,
        });
      }
    }
  } catch {
    // Storage asset listing is optional and non-fatal
  }

  return (
    <AppShell workspace={workspace} workspaces={directory.workspaces.length > 0 ? directory.workspaces : [workspace]}>
      <div className="space-y-5">
        <div className="glass-card p-6">
          <Link
            href={isAuthor ? `/w/${workspace.slug}/builder` : '/marketplace'}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
          >
            <ArrowLeftIcon weight="bold" className="size-3.5" />
            {isAuthor ? 'Back to Course Builder' : 'Back to Marketplace'}
          </Link>
          <h1 className="mt-2 font-display text-3xl font-bold">{view.course.title}</h1>
          <p className="mt-1 text-sm text-muted-ink">
            {view.course.description || 'Modular Mentrily course workspace.'}
          </p>
        </div>

        <CourseStudioPlayer
          workspaceSlug={workspace.slug}
          course={view.course}
          isAuthor={isAuthor}
          isEnrolled={view.isEnrolled}
          completedUnitIds={view.completedUnitIds}
          assets={assets}
        />
      </div>
    </AppShell>
  );
}
