import { contentEntries } from '@/lib/server/content-sitemap';
import { persistentSitemap } from '@/lib/server/sitemap-cache';
import { createSitemapHandler } from '@/lib/sitemap';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;
export const GET = createSitemapHandler(
  // v2: the stored v1 snapshot kept a salary path with a space (a 404).
  persistentSitemap('content-v2', contentEntries),
  25_000,
  undefined,
  'content',
);

export const HEAD = GET;
