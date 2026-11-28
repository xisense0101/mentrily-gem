'use server';

import { parseTrustedSiteUrl } from '@/lib/supabase/site-url';

import { redirect } from 'next/navigation';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';

export interface SignInState {
  error?: string;
  success?: string;
}

function safeDestination(value: FormDataEntryValue | null): string {
  if (typeof value !== 'string' || value.length > 256 || value.includes('\\')) return '/account';
  if (value === '/account' || value.startsWith('/account/') || value === '/w' || value.startsWith('/w/')) {
    if (!value.startsWith('//') && !value.includes('://') && !/[\r\n]/.test(value)) return value;
  }
  return '/account';
}

export async function signInAction(_previous: SignInState, formData: FormData): Promise<SignInState> {
  if (!getSupabaseConfig()) {
    return { error: 'Sign-in is not configured for this environment.' };
  }

  const email = formData.get('email');
  const password = formData.get('password');
  if (
    typeof email !== 'string' ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
    typeof password !== 'string' ||
    password.length < 1 ||
    password.length > 1024
  ) {
    return { error: 'Enter a valid email address and password.' };
  }

  let failed = false;
  try {
    const supabase = await createSupabaseServerClient();
    const result = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    failed = Boolean(result.error || !result.data.user || !result.data.session);
  } catch {
    return { error: 'Sign-in is temporarily unavailable. Please try again.' };
  }
  if (failed) return { error: 'Email or password is incorrect.' };

  redirect(safeDestination(formData.get('next')));
}

export async function signUpAction(_previous: SignInState, formData: FormData): Promise<SignInState> {
  const email = formData.get('email');
  const password = formData.get('password');

  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || password.length < 8) {
    return { error: 'Enter a valid email address and a password with at least 8 characters.' };
  }

  if (!getSupabaseConfig()) {
    return { error: 'Account creation is not configured in this environment.' };
  }

  const siteUrl = parseTrustedSiteUrl(process.env.NEXT_PUBLIC_SITE_URL ?? process.env.SITE_URL);
  let redirectTarget: string | null = null;
  let errorMessage: string | null = null;
  let successMessage: string | null = null;

  try {
    const supabase = await createSupabaseServerClient();
    const result = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: siteUrl ? { emailRedirectTo: `${siteUrl}/auth/confirm` } : undefined,
    });
    if (result.error) {
      errorMessage = 'Account creation could not be completed. Try signing in or use a stronger password.';
    } else if (result.data.session) {
      const nextRaw = formData.get('next');
      redirectTarget =
        typeof nextRaw === 'string' && nextRaw.startsWith('/w/')
          ? safeDestination(nextRaw)
          : '/onboarding';
    } else {
      successMessage = 'Account created! Check your email for your confirmation link, then sign in.';
    }
  } catch {
    errorMessage = 'Unable to reach authentication right now. Please try again.';
  }

  if (errorMessage) {
    return { error: errorMessage };
  }
  if (redirectTarget) {
    redirect(redirectTarget);
  }
  return { success: successMessage ?? 'Check your email to confirm your account.' };
}

export async function resetPasswordAction(_previous: SignInState, formData: FormData): Promise<SignInState> {
  if (!getSupabaseConfig()) {
    return { error: 'Password recovery is not configured for this environment.' };
  }

  const email = formData.get('email');
  if (
    typeof email !== 'string' ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  ) {
    return { error: 'Enter a valid email address.' };
  }

  const origin = parseTrustedSiteUrl(process.env.NEXT_PUBLIC_SITE_URL ?? process.env.SITE_URL);

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.resetPasswordForEmail(
      email.trim(),
      origin ? { redirectTo: `${origin}/auth/confirm?next=/account?recovery=1` } : undefined,
    );
    if (error) {
      return { error: 'Unable to send password reset email right now. Please try again.' };
    }
  } catch {
    return { error: 'Unable to reach authentication right now. Please try again.' };
  }

  return {
    success: 'If an account matches that email, check your inbox for a password reset link.',
  };
}

export async function signOutAction(): Promise<void> {
  if (getSupabaseConfig()) {
    try {
      const supabase = await createSupabaseServerClient();
      await supabase.auth.signOut();
    } catch {
      // Redirect cleanly to sign-in even if session cookie was already cleared
    }
  }
  redirect('/sign-in');
}
