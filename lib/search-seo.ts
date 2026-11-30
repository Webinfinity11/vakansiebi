import { englishSearchPath } from './locale-path';
import {
  englishPageCopy,
  englishSearchDescription,
  englishPageLabel,
  englishLandingDescription,
  englishLandingHeading,
  englishSearchHeading,
} from './ui-landings';
import type { UiLanguage } from './ui-language';
import { homeDescription, homeTitle } from './seo';
import { siteName } from './site-brand';
import {
  landingDescription,
  landingFor,
  landingHeading,
  searchHeading,
} from './seo-landing';
import { readSearch, readSearchPage } from './search-state';
import { canonicalSearchParams } from './search-url';

/** A page of a public list has different jobs, so it needs its own canonical.
 * Free-form searches and private/filter variants still stay out of the index.
 * Pagination links, rather than the sitemap, expose subsequent list pages.
 */
export function searchSeo(params: URLSearchParams, locale: UiLanguage = 'ka') {
  const page = readSearchPage(params);
  const base = new URLSearchParams(params);
  base.delete('page');
  for (const key of params.keys())
    if (key.startsWith('utm_') || key === 'gclid' || key === 'fbclid')
      base.delete(key);
  const landing = landingFor(base);
  const canonical = landing
    ? new URLSearchParams(landing.path.split('?')[1])
    : canonicalSearchParams(base);
  if (page > 1) canonical.set('page', String(page));
  // A list that is not a page of its own is still named in its tab and share.
  const named = landing
    ? locale === 'en'
      ? englishLandingHeading(landing)
      : landingHeading(landing)
    : locale === 'en'
      ? englishSearchHeading(readSearch(base))
      : searchHeading(readSearch(base));
  const pageLabel =
    page > 1
      ? locale === 'en'
        ? ` — ${englishPageLabel(page)}`
        : ` — გვერდი ${page}`
      : '';
  const full = named ? `${named}${pageLabel}` : '';
  // A long topic name already fills the visible title; the brand gives way.
  const title = !named
    ? `${locale === 'en' ? englishPageCopy.home.title : homeTitle}${pageLabel}`
    : full.length + siteName.length + 3 <= 70
      ? `${full} – ${locale === 'en' ? englishPageCopy.brand : siteName}`
      : full;
  const description = landing
    ? locale === 'en'
      ? englishLandingDescription(landing)
      : landingDescription(landing)
    : named
      ? locale === 'en'
        ? englishSearchDescription(named)
        : `${named} JOBX-ზე: შეადარე ხელფასი, გრაფიკი, მოვალეობები და მოთხოვნები.`
      : locale === 'en'
        ? englishPageCopy.home.description
        : homeDescription;
  return {
    path:
      locale === 'en'
        ? englishSearchPath(canonical)
        : '/' + (canonical.size ? '?' + canonical : ''),
    index: !base.size || !!landing,
    title,
    description: pagedDescription(description, page, locale),
  };
}

/** Each page of a list has other vacancies, so its summary names the page. */
export function pagedDescription(
  description: string,
  page: number,
  locale: UiLanguage = 'ka',
) {
  return page > 1
    ? `${description} ${locale === 'en' ? englishPageLabel(page) : `გვერდი ${page}`}.`
    : description;
}
