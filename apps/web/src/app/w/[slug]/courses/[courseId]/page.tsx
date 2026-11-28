import Link from 'next/link';
import { notFound } from 'next/navigation';
import { deriveUnitKindFromBlocks } from '@mentrily/contracts';
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/ssr/ArrowLeft';
import { SignInIcon } from '@phosphor-icons/react/dist/ssr/SignIn';
import { CoursePreviewPlayer, type CoursePreviewSection } from '@/components/course-player/CoursePreviewPlayer';
import { SEEDED_PREVIEW_SECTIONS } from '@/components/course-player/demo-course';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import { AppShell } from '@/components/shell/AppShell';
import { getCourseSyllabusPreview, type CourseStructure } from '@/lib/courses/repository';
import { getCourseWorkspaceViewForRequest } from '@/lib/courses/server';
import { loadPublicMarketplaceCourseById } from '@/lib/courses/storage-urls.server';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import { DEFAULT_WORKSPACES, resolveWorkspaceContext, type WorkspaceNavContext } from '@/lib/workspace-context';
import { canAccessWorkspaceArea, findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';
import { CourseStudioPlayer, type CourseStorageAsset } from './CourseStudioPlayer';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f-]{36}$/i;

function buildLocalPreviewCourse(courseId: string, organizationId: string): CourseStructure {
  return {
    id: courseId,
    organizationId,
    slug: 'preview-course',
    title: 'Defend the API · Interactive Course',
    description: 'Local preview workspace backed by browser localStorage.',
    category: 'cybersecurity',
    status: 'draft',
    visibility: 'marketplace',
    priceCents: 0,
    currency: 'usd',
    currentRevision: 1,
    updatedAt: new Date().toISOString(),
    modules: SEEDED_PREVIEW_SECTIONS.map((section, sIdx) => ({
      id: section.id,
      title: section.title,
      summary: `${section.units.length} interactive lessons`,
      position: sIdx,
      units: section.units.map((unit, uIdx) => {
        const derived = deriveUnitKindFromBlocks(unit.blocks);
        return {
          id: unit.id,
          moduleId: section.id,
          title: unit.title,
          kind: derived.kind,
          executionProvider: derived.executionProvider,
          status: 'draft',
          content: { blocks: unit.blocks },
          draftContent: { blocks: unit.blocks },
          blocks: unit.blocks,
          draftBlocks: unit.blocks,
          estimatedMinutes: unit.estimatedMinutes,
          position: uIdx,
        };
      }),
    })),
  };
}

export default async function WorkspaceCourseDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; courseId: string }>;
  searchParams: Promise<{ unit?: string }>;
}) {
  const { slug, courseId } = await params;
  const { unit } = await searchParams;

  const directory = await getWorkspaceDirectory();
  const hasSupabase = Boolean(getSupabaseConfig());

  if (!hasSupabase || directory.mode === 'preview') {
    if (directory.mode === 'unconfigured') notFound();
    const previewWorkspace =
      findAccessibleWorkspace(directory, slug) ?? resolveWorkspaceContext(slug) ?? DEFAULT_WORKSPACES[1]!;
    const previewCourse = buildLocalPreviewCourse(
      courseId,
      previewWorkspace.organizationId ?? '00000000-0000-4000-8000-000000000001',
    );
    const isAuthor = canAccessWorkspaceArea(previewWorkspace, 'builder');

    return (
      <AppShell
        workspace={previewWorkspace}
        workspaces={directory.workspaces.length > 0 ? directory.workspaces : DEFAULT_WORKSPACES}
      >
        <div className="space-y-5">
          <div className="glass-card p-6">
            <Link
              href={isAuthor ? `/w/${previewWorkspace.slug}/builder` : '/marketplace'}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
            >
              <ArrowLeftIcon weight="bold" className="size-3.5" />
              {isAuthor ? 'Back to Course Builder' : 'Back to Marketplace'}
            </Link>
            <h1 className="mt-2 font-display text-3xl font-bold">{previewCourse.title}</h1>
            <p className="mt-1 text-sm text-muted-ink">{previewCourse.description}</p>
          </div>

          <CourseStudioPlayer
            workspaceSlug={previewWorkspace.slug}
            course={previewCourse}
            isAuthor={isAuthor}
            isEnrolled={true}
            completedUnitIds={[]}
            assets={[]}
            initialUnitId={unit}
            localPreview={true}
            isAuthenticated={false}
          />
        </div>
      </AppShell>
    );
  }

  if (!UUID_RE.test(courseId)) notFound();

  if (directory.mode !== 'live') {
    const matched = await loadPublicMarketplaceCourseById(courseId);
    if (!matched || matched.organizationSlug !== slug) notFound();

    const supabase = await createSupabaseServerClient();
    const syllabusModules = await getCourseSyllabusPreview(supabase, matched.id).catch(() => []);
    const syllabusSections: CoursePreviewSection[] = syllabusModules.map((mod) => ({
      id: mod.id,
      title: mod.title,
      units: mod.units.map((u) => ({
        id: u.id,
        title: u.title,
        estimatedMinutes: u.estimatedMinutes,
        blocks: [],
        locked: true,
        kind: u.kind,
      })),
    }));

    const guestWorkspace: WorkspaceNavContext = {
      slug: matched.organizationSlug,
      name: matched.organizationName,
      workspaceType: 'creator',
      role: 'member',
      maxSeats: 25,
      usedSeats: null,
    };

    return (
      <AppShell workspace={guestWorkspace} workspaces={[guestWorkspace]}>
        <div className="space-y-6">
          <div className="glass-card mx-auto max-w-2xl space-y-5 p-8 text-center">
            {matched.thumbnailUrl ? (
              <img
                src={matched.thumbnailUrl}
                alt={matched.title}
                className="mx-auto h-48 w-full max-w-md rounded-2xl border border-border object-cover"
              />
            ) : (
              <EditorialIllustration name="designer-mindset" accent="primary" className="mx-auto h-40 w-auto" />
            )}
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-primary">
                {matched.organizationName} · Marketplace Course ·{' '}
                {matched.priceCents === 0 ? 'Free' : `$${(matched.priceCents / 100).toFixed(2)}`}
              </p>
              <h1 className="mt-2 font-display text-3xl font-bold">{matched.title}</h1>
              <p className="mt-2 text-sm text-muted-ink">
                Sign in to {matched.priceCents > 0 ? 'purchase' : 'enroll'}, run interactive code &amp; lab exercises,
                and save your progress.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/sign-in"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground shadow-xs"
              >
                <SignInIcon weight="bold" className="size-4" />
                Sign in to Access Course
              </Link>
              <Link
                href="/marketplace"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border px-4 text-sm font-bold text-foreground"
              >
                Back to Marketplace
              </Link>
            </div>
          </div>

          {syllabusSections.length > 0 && (
            <CoursePreviewPlayer
              courseTitle={matched.title}
              sections={syllabusSections}
              className="h-[max(460px,calc(100dvh-20rem))] max-h-[760px]"
            />
          )}
        </div>
      </AppShell>
    );
  }

  let workspace = findAccessibleWorkspace(directory, slug);
  const supabase = await createSupabaseServerClient();

  if (!workspace?.organizationId) {
    // External Marketplace learners are not members of `organizations` (blocked by organizations_read_member),
    // whereas `courses_read` allows reading published marketplace courses directly by courseId.
    const { data: courseRow } = await supabase
      .from('courses')
      .select('id, organization_id')
      .eq('id', courseId)
      .maybeSingle();

    if (!courseRow?.organization_id) notFound();

    const matchedOrg = await loadPublicMarketplaceCourseById(courseId);

    workspace = {
      organizationId: String(courseRow.organization_id),
      slug: matchedOrg?.organizationSlug ?? slug,
      name: matchedOrg?.organizationName ?? 'Marketplace Course',
      workspaceType: 'creator',
      role: 'member',
      maxSeats: 25,
      usedSeats: null,
    };
  }

  const view = await getCourseWorkspaceViewForRequest(workspace.organizationId!, courseId);
  if (!view) notFound();

  const isAuthor = view.isAuthor && canAccessWorkspaceArea(workspace, 'builder');
  const assets: CourseStorageAsset[] = [];
  try {
    const folderPrefix = `${workspace.organizationId}/${courseId}`;
    const { data: fileRows } = await supabase.storage
      .from('mentrily-assets')
      .list(folderPrefix, { limit: 20 });
    if (Array.isArray(fileRows) && fileRows.length > 0) {
      for (const file of fileRows) {
        if (!file.name || file.name.startsWith('.')) continue;
        const fullPath = `${folderPrefix}/${file.name}`;
        const { data: signed } = await supabase.storage
          .from('mentrily-assets')
          .createSignedUrl(fullPath, 3600);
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
    <AppShell
      workspace={workspace}
      workspaces={directory.workspaces.length > 0 ? directory.workspaces : [workspace]}
    >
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
          initialUnitId={unit}
          isAuthenticated={true}
        />
      </div>
    </AppShell>
  );
}
