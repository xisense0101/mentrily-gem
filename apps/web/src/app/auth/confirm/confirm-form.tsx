'use client';

import { useActionState } from 'react';
import { confirmEmailAction, type ConfirmEmailState } from './actions';

export function ConfirmEmailForm({ tokenHash, type }: { tokenHash: string; type: 'signup' | 'recovery' }) {
  const [state, action, pending] = useActionState<ConfirmEmailState, FormData>(confirmEmailAction, {});

  return (
    <form action={action} className="mt-5 space-y-3">
      <input type="hidden" name="token" value={tokenHash} />
      <input type="hidden" name="kind" value={type} />
      {state.error && (
        <p role="alert" className="rounded-xl border border-accent-warm/40 bg-accent-peach/50 px-3 py-2 text-xs text-accent-warm">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="grid min-h-[44px] w-full place-items-center rounded-xl bg-primary text-xs font-semibold text-primary-foreground disabled:opacity-60"
      >
        {pending ? 'Verifying session...' : 'Confirm Email & Continue'}
      </button>
    </form>
  );
}
