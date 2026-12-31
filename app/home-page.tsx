import { keepCacheReadAlive } from '@/lib/server/cache-read';
import { englishSearchPath } from '@/lib/locale-path';
import {
  englishLandingIndexable,
  englishLandingStructuredData,
  landingStructuredData,
  languageAlternates,
} from '@/lib/locale-seo';
import {
  englishCountedTitle,
  englishFrontPageDescription,
  englishLandingTitle,
  englishLandingDescription,
} from '@/lib/ui-landings';
import type { UiLanguage } from '@/lib/ui-language';
import type { Metadata } from 'next';
import { jsonLd, shareImage, siteIdentity, siteUrl } from '@/lib/seo';
import { siteName } from '@/lib/site-brand';
import { pagedDescription, searchSeo } from '@/lib/search-seo';
import { cache, Suspense } from 'react';
import { unstable_cache } from 'next/cache';
import { notFound, redirect, permanentRedirect } from 'next/navigation';
import { canonicalSearchParams } from '@/lib/search-url';
import { jobAlertsEnabled } from '@/lib/server/job-alerts';
import JobBoard from './job-board';
import { SearchDirectoryProvider } from './search-directory-context';
import { allLandingCounts, landingCounts } from '@/lib/server/sitemap-data';
import {
  countedTitle,
  frontPageDescription,
  landingDescription,
  landingFor,
  landingHeading,
  landingIndexable,
  landingOf,
  landingPath,
  wholeBoard,
} from '@/lib/seo-landing';
import { landingFacts } from '@/lib/server/landing-facts';
import { LandingFactsProvider } from './landing-summary';
import { vacancyPath, safeReturnPath } from '@/lib/vacancy-navigation';
import { publicJobs } from '@/lib/server/jobs';
import type { BoardInitial } from '@/lib/board-return-cache';
import {
  boardSearchKey,
  readSearch,
  readSearchPage,
  searchParams as toSearchParams,
} from '@/lib/search-state';

/* Topic pages (category, city, part-time…) are a fixed set that search engines
   revisit; their filters can scan every description. publicJobs' own cache lives
   in one serverless instance, so these lists are also kept in Vercel's Data
   Cache for a few minutes and refreshed behind a stale read. Free-form
   searches stay uncached here. */
const sharedLandingJobs = unstable_cache(
  async (query: string) => {
    const result = await keepCacheReadAlive(publicJobs(new URLSearchParams(query)));
    // The board never reads source history; keep the stored entry small.
    return {
      ...result,
      jobs: result.jobs.map((job) => ({ ...job, sources: [] })),
    };
  },
  ['landing-board-v2'],
  { revalidate: 300, tags: ['company-branding'] },
);
const readBoardJobs = cache((query: string) => {
  const params = new URLSearchParams(query);
  const base = new URLSearchParams(params);
  for (const key of ['page', 'summary']) base.delete(key);
  return landingFor(base) ? sharedLandingJobs(query) : publicJobs(params);
});
const readDirectory = cache(async () => {
  try {
    return await landingCounts();
  } catch {
    return null;
  }
});
function boardJobs(params: URLSearchParams) {
  const request = toSearchParams(readSearch(params));
  request.set('summary', '1');
  request.set('page', String(readSearchPage(params)));
  return readBoardJobs(request.toString());
}

async function InitialBoard({
  params,
  locale,
}: {
  params: URLSearchParams;
  locale: UiLanguage;
}) {
  const directory = readDirectory();
  const filters = readSearch(params);
  const page = readSearchPage(params);
  const landing = landingOf(filters);
  // Started before the list is awaited; it streams in below the vacancies.
  const facts = landing
    ? {
        path: landing.path,
        facts: landingFacts(landing).catch(() => null),
      }
    : null;
  let initial: BoardInitial | undefined;
  try {
    const result = await boardJobs(params);
    initial = {
      // The summary card never reads source history. A single posting can have
      // thousands of source checks; keep that detail out of the streamed seed.
      jobs: result.jobs.map((job) => ({ ...job, sources: [] })),
      total: result.total,
      pages: result.pages,
      search: result.search,
      companyLinksPending:
        'companyLinksPending' in result && result.companyLinksPending,
      key: boardSearchKey(filters),
      page,
    };
  } catch {
    // Keep the shell usable; the client supplies the normal retry/error UI.
    console.error('Initial vacancy list unavailable');
  }
  return (
    <SearchDirectoryProvider rows={directory}>
      {locale === 'en' && landing && initial && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: jsonLd(
              englishLandingStructuredData(landing, params, initial.jobs),
            ),
          }}
        />
      )}
      {locale === 'ka' && landing && initial && page === 1 && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: jsonLd(landingStructuredData(landing, initial.jobs)),
          }}
        />
      )}
      <LandingFactsProvider seed={facts}>
        <JobBoard
          key={`${boardSearchKey(filters)}:${page}`}
          initial={initial}
          alertsEnabled={jobAlertsEnabled()}
        />
      </LandingFactsProvider>
    </SearchDirectoryProvider>
  );
}
export async function homeMetadata({
  searchParams,
  locale = 'ka',
  requestPath,
}: {
  locale?: UiLanguage;
  requestPath?: string;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const query = await searchParams;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) params.set(key, first);
  }
  if (locale === 'en') {
    const target = englishSearchPath(canonicalSearchParams(params));
    if ((requestPath ?? '/en' + (params.size ? '?' + params : '')) !== target)
      permanentRedirect(target);
  }
  const seo = searchSeo(params, locale);
  const { path, index: candidateIndex } = seo;
  let title = seo.title;
  let description = seo.description;
  const base = new URLSearchParams(params);
  base.delete('page');
  const landing = landingFor(base);
  let index = candidateIndex;
  let englishEligible = !landing && candidateIndex;
  // Unknown supply cannot establish the English 50-vacancy publication floor.
  if (locale === 'en' && landing) index = false;
  if (candidateIndex && landing) {
    try {
      // Reuse this page's result count rather than wait for the entire directory.
      // The same eligibility function is used by the sitemap and footer.
      const result = await boardJobs(params);
      /* A town page also lists the postings open in every city; whether it is
         worth indexing depends on the town's own, as counted by the census. */
      let ownCount = result.total;
      if (landing.city) {
        const rows = await allLandingCounts().catch(() => null);
        if (rows)
          ownCount =
            rows.find((row) => landingPath(row) === landing.path)?.count ?? 0;
      }
      englishEligible = englishLandingIndexable(ownCount);
      index =
        locale === 'en'
          ? englishEligible
          : landingIndexable(landing, [{ ...landing, count: ownCount }]);
      title =
        locale === 'en'
          ? englishLandingTitle(landing, result.total, readSearchPage(params))
          : countedTitle(
              landingHeading(landing),
              result.total,
              readSearchPage(params),
            );
      if (result.total > 0) {
        // Held for half an hour and shared with the page body.
        const facts = await landingFacts(landing).catch(() => null);
        description = pagedDescription(
          locale === 'en'
            ? englishLandingDescription(landing, result.total, facts)
            : landingDescription(landing, result.total, facts),
          readSearchPage(params),
          locale,
        );
      }
    } catch {
      // A temporary database failure must not remove existing pages from search.
    }
  }
  // The front page is the answer to "ვაკანსიები"; its title says how many.
  if (!base.size) {
    try {
      const total = (await boardJobs(params)).total;
      title =
        locale === 'en'
          ? englishCountedTitle(
              'Jobs in Georgia',
              total,
              readSearchPage(params),
            )
          : countedTitle(
              'ვაკანსიები საქართველოში',
              total,
              readSearchPage(params),
            );
      // The whole board's figures, held and refreshed like any landing's.
      const facts = await landingFacts(wholeBoard).catch(() => null);
      if (total > 0)
        description = pagedDescription(
          locale === 'en'
            ? englishFrontPageDescription(total, facts)
            : frontPageDescription(total, facts),
          readSearchPage(params),
          locale,
        );
    } catch {
      // Keep the plain title during a transient database hiccup.
    }
  }
  // Out-of-range lists must not become an unlimited set of indexable empty
  // pages. The server seed reuses this request through React's render cache.
  if (candidateIndex && readSearchPage(params) > 1) {
    let pages: number | null = null;
    try {
      pages = (await boardJobs(params)).pages;
    } catch {
      // Keep rendering metadata cleanly during a transient database hiccup.
    }
    if (pages !== null && readSearchPage(params) > pages) notFound();
  }
  return {
    title,
    description,
    alternates: {
      canonical: siteUrl + path,
      ...(index && englishEligible
        ? { languages: languageAlternates(path) }
        : {}),
    },
    robots: { index, follow: true },
    openGraph: {
      title,
      description,
      url: siteUrl + path,
      siteName,
      locale: locale === 'en' ? 'en_US' : 'ka_GE',
      type: 'website',
      images: [shareImage],
    },
  };
}
export async function Home({
  searchParams,
  locale = 'ka',
  requestPath,
}: {
  locale?: UiLanguage;
  requestPath?: string;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  if (typeof query.job === 'string' && /^[a-f\d-]{36}$/i.test(query.job)) {
    const from = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
      if (key !== 'job' && typeof value === 'string') from.set(key, value);
    redirect(
      /* A legacy `?job=` link carries no title; the vacancy's own page sends
         the reader on to the address that has its name in it. */
      vacancyPath(
        { id: query.job },
        {
          preview: query.preview === '1',
          from: safeReturnPath('/?' + from),
        },
      ),
    );
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) params.set(key, first);
  }
  const canonicalParams = canonicalSearchParams(params);
  if (locale === 'en') {
    const target = englishSearchPath(canonicalParams);
    if ((requestPath ?? '/en' + (params.size ? '?' + params : '')) !== target)
      permanentRedirect(target);
  } else if (canonicalParams.toString() !== params.toString())
    permanentRedirect('/?' + canonicalParams.toString());
  return (
    <>
      {/* Said once, on the front page: what this site is and how it is
          searched. A landing page is a list, not the site itself. */}
      {!params.size && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLd(siteIdentity(locale)) }}
        />
      )}
      {/* The headings use 700 (also synthesized for 800). Load it alongside
          the layout's 400/600 faces so the count and progress track stay put. */}
      <link
        rel="preload"
        href="/fonts/FiraGO-Bold-subset.woff2"
        as="font"
        type="font/woff2"
        crossOrigin="anonymous"
      />
      <Suspense fallback={<JobBoard pendingInitial />}>
        {params.get('preview') === '1' || params.get('saved') === '1' ? (
          <JobBoard alertsEnabled={jobAlertsEnabled()} />
        ) : (
          <InitialBoard params={params} locale={locale} />
        )}
      </Suspense>
    </>
  );
}
