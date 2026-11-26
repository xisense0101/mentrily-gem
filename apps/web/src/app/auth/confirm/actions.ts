'use server';

import { redirect } from 'next/navigation';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';

export interface ConfirmEmailState {
  error?: string;
}

export async function confirmEmailAction(_prev: ConfirmEmailState, formData: FormData): Promise<ConfirmEmailState> {
  const token = formData.get('token');
  const kind = formData.get('kind');

  if (
    typeof token !== 'string' ||
    !token ||
    token.length > 512 ||
    (kind !== 'signup' && kind !== 'recovery') ||
    !getSupabaseConfig()
  ) {
    return { error: 'This link is invalid or expired. Request a fresh link.' };
  }

  const client = await createSupabaseServerClient();
  const { error } = await client.auth.verifyOtp({ token_hash: token, type: kind });
  if (error) {
    return { error: 'Verification failed or expired. Request a new link.' };
  }

  redirect(kind === 'recovery' ? '/account?recovery=1' : '/account');
}
