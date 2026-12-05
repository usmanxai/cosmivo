import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import { CosmivoSplash } from '@/components/CosmivoSplash';
import { AuthProvider } from '@/lib/auth-context';
import './globals.css';

const sora = localFont({
  src: [
    {
      path: '../fonts/sora/sora-latin-500-normal.woff2',
      weight: '500',
      style: 'normal',
    },
    {
      path: '../fonts/sora/sora-latin-600-normal.woff2',
      weight: '600',
      style: 'normal',
    },
    {
      path: '../fonts/sora/sora-latin-700-normal.woff2',
      weight: '700',
      style: 'normal',
    },
  ],
  variable: '--font-heading',
  display: 'swap',
  fallback: ['ui-sans-serif', 'system-ui', 'sans-serif'],
});

const dmSans = localFont({
  src: [
    {
      path: '../fonts/dm-sans/dm-sans-latin-400-normal.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../fonts/dm-sans/dm-sans-latin-500-normal.woff2',
      weight: '500',
      style: 'normal',
    },
    {
      path: '../fonts/dm-sans/dm-sans-latin-600-normal.woff2',
      weight: '600',
      style: 'normal',
    },
    {
      path: '../fonts/dm-sans/dm-sans-latin-700-normal.woff2',
      weight: '700',
      style: 'normal',
    },
  ],
  variable: '--font-body',
  display: 'swap',
  fallback: ['ui-sans-serif', 'system-ui', 'sans-serif'],
});

const jetbrainsMono = localFont({
  src: [
    {
      path: '../fonts/jetbrains-mono/jetbrains-mono-latin-400-normal.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../fonts/jetbrains-mono/jetbrains-mono-latin-500-normal.woff2',
      weight: '500',
      style: 'normal',
    },
  ],
  variable: '--font-mono',
  display: 'swap',
  adjustFontFallback: false,
  fallback: ['ui-monospace', 'SFMono-Regular', 'monospace'],
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#F3E6D2',
};

export const metadata: Metadata = {
  title: 'cosmivo. — AI Calling Software · Beyond human hours.',
  description:
    'Autonomous AI calling software by Cosmic Digitalz for outbound callbacks, appointment confirmations, and consented multilingual phone conversations.',
  icons: {
    icon: '/brand/cosmivo-logo.png',
    shortcut: '/brand/cosmivo-logo.png',
    apple: '/brand/cosmivo-logo.png',
  },
  openGraph: {
    title: 'cosmivo. — AI Calling Software · Beyond human hours.',
    description:
      'Automate instant lead callbacks, appointment confirmations, and consented outbound campaigns with natural multilingual voices and built-in compliance guardrails.',
    type: 'website',
  },
  twitter: {
    card: 'summary',
    title: 'cosmivo. — AI Calling Software · Beyond human hours.',
    description:
      'Automate instant lead callbacks, appointment confirmations, and consented outbound campaigns with natural voices.',
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${sora.variable} ${dmSans.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <link
          rel="preload"
          as="image"
          href="/brand/cosmivo-logo.png"
          type="image/png"
          fetchPriority="high"
        />
      </head>
      <body className="min-h-screen bg-[#F6F5EF] text-[#111111]">
        <AuthProvider>
          <CosmivoSplash />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
