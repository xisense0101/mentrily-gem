'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { Toaster } from 'sonner';

const SidebarInitialCollapsedContext = createContext(false);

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
          {children}
          <Toaster position="bottom-right" richColors />
        </QueryClientProvider>
      </NuqsAdapter>
    </SidebarInitialCollapsedContext.Provider>
  );
}
