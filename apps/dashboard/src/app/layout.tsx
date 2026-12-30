import '@fontsource-variable/schibsted-grotesk';

import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

import { AutoRefresh } from '@/components/auto-refresh';
import { Nav } from '@/components/nav';

import './globals.css';

export const metadata: Metadata = {
  title: 'JobHunt HQ',
  description: 'Local job-search tracker',
};

export const viewport: Viewport = { themeColor: '#0a3427' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Nav />
        <main>{children}</main>
        <AutoRefresh />
      </body>
    </html>
  );
}
