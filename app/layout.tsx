import { siteUrl, shareImage, homeTitle, homeDescription } from '@/lib/seo';
import { siteName } from '@/lib/site-brand';
import type { Metadata, Viewport } from 'next';
import { Suspense } from 'react';
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { SiteTracking } from './site-tracking';
import './tokens.css';
import './globals.css';
import './board.css';
import './phone.css';
/* Here and not only in the board: the theme switch it styles is in every page's masthead. */
import './board-features.css';
import './refined-board.css';
import './public-header.css';
import './post-job.css';
import './theme-dark.css';
import './featured-vacancies.css';
// Last: the design system settles colours, controls and buttons for every page.
import './design-system.css';
import { themeScript } from '@/lib/theme';
import { languageScript } from '@/lib/language-boot';
import { LocaleDocument } from './locale-document';
import { UiLanguageProvider } from './ui-language';
import { InstallAppProvider } from './install-app';
import './install-app.css';
import './motion.css';
import './solid-controls.css';
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0e1523' },
  ],
};
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  verification: {
    google: 'HEArO7D4Prjvkmq7ovhmlyOGpzZD9_SOZ_TETGDI6Fw',
  },
  openGraph: {
    title: homeTitle,
    description: homeDescription,
    siteName,
    locale: 'ka_GE',
    type: 'website',
    images: [shareImage],
  },
  twitter: { card: 'summary_large_image', images: [shareImage.url] },
  title: homeTitle,
  description: homeDescription,
  applicationName: siteName,
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: siteName, statusBarStyle: 'default' },
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <LocaleDocument>
      <head>
        <link
          rel="preload"
          href="/fonts/FiraGO-Regular-subset.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/FiraGO-SemiBold-subset.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        {/* Before the first paint: a themed page never flashes the other theme. */}
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        {/* Nor the other language. */}
        <script dangerouslySetInnerHTML={{ __html: languageScript }} />
      </head>
      <body suppressHydrationWarning>
        <UiLanguageProvider>
          <InstallAppProvider>{children}</InstallAppProvider>
        </UiLanguageProvider>
        <Suspense fallback={null}>
          <SiteTracking />
        </Suspense>
        <Analytics />
        <SpeedInsights />
      </body>
    </LocaleDocument>
  );
}
