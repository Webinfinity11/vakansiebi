import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/seo';
import { sitemapLeaves } from '@/lib/sitemap';

// Every one of these is already covered by the User-agent: * block below — an
// AI crawler with no name of its own here still gets Allow: /. Naming them is
// for the crawlers (and the audits reading this file) that only trust a rule
// addressed to them by name, not one they have to infer from the wildcard.
const aiBots = [
  'GPTBot',
  'ChatGPT-User',
  'OAI-SearchBot',
  'ClaudeBot',
  'Claude-Web',
  'anthropic-ai',
  'PerplexityBot',
  'Perplexity-User',
  'Google-Extended',
  'CCBot',
  'Applebot-Extended',
  'meta-externalagent',
  'Bytespider',
];

export default function robots(): MetadataRoute.Robots {
  const open = {
    // Public resources needed to render company links and submitted logos.
    allow: [
      '/',
      '/api/company-links$',
      '/api/company-links?',
      '/api/logos/',
      '/api/company-covers/',
      '/api/tracking$',
    ],
    disallow: ['/admin', '/company', '/calls', '/api/'],
  };
  return {
    rules: [
      { userAgent: '*', ...open },
      { userAgent: aiBots, ...open },
      // Keep search crawlers focused on vacancy pages. Social preview bots
      // retain the wildcard rules so shared links can still load their cards.
      {
        userAgent: ['Googlebot', 'Bingbot'],
        ...open,
        disallow: [
          ...open.disallow,
          '/vacancies/*/opengraph-image',
          '/vacancies/*/twitter-image',
        ],
      },
    ],
    /* The index first, then every leaf on its own line. A crawler that cannot
       process the index — which is what Search Console reported for days — can
       still reach each section directly. Repetition costs nothing here. */
    sitemap: [
      `${siteUrl}/sitemap.xml`,
      ...sitemapLeaves(siteUrl).map((leaf) => leaf.url),
    ],
  };
}
