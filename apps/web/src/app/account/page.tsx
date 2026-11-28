import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowRight';
import { BuildingsIcon } from '@phosphor-icons/react/dist/ssr/Buildings';
import { SignOutIcon } from '@phosphor-icons/react/dist/ssr/SignOut';
import { signOutAction } from '@/app/sign-in/actions';
import { AppShell } from '@/components/shell/AppShell';
import { EditorialIllustration, type EditorialIllustrationName } from '@/components/illustrations/EditorialIllustration';
import { AppIcon } from '@/components/icons/AppIcon';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';
import { AccountRecoveryPanel } from './AccountRecoveryPanel';
import { CreateWorkspaceForm } from './CreateWorkspaceForm';

const WORKSPACE_VISUALS: Record<string, { illustration: EditorialIllustrationName; cardBg: string }> = {
  personal: { illustration: 'learning', cardBg: 'bg-accent-peach/75' },
  creator: { illustration: 'educator', cardBg: 'bg-accent-lavender/75' },
  partner: { illustration: 'education', cardBg: 'bg-accent-sage/85' },
  enterprise: { illustration: 'hire', cardBg: 'bg-accent-lavender/65' },
};

export default async function AccountDirectoryPage({
  searchParams,
}: {
  searchParams: Promise<{ recovery?: string }>;
}) {
  const [directory, resolvedSearchParams] = await Promise.all([
    getWorkspaceDirectory(),
    searchParams,
  ]);
  if (directory.mode === 'unauthenticated') redirect('/sign-in?next=/account');
  if (directory.mode === 'unconfigured') redirect('/sign-in?error=auth_unconfigured');
  const { workspaces } = directory;
  const isRecovery = resolvedSearchParams.recovery === '1';

  if (workspaces.length === 0) {
    return (
      <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center gap-6 px-6 py-10">
        {isRecovery && <AccountRecoveryPanel />}
        <section className="glass-card grid gap-8 p-6 sm:p-8 md:grid-cols-[0.9fr_1.1fr] md:items-center">
          <div className="flex flex-col items-center text-center md:items-start md:text-left">
            <EditorialIllustration name="collaboration" className="h-44 w-auto" />
            <h1 className="mt-4 font-display text-3xl font-bold">No workspaces yet</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-ink">
              Your account is signed in cleanly. Provision your first Mentrily workspace here with Postgres RLS seat
              isolation, or return home while waiting for a team invitation.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Link
                href="/"
                className="inline-flex min-h-11 items-center rounded-xl border border-border bg-surface px-4 text-xs font-bold text-foreground"
              >
                Return home
              </Link>
              <form action={signOutAction}>
                <button
                  type="submit"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-surface px-4 text-xs font-bold text-foreground transition hover:bg-surface-muted"
                >
                  <SignOutIcon weight="duotone" className="size-4 text-accent-warm" />
                  Sign out
                </button>
              </form>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-surface p-5 shadow-sm">
            <div className="mb-4 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-primary">
              <BuildingsIcon weight="duotone" className="size-4" /> Create First Workspace
            </div>
            <CreateWorkspaceForm />
          </div>
        </section>
      </main>
    );
  }

  return (
    <AppShell workspace={workspaces[0]!} workspaces={workspaces}>
      <div className="space-y-6">
        {isRecovery && <AccountRecoveryPanel />}
        <div className="glass-card grid gap-6 p-6 sm:p-8 md:grid-cols-[1fr_auto] md:items-center">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-lavender px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-primary">
              <AppIcon icon="logos:supabase-icon" className="size-3.5" /> Multi-Role Workspaces
            </span>
            <h1 className="mt-3 font-display text-4xl font-bold">Your Spaces</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-ink">
              {directory.mode === 'preview'
                ? 'Explore sample learner, creator, partner, and hiring workspaces. These are preview data.'
                : 'Choose a workspace you belong to and continue your courses, teaching, or team work.'}
            </p>
          </div>
          <EditorialIllustration name="collaboration" accent="warm" className="h-36 w-auto shrink-0 sm:h-40" />
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {workspaces.map((ws) => {
            const visual = WORKSPACE_VISUALS[ws.workspaceType] ?? WORKSPACE_VISUALS.personal!;
            const pct = ws.usedSeats === null ? null : Math.min(100, Math.round((ws.usedSeats / ws.maxSeats) * 100));
            return (
              <Link key={ws.slug} href={`/w/${ws.slug}`} className={`mentori-pastel-card flex flex-col gap-4 p-5 sm:flex-row sm:items-center ${visual.cardBg}`}>
                <EditorialIllustration
                  name={visual.illustration}
                  accent={ws.workspaceType === 'personal' || ws.workspaceType === 'partner' ? 'warm' : 'primary'}
                  className="h-20 w-24 shrink-0 self-start sm:self-center"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wider text-accent-warm">
                    <span>{ws.workspaceType}</span>
                    <span>Role: {ws.role}</span>
                  </div>
                  <h2 className="mt-1 truncate font-display text-2xl font-bold">{ws.name}</h2>
                  <div className="mt-2 flex items-center justify-between text-xs text-muted-ink">
                    <span className="truncate font-mono text-[11px]">
                      {ws.customHostname ?? (ws.isPreview ? `${ws.slug}.mentrily.com` : `/w/${ws.slug}`)}
                    </span>
                    <span className="inline-flex items-center gap-1 font-bold text-primary">
                      {ws.usedSeats === null ? `${ws.maxSeats} seat capacity` : `${ws.usedSeats}/${ws.maxSeats} seats`}{' '}
                      <ArrowRightIcon weight="bold" className="size-3" />
                    </span>
                  </div>
                  {pct !== null && (
                    <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/75">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                    </div>
                  )}
                </div>
              </Link>
            );
          })}
        </div>

        {directory.mode === 'live' && (
          <section className="glass-card p-6 sm:p-7">
            <div className="mb-4 flex items-center gap-2">
              <BuildingsIcon weight="duotone" className="size-5 text-primary" />
              <h2 className="font-display text-2xl font-bold">Provision New Workspace</h2>
            </div>
            <CreateWorkspaceForm />
          </section>
        )}
      </div>
    </AppShell>
  );
}
