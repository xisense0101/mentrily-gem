'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { KeyIcon } from '@phosphor-icons/react/dist/ssr/Key';
import { getSupabaseBrowserClient } from '@/lib/supabase/browser';

export function AccountRecoveryPanel() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (password.length < 8 || password.length > 1024) {
      setError('Password must contain at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError('Authentication is not configured in this environment.');
      return;
    }

    setPending(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(updateError.message || 'Unable to update password right now.');
        return;
      }
      setPassword('');
      setConfirmPassword('');
      setSuccess('Your password has been updated.');
      router.replace('/account');
    } catch {
      setError('Unable to reach authentication right now. Please try again.');
    } finally {
      setPending(false);
    }
  };

  return (
    <section
      aria-label="Set New Password"
      className="glass-card border border-primary/25 bg-accent-lavender/45 p-6 sm:p-7"
    >
      <div className="mb-4 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-primary">
        <KeyIcon weight="duotone" className="size-4" />
        <span>Password Recovery · Set New Password</span>
      </div>
      <h2 className="font-display text-2xl font-bold">Set New Password</h2>
      <p className="mt-1 text-xs leading-relaxed text-muted-ink">
        Your recovery link is verified. Choose a strong new password (minimum 8 characters) to secure your account.
      </p>

      <form onSubmit={handleSubmit} className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="recovery-new-password" className="mb-1.5 block text-xs font-semibold">
            New password
          </label>
          <input
            id="recovery-new-password"
            name="password"
            type="password"
            minLength={8}
            required
            autoComplete="new-password"
            disabled={pending}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 text-sm text-foreground outline-none disabled:opacity-60"
          />
        </div>
        <div>
          <label htmlFor="recovery-confirm-password" className="mb-1.5 block text-xs font-semibold">
            Confirm new password
          </label>
          <input
            id="recovery-confirm-password"
            name="confirmPassword"
            type="password"
            minLength={8}
            required
            autoComplete="new-password"
            disabled={pending}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-border bg-surface px-3.5 text-sm text-foreground outline-none disabled:opacity-60"
          />
        </div>

        {error && (
          <p role="alert" className="sm:col-span-2 rounded-xl border border-accent-warm/30 bg-accent-peach/70 px-3.5 py-2.5 text-xs font-medium text-foreground">
            {error}
          </p>
        )}
        {success && (
          <p role="status" className="sm:col-span-2 rounded-xl border border-primary/25 bg-accent-sage/80 px-3.5 py-2.5 text-xs font-medium text-foreground">
            {success}
          </p>
        )}

        <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-5 text-xs font-bold text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
          >
            {pending ? 'Updating password…' : 'Set New Password'}
          </button>
        </div>
      </form>
    </section>
  );
}
