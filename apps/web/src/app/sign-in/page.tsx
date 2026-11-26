import Link from 'next/link';
import { GraduationCapIcon } from '@phosphor-icons/react/dist/ssr/GraduationCap';
import { LockKeyIcon } from '@phosphor-icons/react/dist/ssr/LockKey';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import { AppIcon } from '@/components/icons/AppIcon';
import { getSupabaseConfig } from '@/lib/supabase/server';
import { SignInForm } from './sign-in-form';

export const dynamic = 'force-dynamic';

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const configured = Boolean(getSupabaseConfig());
  const next = (await searchParams).next ?? '/account';

  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center px-6 py-12">
      <Link href="/" className="inline-flex items-center gap-2.5 font-display text-2xl font-bold">
        <span className="grid size-8 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
          <GraduationCapIcon weight="duotone" className="size-5" />
        </span>
        <span>
          mentrily<span className="text-accent-warm">.</span>
        </span>
      </Link>

      <section className="glass-card mt-6 grid overflow-hidden md:grid-cols-[1.15fr_0.85fr]">
        <div className="p-7 sm:p-9">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-peach px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-accent-warm">
            <AppIcon icon="logos:supabase-icon" className="size-3.5" /> Your Mentrily account
          </span>
          <h1 className="mt-3 font-display text-3xl font-bold">Sign in to your workspace</h1>
          <p className="mt-2 text-xs leading-relaxed text-muted-ink">
            Enter your account details to return to your learning or team workspace.
          </p>

          {!configured && (
            <p className="mt-4 rounded-xl bg-accent-peach/70 p-3.5 text-xs leading-relaxed text-foreground">
              Sign-in is not configured for this local preview. You can still explore the sample workspace below.
            </p>
          )}

          <SignInForm configured={configured} nextPath={next} />

          <div className="mt-4 flex flex-col gap-3">
            <Link
              href="/w/learner-home"
              className="grid min-h-[44px] place-items-center rounded-xl border border-border bg-surface text-xs font-bold text-foreground transition hover:bg-surface-muted"
            >
              Explore sample workspace
            </Link>
            <Link href="/" className="text-center text-xs font-medium text-muted-ink underline">
              Back to Home
            </Link>
          </div>
        </div>

        <div className="flex flex-col items-center justify-center gap-4 border-t border-border bg-accent-lavender/70 p-7 text-center md:border-l md:border-t-0">
          <EditorialIllustration name="secure-login" accent="primary" className="h-44 w-auto" />
          <div className="space-y-1 text-xs">
            <div className="inline-flex items-center gap-1.5 font-bold text-foreground">
              <LockKeyIcon weight="duotone" className="size-4 text-primary" /> Your account, your workspace
            </div>
            <p className="text-[11px] text-muted-ink">Workspace access is tied to your signed-in account.</p>
          </div>
        </div>
      </section>
    </main>
  );
}
