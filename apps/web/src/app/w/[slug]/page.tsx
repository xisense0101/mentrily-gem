import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowRight';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { SlidersHorizontalIcon } from '@phosphor-icons/react/dist/ssr/SlidersHorizontal';
import { SparkleIcon } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { UsersThreeIcon } from '@phosphor-icons/react/dist/ssr/UsersThree';
import { AppShell } from '@/components/shell/AppShell';
import { EditorialIllustration, type EditorialIllustrationName } from '@/components/illustrations/EditorialIllustration';
import { AppIcon } from '@/components/icons/AppIcon';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import { canAccessWorkspaceArea, findAccessibleWorkspace } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';

const WORKSPACE_ILLUSTRATION: Record<string, EditorialIllustrationName> = {
  personal: 'learning',
  creator: 'educator',
  partner: 'collaboration',
  enterprise: 'hire',
};

export default async function WorkspaceHubPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const directory = await getWorkspaceDirectory();
  const workspace = findAccessibleWorkspace(directory, slug);
  if (!workspace) notFound();

  let usedSeats = workspace.usedSeats;
  let coursesList: Array<{ id: string; title: string; status: string; visibility: string }> = [];

  if (directory.mode === 'live' && workspace.organizationId && getSupabaseConfig()) {
    try {
      const supabase = await createSupabaseServerClient();
      const [seatRes, coursesRes] = await Promise.all([
        supabase
          .from('organization_memberships')
          .select('*', { count: 'exact', head: true })
          .eq('organization_id', workspace.organizationId)
          .eq('seat_consumed', true),
        supabase
          .from('courses')
          .select('id, title, status, visibility')
          .eq('organization_id', workspace.organizationId)
          .order('updated_at', { ascending: false })
          .limit(4),
      ]);
      if (typeof seatRes.count === 'number') {
        usedSeats = seatRes.count;
      }
      if (Array.isArray(coursesRes.data)) {
        coursesList = coursesRes.data.map((c) => {
          const r = c as Record<string, unknown>;
          return {
            id: String(r.id),
            title: String(r.title),
            status: String(r.status),
            visibility: String(r.visibility),
          };
        });
      }
    } catch {
      // Non-fatal fallback
    }
  }

  const illustration = WORKSPACE_ILLUSTRATION[workspace.workspaceType] ?? 'learning';

  return (
    <AppShell workspace={workspace} workspaces={directory.workspaces}>
      <div className="space-y-6">
        <div className="glass-card grid gap-6 p-6 sm:p-8 md:grid-cols-[1fr_auto] md:items-center">
          <div className="min-w-0 space-y-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-peach px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-accent-warm">
              {workspace.workspaceType} Workspace · Role: {workspace.role}
            </span>
            <h1 className="font-display text-4xl font-bold">{workspace.name}</h1>
            <p className="max-w-lg text-sm text-muted-ink">
              {workspace.isPreview
                ? 'Explore the tools available to this workspace. The name, role, seat count, and hostname shown here are sample data.'
                : 'Open your courses, labs, assessments, and team tools from this workspace.'}
            </p>
            {canAccessWorkspaceArea(workspace, 'builder') && (
              <div className="pt-1">
                <Link
                  href={`/w/${workspace.slug}/builder`}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary px-5 text-xs font-bold text-primary-foreground shadow-sm"
                >
                  <SparkleIcon weight="duotone" className="size-4" /> Launch AI Course Builder
                  <ArrowRightIcon weight="bold" className="size-3.5" />
                </Link>
              </div>
            )}
          </div>
          <EditorialIllustration
            name={illustration}
            accent={workspace.workspaceType === 'enterprise' ? 'warm' : 'primary'}
            className="h-40 w-auto shrink-0"
          />
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div className="mentori-pastel-card bg-accent-lavender/70 p-5">
            <div className="flex items-center gap-2 text-xs font-bold text-muted-ink">
              <UsersThreeIcon weight="duotone" className="size-4 text-primary" />
              <span>Allocated Seats</span>
            </div>
            <div className="mt-2 font-display text-3xl font-bold">
              {usedSeats === null ? `0 / ${workspace.maxSeats}` : `${usedSeats} / ${workspace.maxSeats}`}
            </div>
            <p className="mt-1 text-xs text-muted-ink">
              {workspace.isPreview ? 'Illustrative capacity for this workspace preview.' : 'Enforced atomically in Postgres RPC.'}
            </p>
          </div>

          <div className="mentori-pastel-card bg-accent-peach/75 p-5">
            <div className="flex items-center gap-2 text-xs font-bold text-muted-ink">
              <AppIcon icon="logos:cloudflare-icon" className="size-4" />
              <span>{workspace.customHostname ? 'Custom hostname' : 'Workspace address'}</span>
            </div>
            <div className="mt-2 font-mono text-sm font-bold">
              {workspace.customHostname ?? (workspace.isPreview ? `${workspace.slug}.mentrily.com` : `/w/${workspace.slug}`)}
            </div>
            <p className="mt-1 text-xs text-muted-ink">
              {workspace.isPreview ? 'Example address. Custom domains need setup before use.' : 'Your workspace route.'}
            </p>
          </div>

          <div className="mentori-pastel-card bg-accent-sage/85 p-5">
            <div className="text-xs font-bold text-muted-ink">Quick Links</div>
            <div className="mt-3 flex flex-wrap gap-2 text-xs font-bold">
              {canAccessWorkspaceArea(workspace, 'builder') && (
                <Link
                  href={`/w/${workspace.slug}/builder`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/80 px-3 py-2 text-primary"
                >
                  <SparkleIcon weight="duotone" className="size-3.5" /> Builder
                </Link>
              )}
              <Link
                href={`/w/${workspace.slug}/exam`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/80 px-3 py-2 text-accent-warm"
              >
                <ShieldCheckIcon weight="duotone" className="size-3.5" /> Exam Lab
              </Link>
              {canAccessWorkspaceArea(workspace, 'admin') && (
                <Link
                  href={`/w/${workspace.slug}/admin`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/80 px-3 py-2"
                >
                  <SlidersHorizontalIcon weight="duotone" className="size-3.5" /> Admin
                </Link>
              )}
            </div>
          </div>
        </div>

        {coursesList.length > 0 && (
          <section className="glass-card p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-2xl font-bold">Recent Workspace Courses</h2>
              <Link href={`/w/${workspace.slug}/builder`} className="text-xs font-bold text-primary hover:underline">
                View all in Builder
              </Link>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {coursesList.map((course) => (
                <Link
                  key={course.id}
                  href={`/w/${workspace.slug}/courses/${course.id}`}
                  className="flex items-center justify-between rounded-xl border border-border bg-surface px-4 py-3 text-xs transition hover:border-primary/40"
                >
                  <div>
                    <div className="font-display text-sm font-bold">{course.title}</div>
                    <div className="mt-0.5 text-muted-ink capitalize">{course.status} · {course.visibility}</div>
                  </div>
                  <ArrowRightIcon weight="bold" className="size-4 text-primary" />
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
