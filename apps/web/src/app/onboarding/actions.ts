'use server';

import { revalidatePath } from 'next/cache';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import type { OnboardingPreferences } from '@/lib/onboarding';

export async function saveOnboardingPreferencesAction(
  prefs: OnboardingPreferences,
  workspaceSlug?: string | null,
): Promise<{ ok: boolean; error?: string; redirectTo: string }> {
  const target = workspaceSlug ? `/w/${workspaceSlug}` : '/account';
  if (!getSupabaseConfig()) {
    return { ok: true, redirectTo: target };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      return { ok: true, redirectTo: target };
    }

    const { error } = await supabase.auth.updateUser({
      data: {
        onboarding: {
          ...prefs,
          completedAt: prefs.completedAt ?? new Date().toISOString(),
        },
      },
    });
    if (error) {
      return { ok: false, error: error.message, redirectTo: target };
    }

    if (workspaceSlug) {
      revalidatePath(`/w/${workspaceSlug}`);
    }
    revalidatePath('/account');
    return { ok: true, redirectTo: target };
  } catch {
    return { ok: false, error: 'Failed to save onboarding preferences.', redirectTo: target };
  }
}
