import { siteUrl } from '@/lib/seo';
import { sitemapLeaves, sitemapIndexResponse } from '@/lib/sitemap';

/* Fresh, CDN-cached sitemap index endpoint to bypass stuck Google Search Console
   sitemap ingestion state while pointing to the same five leaf sitemaps. */
export const dynamic = 'force-dynamic';

export function GET() {
  return sitemapIndexResponse(sitemapLeaves(siteUrl));
}

export const HEAD = GET;
