import type { Metadata, Viewport } from 'next';
import { DM_Sans, JetBrains_Mono, Sora } from 'next/font/google';
import type { ReactNode } from 'react';
import { CosmivoSplash } from '@/components/CosmivoSplash';
import { AuthProvider } from '@/lib/auth-context';
import './globals.css';

const sora = Sora({
  subsets: ['latin'],
  variable: '--font-heading',
  weight: ['500', '600', '700'],
});

const dmSans = DM_Sans({
  subsets: ['latin'],
  variable: '--font-body',
  weight: ['400', '500', '600', '700'],
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  weight: ['400', '500'],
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
