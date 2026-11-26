import Link from 'next/link';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { EditorialIllustration } from '@/components/illustrations/EditorialIllustration';
import { ConfirmEmailForm } from './confirm-form';

export const dynamic = 'force-dynamic';

export default async function AuthConfirmPage({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string; type?: string }>;
}) {
  const params = await searchParams;
  const tokenHash = typeof params.token_hash === 'string' ? params.token_hash : '';
  const type = params.type === 'recovery' ? 'recovery' : 'signup';

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-6 py-12">
      <section className="glass-card grid gap-6 p-7 sm:grid-cols-[1.2fr_0.8fr] sm:items-center">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-lavender px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-primary">
            <ShieldCheckIcon weight="duotone" className="size-3.5" /> Scanner-Safe Email Confirmation
          </span>
          <h1 className="mt-3 font-display text-3xl font-bold">Verify your session</h1>
          <p className="mt-2 text-xs leading-relaxed text-muted-ink">
            Confirmation requires an explicit button click so automated security scanners cannot consume one-time tokens.
          </p>

          {tokenHash ? (
            <ConfirmEmailForm tokenHash={tokenHash} type={type} />
          ) : (
            <p className="mt-4 text-xs font-medium text-accent-warm">No verification token was included in this URL.</p>
          )}

          <Link href="/sign-in" className="mt-4 inline-block text-xs text-muted-ink underline">
            Back to Sign in
          </Link>
        </div>

        <div className="flex flex-col items-center justify-center p-2 text-center">
          <EditorialIllustration name="secure-login" accent="warm" className="h-36 w-auto" />
          <span className="mt-2 text-[11px] font-bold text-accent-warm">One-Time OTP Protection</span>
        </div>
      </section>
    </main>
  );
}
