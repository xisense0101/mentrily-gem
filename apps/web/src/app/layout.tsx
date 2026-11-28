import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { Instrument_Sans, JetBrains_Mono, Lato } from 'next/font/google';
import type { ReactNode } from 'react';
import { AppProviders } from '@/components/providers';
import './globals.css';

const sans = Lato({
  subsets: ['latin'],
  variable: '--font-sans-app',
  weight: ['300', '400', '700', '900'],
  display: 'swap',
});

const display = Instrument_Sans({
  subsets: ['latin'],
  variable: '--font-display-app',
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

const mono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono-app',
  weight: ['400', '500'],
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Mentrily Gem | Learning, Cyber/AI Labs & Proctored Hiring Platform',
  description: 'Calm, high-velocity education, skill certification, and enterprise hiring platform.',
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const cookieStore = await cookies();
  const initialCollapsed = cookieStore.get('mentrily_sidebar')?.value === 'collapsed';

  return (
    <html
      lang="en"
      className={`${sans.variable} ${display.variable} ${mono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://cdn.jsdelivr.net" />
      </head>
      <body data-sidebar-collapsed={initialCollapsed ? 'true' : 'false'}>
        <AppProviders initialSidebarCollapsed={initialCollapsed}>{children}</AppProviders>
      </body>
    </html>
  );
}
