import Link from 'next/link';
import { ArrowRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowRight';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { SparkleIcon } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { TerminalWindowIcon } from '@phosphor-icons/react/dist/ssr/TerminalWindow';
import { AppShell } from '@/components/shell/AppShell';
import { FirstWinChecklist } from '@/components/onboarding/FirstWinChecklist';
import { PlayTimelineWhiteboard } from '@/components/svg/PlayTimelineWhiteboard';
import { EcosystemBeamShowcase } from '@/components/visuals/EcosystemBeamShowcase';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import { EditorialUnderline } from '@/components/ui/MentoriHighlights';
import { AppIcon } from '@/components/icons/AppIcon';
import { DEFAULT_WORKSPACES } from '@/lib/workspace-context';
import { canAccessWorkspaceArea } from '@/lib/workspace-directory';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const directory = await getWorkspaceDirectory();
  const isLive = directory.mode === 'live' && directory.workspaces.length > 0;
  const workspace = isLive ? directory.workspaces[0]! : DEFAULT_WORKSPACES[0]!;
  const workspaces = isLive ? directory.workspaces : undefined;

  const builderHref = isLive && canAccessWorkspaceArea(workspace, 'builder')
    ? `/w/${workspace.slug}/builder`
    : isLive
      ? `/w/${workspace.slug}`
      : '/w/creator-studio/builder';
  const examHref = isLive ? `/w/${workspace.slug}/exam` : '/w/acme-hiring-team/exam';
  const adminHref = isLive && canAccessWorkspaceArea(workspace, 'admin')
    ? `/w/${workspace.slug}/admin`
    : isLive
      ? `/w/${workspace.slug}`
      : '/w/university-alpha/admin';

  return (
    <AppShell workspace={workspace} workspaces={workspaces}>
      <div className="min-w-0 space-y-7">
        {isLive && (
          <section
            aria-label="Active workspace quick jump"
            className="flex flex-col gap-4 rounded-3xl border border-white/10 bg-[#1c162b] p-5 text-white shadow-[0_14px_34px_rgba(28,22,43,0.16)] sm:flex-row sm:items-center sm:justify-between sm:px-7"
          >
            <div className="min-w-0 space-y-1">
              <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-[#c4b5fd]">
                <AppIcon icon="solar:widget-5-bold-duotone" className="size-4" />
                Active Workspace · {workspace.workspaceType} · {workspace.role.replace('_', ' ')}
              </div>
              <h2 className="truncate font-display text-xl font-bold text-white sm:text-2xl">
                {workspace.name}
              </h2>
              <p className="text-xs text-white/70">
                Jump straight to your live workspace analytics, learner progress, and course studio.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Link
                href={`/w/${workspace.slug}`}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-sm transition hover:opacity-95"
              >
                Open Workspace Dashboard
                <ArrowRightIcon weight="bold" className="size-3.5" />
              </Link>
              {canAccessWorkspaceArea(workspace, 'builder') && (
                <Link
                  href={`/w/${workspace.slug}/builder`}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 text-xs font-bold text-white transition hover:bg-white/15"
                >
                  <SparkleIcon weight="duotone" className="size-4 text-[#c4b5fd]" />
                  Course Studio
                </Link>
              )}
            </div>
          </section>
        )}

        {/* Product scene: course planning and interactive learning */}
        <section className="glass-card p-6 sm:p-8 lg:p-10">
          <div className="grid gap-8 lg:grid-cols-[1.08fr_1fr] lg:items-center">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-2 rounded-full bg-accent-peach px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-accent-warm">
                <AppIcon icon="solar:diploma-verified-bold-duotone" className="size-4" />
                {isLive ? `Active Workspace · ${workspace.name}` : 'Mentrily workspace preview'}
              </div>
              <h1 className="mt-4 font-display text-4xl font-bold leading-[1.06] tracking-[-0.03em] sm:text-5xl">
                Make learning feel alive,{' '}
                <span className="text-accent-warm">
                  <EditorialUnderline>from first lesson to first role.</EditorialUnderline>
                </span>
              </h1>
              <p className="mt-5 max-w-xl text-[15.5px] leading-relaxed text-muted-ink">
                {isLive
                  ? 'Your workspace is connected to Supabase Auth, Postgres RLS, hybrid proctoring transport, and interactive cloud sandboxes.'
                  : 'Explore a calmer place to create courses, practice real skills, and assess what learners can do. Sign in or create an account to persist workspaces.'}
              </p>

              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  href={builderHref}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground shadow-sm transition hover:opacity-95"
                >
                  <SparkleIcon weight="duotone" className="size-[18px]" />
                  {isLive ? 'Open Workspace Studio' : 'Open AI Course Builder'}
                  <ArrowRightIcon weight="bold" className="size-4" />
                </Link>
                <Link
                  href={examHref}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-border bg-background px-5 text-sm font-bold transition hover:bg-surface-muted"
                >
                  <TerminalWindowIcon weight="duotone" className="size-[18px] text-accent-warm" /> Code &amp; Proctoring Lab
                </Link>
              </div>

              <div className="mt-7 grid grid-cols-3 gap-3 border-t border-border pt-5 text-xs">
                <div>
                  <div className="font-display text-lg font-bold text-foreground">Create</div>
                  <div className="text-muted-ink">Shape a course from an idea</div>
                </div>
                <div>
                  <div className="font-display text-lg font-bold text-primary">Practice</div>
                  <div className="text-muted-ink">Work through hands-on labs</div>
                </div>
                <div>
                  <div className="font-display text-lg font-bold text-accent-warm">Prove</div>
                  <div className="text-muted-ink">Show skills with assessments</div>
                </div>
              </div>
            </div>

            <div className="relative flex min-h-[260px] items-center justify-center overflow-hidden rounded-3xl bg-accent-lavender/28 p-4 sm:min-h-[340px] sm:p-8">
              <div aria-hidden="true" className="absolute -right-12 -top-12 size-48 rounded-full border border-primary/10" />
              <div aria-hidden="true" className="absolute -bottom-24 -left-10 size-64 rounded-full border border-accent-warm/10" />
              <EditorialIllustration name="learning" className="relative h-auto w-full max-w-[500px]" label="Learner progressing through an interactive lesson" />
            </div>
          </div>
        </section>

        {/* Action Grid */}
        <section id="quick-actions-grid" className="grid gap-4 md:grid-cols-3">
          <Link href={builderHref} className="mentori-pastel-card flex min-w-0 flex-col bg-accent-peach/80 p-6">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-accent-warm">
              <span>01 / AUTHORING</span>
              <ArrowRightIcon weight="bold" className="size-3.5" />
            </div>
            <EditorialIllustration name="designer-mindset" accent="warm" className="my-4 h-28 w-auto self-center" />
            <h3 className="font-display text-2xl font-bold">AI Course Studio</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-ink">
              Turn a rough idea into a clear learning path, then arrange and publish modules to Marketplace.
            </p>
            <div className="mt-auto pt-4">
              <div className="flex items-center justify-between rounded-xl border border-border/60 bg-background/75 px-3 py-2 text-[11px] font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <SparkleIcon weight="duotone" className="size-4" /> Plan your outline
                </span>
                <span className="text-primary">Outline &lt;-&gt; Graph</span>
              </div>
            </div>
          </Link>

          <Link href={examHref} className="mentori-pastel-card flex min-w-0 flex-col bg-accent-lavender/80 p-6">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-primary">
              <span>02 / ASSESS &amp; HIRE</span>
              <ArrowRightIcon weight="bold" className="size-3.5" />
            </div>
            <EditorialIllustration name="online-test" accent="primary" className="my-4 h-28 w-auto self-center" />
            <h3 className="font-display text-2xl font-bold">Proctored Exam &amp; Code</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-ink">
              Hybrid Supabase Realtime Broadcast + Go WebSocket backup hub paired with multi-language code suites.
            </p>
            <div className="mt-auto pt-4">
              <div className="flex items-center justify-between rounded-xl border border-border/60 bg-background/75 px-3 py-2 text-[11px] font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <AppIcon icon="skill-icons:python-light" className="size-4" />
                  <AppIcon icon="skill-icons:golang" className="size-4" />
                  Coding workspace
                </span>
                <span className="inline-flex items-center gap-1 text-primary">
                  <ShieldCheckIcon weight="duotone" className="size-3.5" /> Live Monitor
                </span>
              </div>
            </div>
          </Link>

          <Link href={adminHref} className="mentori-pastel-card flex min-w-0 flex-col bg-accent-sage/85 p-6">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-foreground/80">
              <span>03 / EXTEND</span>
              <ArrowRightIcon weight="bold" className="size-3.5" />
            </div>
            <EditorialIllustration name="business-analytics" accent="ink" className="my-4 h-28 w-auto self-center" />
            <h3 className="font-display text-2xl font-bold">Partner &amp; Admin</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-ink">
              Manage 7-role workspace seats, Depot.dev Startup builds, scoped API keys, plugins, and connectors.
            </p>
            <div className="mt-auto pt-4">
              <div className="flex items-center justify-between rounded-xl border border-border/60 bg-background/75 px-3 py-2 text-[11px] font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <AppIcon icon="logos:linear-icon" className="size-3.5" />
                  <AppIcon icon="logos:notion-icon" className="size-3.5" />
                  <AppIcon icon="logos:discord-icon" className="size-3.5" />
                  Integrations
                </span>
                <span className="font-semibold text-foreground">Control Plane</span>
              </div>
            </div>
          </Link>
        </section>

        <FirstWinChecklist />

        <section className="glass-card p-6 sm:p-8" aria-label="Platform capabilities overview">
          <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-lavender px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-primary">
                Connected Learning Infrastructure
              </span>
              <h2 className="mt-3 font-display text-3xl font-bold">From browser lessons to cloud labs</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-ink">
                Mentrily connects edge security, multi-tenant Postgres storage, live sandboxes, Remote MCP tools, and
                observability in one modular workflow.
              </p>
            </div>
            <EcosystemBeamShowcase />
          </div>
        </section>

        <PlayTimelineWhiteboard />
      </div>
    </AppShell>
  );
}
