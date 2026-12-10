import type { Metadata, Viewport } from 'next';
import { Onest, Unbounded } from 'next/font/google';
import type { ReactNode } from 'react';
import { Wordmark } from '@/components/Wordmark';
import './globals.css';

// Both families carry Cyrillic, so Ukrainian and Russian text keeps the same voice.
const unbounded = Unbounded({ subsets: ['latin', 'latin-ext', 'cyrillic', 'cyrillic-ext'], weight: ['400', '500'], variable: '--font-unbounded' });
const onest = Onest({ subsets: ['latin', 'latin-ext', 'cyrillic', 'cyrillic-ext'], weight: ['400', '500', '600'], variable: '--font-onest' });

export const metadata: Metadata = {
  title: 'xDocs',
  description: 'Pages and boards on one live surface.',
};

export const viewport: Viewport = {
  themeColor: '#000000',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${unbounded.variable} ${onest.variable}`}>
      <body>
        <Wordmark />
        {children}
      </body>
    </html>
  );
}
