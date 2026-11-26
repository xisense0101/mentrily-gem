'use client';

import { useActionState, useState } from 'react';
import { signInAction, signUpAction, type SignInState } from './actions';

export function SignInForm({ configured, nextPath }: { configured: boolean; nextPath: string }) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [signInState, signInFormAction, signInPending] = useActionState<SignInState, FormData>(signInAction, {});
  const [signUpState, signUpFormAction, signUpPending] = useActionState<SignInState, FormData>(signUpAction, {});

  const pending = mode === 'signin' ? signInPending : signUpPending;
  const activeState = mode === 'signin' ? signInState : signUpState;
  const formAction = mode === 'signin' ? signInFormAction : signUpFormAction;

  return (
    <div className="mt-6">
      <div
        role="tablist"
        aria-label="Authentication mode"
        className="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface-muted p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'signin'}
          disabled={pending}
          onClick={() => setMode('signin')}
          className={`min-h-10 rounded-lg px-3 text-xs font-bold transition ${
            mode === 'signin' ? 'bg-surface text-foreground shadow-sm' : 'text-muted-ink hover:text-foreground'
          }`}
        >
          Existing account
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'signup'}
          disabled={pending}
          onClick={() => setMode('signup')}
          className={`min-h-10 rounded-lg px-3 text-xs font-bold transition ${
            mode === 'signup' ? 'bg-surface text-foreground shadow-sm' : 'text-muted-ink hover:text-foreground'
          }`}
        >
          Create account
        </button>
      </div>

      <form action={formAction} className="space-y-4">
        <input type="hidden" name="next" value={nextPath} />
        <div>
          <label htmlFor="sign-in-email" className="mb-1.5 block text-sm font-semibold">Email address</label>
          <input
            id="sign-in-email"
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            required
            disabled={!configured || pending}
            placeholder="you@example.com"
            className="min-h-12 w-full rounded-xl border border-border bg-surface px-3.5 text-sm text-foreground outline-none placeholder:text-muted-ink/70 disabled:opacity-60"
          />
        </div>
        <div>
          <label htmlFor="sign-in-password" className="mb-1.5 block text-sm font-semibold">
            Password {mode === 'signup' && <span className="text-xs font-normal text-muted-ink">(min. 8 characters)</span>}
          </label>
          <input
            id="sign-in-password"
            name="password"
            type="password"
            minLength={mode === 'signup' ? 8 : undefined}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            required
            disabled={!configured || pending}
            className="min-h-12 w-full rounded-xl border border-border bg-surface px-3.5 text-sm text-foreground outline-none disabled:opacity-60"
          />
        </div>
        {activeState.error && (
          <p role="alert" className="rounded-xl border border-accent-warm/30 bg-accent-peach/60 px-3.5 py-3 text-sm text-foreground">
            {activeState.error}
          </p>
        )}
        {activeState.success && (
          <p role="status" className="rounded-xl border border-primary/25 bg-accent-sage/75 px-3.5 py-3 text-sm text-foreground">
            {activeState.success}
          </p>
        )}
        <button
          type="submit"
          disabled={!configured || pending}
          className="grid min-h-12 w-full place-items-center rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? (mode === 'signin' ? 'Signing in…' : 'Creating account…') : (mode === 'signin' ? 'Sign in' : 'Create account')}
        </button>
      </form>
    </div>
  );
}
