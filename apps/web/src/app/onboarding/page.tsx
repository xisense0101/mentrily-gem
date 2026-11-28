import { OnboardingWizard } from '@/components/onboarding/OnboardingWizard';
import type { OnboardingPreferences } from '@/lib/onboarding';
import { createSupabaseServerClient, getSupabaseConfig } from '@/lib/supabase/server';
import { getWorkspaceDirectory } from '@/lib/workspace-directory.server';

export default async function OnboardingPage() {
  const directory = await getWorkspaceDirectory();
  const primaryWorkspace = directory.workspaces[0] ?? null;

  let initialPrefs: OnboardingPreferences | null = null;
  if (getSupabaseConfig()) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data } = await supabase.auth.getUser();
      const meta = data.user?.user_metadata?.onboarding;
      if (meta && typeof meta === 'object' && Array.isArray((meta as OnboardingPreferences).goals)) {
        initialPrefs = meta as OnboardingPreferences;
      }
    } catch {
      // Ignore auth fetch error
    }
  }

  return (
    <main className="min-h-screen bg-background px-4 py-10 sm:px-6 lg:px-8">
      <OnboardingWizard
        initialPrefs={initialPrefs}
        defaultWorkspaceName={primaryWorkspace?.name ?? 'Mentrily Academy'}
        defaultWorkspaceSlug={primaryWorkspace?.slug ?? null}
      />
    </main>
  );
}
