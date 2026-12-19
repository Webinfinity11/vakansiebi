import { englishLandingIndexable } from '../locale-seo';
import { bilingualEntries } from '../sitemap';
import { siteUrl } from '../seo';
import { eligibleLandings, landingFor, landingPath } from '../seo-landing';
import { vacancyPath, vacancySlug } from '../vacancy-navigation';
import { employerPages } from './employers';
import { publicRead, searchPlan } from './search-plan';
import {
  readLandingSnapshot,
  publicVacancyDates,
  type DatedVacancy,
} from './sitemap-data';

export function pagesEntries() {
  return [
    '/',
    '/companies',
    '/cv',
    '/map',
    '/business',
    '/blog',
    '/about',
    '/help',
    '/contact',
    '/terms',
    '/privacy',
    '/salaries',
    '/salaries/calculator',
  ].flatMap((path) =>
    path === '/' || path === '/business'
      ? bilingualEntries(path)
      : [{ url: `${siteUrl}${path}` }],
  );
}

export async function searchesEntries() {
  const { rows: counts } = await readLandingSnapshot();
  const rows = eligibleLandings(counts);
  if (!rows.length) throw new Error('No eligible landing counts');
  // Each language has its own publication floor; never emit hreflang to a
  // noindex English counterpart of a valid Georgian landing.
  const entries = rows.flatMap((row) => {
    const path = landingPath(row);
    if (!landingFor(new URLSearchParams(path.split('?')[1] || ''))) return [];
    return bilingualEntries(path, englishLandingIndexable(row.count));
  });
  return [...new Map(entries.map((entry) => [entry.url, entry])).values()].sort(
    (a, b) => a.url.localeCompare(b.url),
  );
}

export async function vacanciesEntries() {
  const vacancies = await publicVacancyDates();
  return vacancySitemapEntries(vacancies);
}

const testVacancyTitlePattern =
  /(?:^|[^ა-ჰa-z0-9])(?:test(?:\s+test)+|ტესტ(?:\s+ტესტ)+)(?:$|[^ა-ჰa-z0-9])/iu;

export function vacancySitemapEntries(vacancies: readonly DatedVacancy[]) {
  return (
    vacancies
      // Titles with no URL slug or repeated test placeholders are excluded from public sitemaps.
      .filter(
        ({ title }) =>
          vacancySlug(title) !== '' && !testVacancyTitlePattern.test(title),
      )
      .map(({ id, title, lastModified }) => ({
        url: siteUrl + vacancyPath({ id, title }),
        lastModified,
      }))
  );
}

export async function companiesEntries() {
  const employers = await employerPages();
  // The newest remaining job misses removals and company profile edits. Omit lastmod
  // until a timestamp tracks all meaningful changes to the company page.
  const plan = searchPlan(new URLSearchParams());
  const active = await publicRead(
    `${plan.cte} SELECT j.id::text AS id FROM searchable j WHERE ${plan.where}`,
    plan.args,
  );
  const ids = new Set(active.rows.map((row) => row.id));
  return [...employers.bySlug.values()]
    .filter((page) => page.jobIds.some((id) => ids.has(id)))
    .slice(0, 4999)
    .map((page) => ({
      url: `${siteUrl}/companies/${encodeURIComponent(page.slug)}`,
    }));
}
