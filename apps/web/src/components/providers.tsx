'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Toaster } from 'sonner';
import posthog from 'posthog-js';
import { getSupabaseBrowserClient } from '@/lib/supabase/browser';

const SidebarInitialCollapsedContext = createContext(false);

function PostHogIdentityBridge() {
  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    let active = true;
    const identify = async () => {
      const { data } = await supabase.auth.getUser();
      if (!active) return;
      if (data.user?.id) posthog.identify(data.user.id);
      else posthog.reset();
    };
    void identify();
    const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session?.user?.id) {
        posthog.reset();
      } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        posthog.identify(session.user.id);
      }
    });
    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, []);
  return null;
}

export function useInitialSidebarCollapsed() {
  return useContext(SidebarInitialCollapsedContext);
}

export function AppProviders({
  children,
  initialSidebarCollapsed = false,
}: {
  children: ReactNode;
  initialSidebarCollapsed?: boolean;
}) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  return (
    <SidebarInitialCollapsedContext.Provider value={initialSidebarCollapsed}>
      <NuqsAdapter>
        <QueryClientProvider client={queryClient}>
          <PostHogIdentityBridge />
          {children}
          <Toaster position="bottom-right" richColors />
        </QueryClientProvider>
      </NuqsAdapter>
    </SidebarInitialCollapsedContext.Provider>
  );
}
