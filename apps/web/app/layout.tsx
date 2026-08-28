import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Providers } from './providers';
import './globals.css';

export const metadata: Metadata = {
  title: 'FlowForge — Workflow Automation',
  description: 'Build, run and inspect node-based automation workflows on a visual canvas.',
  // app/icon.svg is picked up automatically; declared here so the mark is also
  // used for the PWA/apple touch icon rather than only the browser tab.
  icons: {
    icon: '/icon.svg',
    shortcut: '/icon.svg',
    apple: '/icon.svg',
  },
};

export const viewport: Viewport = {
  themeColor: '#0b0d14',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // Dark-first: the palette in globals.css also defines a complete light theme,
    // so a theme switcher can be added later without touching components.
    <html lang="en" className="dark">
      <body className="min-h-screen bg-background font-sans">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
