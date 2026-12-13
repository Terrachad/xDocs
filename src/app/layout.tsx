import type { Metadata, Viewport } from 'next';
import { Onest, Unbounded } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';
import '@/ui/tokens.css';
import '@/ui/controls.css';
import '@/ui/panels.css';
import '@/ui/page.css';

// Both families carry Cyrillic, so Ukrainian and Russian text keeps the same voice.
const unbounded = Unbounded({ subsets: ['latin', 'latin-ext', 'cyrillic', 'cyrillic-ext'], weight: ['400', '500'], variable: '--font-unbounded' });
const onest = Onest({ subsets: ['latin', 'latin-ext', 'cyrillic', 'cyrillic-ext'], weight: ['400', '500', '600'], variable: '--font-onest' });

// The site's own address, so link previews point at absolute URLs.
const SITE = process.env.BETTER_AUTH_URL ?? 'http://localhost:3200';
const DESCRIPTION = 'Pages and boards on one live surface.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: 'xDocs',
  applicationName: 'xDocs',
  description: DESCRIPTION,
  openGraph: { type: 'website', siteName: 'xDocs', title: 'xDocs', description: DESCRIPTION, url: '/' },
  twitter: { card: 'summary_large_image', title: 'xDocs', description: DESCRIPTION },
};

export const viewport: Viewport = {
  themeColor: '#000000',
  colorScheme: 'dark',
};

// Black and white unless someone has switched colour on (home and the surfaces share the choice), set
// before the first paint so no screen flashes the other look.
const MODE = `try{if(localStorage.getItem('xdocs-colour')==='on')document.documentElement.classList.add('is-vivid')}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${unbounded.variable} ${onest.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: MODE }} />
      </head>
      <body>
        {children}
      </body>
    </html>
  );
}
