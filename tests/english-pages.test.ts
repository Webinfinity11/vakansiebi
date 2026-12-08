import { cities } from '../lib/cities';
import { categories } from '../lib/types';
import { publicReadPolicy } from '../lib/server/public-read-limit';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  englishCitySlugs,
  englishCategorySlugs,
  englishRouteFilters,
  englishSearchParams,
  languageUrl,
  routeLocale,
} from '../lib/locale-path';
import {
  englishLandingIndexable,
  englishLandingStructuredData,
  languageAlternates,
} from '../lib/locale-seo';
import { searchSeo } from '../lib/search-seo';
import { landingFor, eligibleLandings, landingPath } from '../lib/seo-landing';
import {
  englishLandingTitle,
  roundedEnglishVacancyCount,
  englishLandingDescription,
  englishCountedTitle,
  englishFrontPageDescription,
} from '../lib/ui-landings';
import { bilingualEntries, combinedSitemapResponse } from '../lib/sitemap';
import { pagesEntries } from '../lib/server/sitemap-entries';
import { safeReturnPath } from '../lib/vacancy-navigation';

void test('language switch maps only supported pages and retains query and hash exactly', () => {
  for (const path of [
    '/',
    '/?category=gayidvebi&city=batumi&page=2#results',
    '/business#placements',
  ]) {
    const en = languageUrl(path, 'en');
    assert.ok(en?.startsWith('/en'));
    assert.equal(languageUrl(en!, 'ka'), path);
    assert.equal(languageUrl(en!, 'en'), en);
  }
  for (const path of [
    '/blog',
    '/cv',
    '/companies',
    '/vacancies/example',
    '/en/blog',
    '//evil.test',
  ]) {
    assert.equal(languageUrl(path, 'en'), null);
    assert.equal(routeLocale(path), null);
  }
  assert.equal(
    safeReturnPath('/en?category=gayidvebi&page=2'),
    '/en?category=gayidvebi&page=2',
  );
  assert.equal(safeReturnPath('/en//evil.test'), '/');
});

void test('English search metadata has matching eligibility and canonical filter identity', () => {
  for (const query of [
    '',
    'category=gayidvebi&city=batumi',
    'city=tbilisi',
    'employment=part-time',
    'q=unknown',
    'saved=1',
    'sort=salary',
    'page=3',
  ]) {
    const params = new URLSearchParams(query);
    const ka = searchSeo(params);
    const en = searchSeo(params, 'en');
    assert.equal(en.index, ka.index, query);
    assert.equal(en.path, languageUrl(ka.path, 'en'));
    assert.deepEqual(
      landingFor(
        englishSearchParams(
          en.path.split('?')[0],
          new URLSearchParams(en.path.split('?')[1]),
        ),
      ),
      landingFor(new URLSearchParams(ka.path.split('?')[1])),
    );
    assert.doesNotMatch(en.title + en.description, /[ა-ჰ]/);
  }
  const en = searchSeo(
    new URLSearchParams('category=gayidvebi&city=batumi&page=2'),
    'en',
  );
  assert.match(en.title, /Sales jobs in Batumi.*Page 2/);
  const languages = languageAlternates(en.path);
  assert.equal(languages.en, 'https://jobx.ge/en/jobs/batumi/sales?page=2');
  assert.equal(
    languages.ka,
    'https://jobx.ge/?category=gayidvebi&city=batumi&page=2',
  );
  assert.equal(languages['x-default'], languages.ka);
});

void test('English sitemap editions share eligibility and declare reciprocal escaped alternates', async () => {
  const pages = pagesEntries();
  assert.ok(pages.some(({ url }) => url === 'https://jobx.ge/en'));
  assert.ok(pages.some(({ url }) => url === 'https://jobx.ge/en/business'));
  assert.ok(
    !pages.some(
      ({ url }) => url.includes('/en/cv') || url.includes('/en/blog'),
    ),
  );
  const landing = landingFor(
    new URLSearchParams('category=gayidvebi&city=batumi'),
  )!;
  assert.ok(landing);
  assert.equal(eligibleLandings([{ ...landing, count: 0 }]).length, 0);
  const entries = eligibleLandings([{ ...landing, count: 100 }]).flatMap(
    (row) => bilingualEntries(landingPath(row)),
  );
  assert.equal(entries.length, 2);
  assert.equal(entries[1].url, 'https://jobx.ge/en/jobs/batumi/sales');
  const xml = await combinedSitemapResponse(entries).text();
  assert.match(xml, /xmlns:xhtml="http:\/\/www.w3.org\/1999\/xhtml"/);
  assert.equal((xml.match(/hreflang="en"/g) ?? []).length, 2);
  assert.match(xml, /category=gayidvebi&amp;city=batumi/);
  assert.match(englishLandingDescription(landing, 100), /100 active vacancies/);
});

void test('English catalogue shares the Georgian request budget', () => {
  assert.deepEqual(publicReadPolicy('/en'), publicReadPolicy('/'));
});

void test('clean English paths cover every city and category without accepting unknown routes', () => {
  assert.equal(new Set(Object.values(englishCitySlugs)).size, cities.length);
  for (const city of cities) {
    const slug = englishCitySlugs[city];
    assert.match(slug, /^[a-z]+(?:-[a-z]+)*$/);
    const path = '/en/jobs/' + slug;
    assert.ok(englishRouteFilters(path));
    assert.equal(routeLocale(path), 'en');
    assert.equal(languageUrl(languageUrl(path, 'ka')!, 'en'), path);
  }
  for (const category of categories.filter((category) => category !== 'სხვა')) {
    const path = '/en/jobs/georgia/' + englishCategorySlugs[category];
    assert.ok(englishRouteFilters(path), category);
    assert.equal(languageUrl(languageUrl(path, 'ka')!, 'en'), path);
  }
  assert.equal(englishCitySlugs['ხონი'], 'khoni');
  for (const path of [
    '/en/jobs/georgia',
    '/en/jobs/unknown',
    '/en/jobs/tbilisi/unknown',
    '/en/jobs/tbilisi/finance/extra',
  ]) {
    assert.equal(englishRouteFilters(path), null);
    assert.equal(languageUrl(path, 'ka'), null);
  }
  assert.equal(
    languageUrl('/en?city=tbilisi&category=finansebi&page=2', 'en'),
    '/en/jobs/tbilisi/finance?page=2',
  );
  assert.equal(
    safeReturnPath('/en/jobs/tbilisi/finance?page=2'),
    '/en/jobs/tbilisi/finance?page=2',
  );
});

void test('English eligibility and rounded counts have a separate strict 50-job floor', () => {
  for (const count of [undefined, NaN, 0, 10, 49])
    assert.equal(englishLandingIndexable(count), false);
  for (const count of [50, 59, 100, 7846])
    assert.equal(englishLandingIndexable(count), true);
  assert.equal(roundedEnglishVacancyCount(49), null);
  assert.equal(roundedEnglishVacancyCount(50), '50+');
  assert.equal(roundedEnglishVacancyCount(59), '50+');
  assert.equal(roundedEnglishVacancyCount(7846), '7,800+');
  const landing = landingFor(new URLSearchParams('city=tbilisi'))!;
  assert.equal(
    englishLandingTitle(landing, 7846, 1, '2026'),
    'Jobs in Tbilisi, Georgia 2026: 7,800+ Vacancies – JOBX',
  );
  assert.equal(
    englishLandingTitle(landing, 49, 1, '2026'),
    'Jobs in Tbilisi, Georgia 2026 – JOBX',
  );
  assert.equal(
    englishLandingTitle(landing, 7846, 3, '2026'),
    'Jobs in Tbilisi, Georgia 2026: 7,800+ Vacancies — Page 3 – JOBX',
  );
  assert.equal(
    englishCountedTitle('Jobs in Georgia', 9408, 1, '2026'),
    'Jobs in Georgia 2026: 9,400+ Vacancies – JOBX',
  );
  assert.equal(
    englishLandingTitle(
      { ...landing, city: null, category: 'განათლება' },
      158,
      1,
      '2026',
    ),
    'Teaching and Education Jobs in Georgia 2026: 150+ Vacancies – JOBX',
  );
  for (const count of [undefined, 49, 7846])
    for (const page of [1, 12])
      assert.ok(englishLandingTitle(landing, count, page).length <= 70);
  assert.equal(
    eligibleLandings([{ ...landing, count: 10 }]).length,
    1,
    'Georgian floor remains ten',
  );
});

void test('thin English editions are absent from sitemap and reciprocal alternates', async () => {
  const thin = bilingualEntries('/?city=tbilisi', englishLandingIndexable(49));
  assert.deepEqual(thin, [{ url: 'https://jobx.ge/?city=tbilisi' }]);
  const xml = await combinedSitemapResponse(thin).text();
  assert.doesNotMatch(xml, /hreflang|<loc>[^<]*\/en/);
  assert.equal(
    bilingualEntries('/?city=tbilisi', englishLandingIndexable(50)).length,
    2,
  );
});

void test('English structured data uses clean breadcrumbs and original vacancy URLs', () => {
  const params = new URLSearchParams('category=finansebi&city=tbilisi');
  const landing = landingFor(params)!;
  const job = {
    id: '00000000-0000-0000-0000-000000000001',
    title: 'Accountant',
  };
  const [breadcrumb, list] = englishLandingStructuredData(landing, params, [
    job,
  ]);
  const serialized = JSON.stringify([breadcrumb, list]);
  assert.match(serialized, /BreadcrumbList/);
  assert.match(serialized, /ItemList/);
  assert.match(serialized, /\/en\/jobs\/tbilisi\/finance/);
  assert.match(serialized, /https:\/\/jobx.ge\/vacancies\/accountant-/);
  assert.doesNotMatch(serialized, /\/en\/vacancies/);
});

void test('English snippets name the count, what is new and the usual pay', () => {
  const landing = landingFor(new URLSearchParams('city=tbilisi'))!;
  const salary = {
    period: 'month' as const,
    count: 40,
    low: 1012,
    median: 1500,
    high: 2480,
  };
  const today = englishLandingDescription(landing, 5123, {
    fresh: 700,
    today: 120,
    salary,
  });
  assert.match(
    today,
    /^Jobs in Tbilisi, Georgia: 5,123 active vacancies, 120 added today\./,
  );
  assert.match(today, /Pay is usually ₾1,000–2,500 a month\./);
  assert.ok(today.length <= 160);
  assert.match(
    englishLandingDescription(landing, 80, {
      fresh: 30,
      today: 1,
      salary: null,
    }),
    /80 active vacancies, 30 added this week\./,
  );
  const daily = englishLandingDescription(landing, 60, {
    fresh: 0,
    salary: { period: 'day', count: 9, low: 98, median: 110, high: 151 },
  });
  assert.match(daily, /₾100–150 a day/);
  assert.equal(
    englishLandingDescription(landing),
    'Jobs in Tbilisi, Georgia on JOBX. Compare salaries, schedules, responsibilities and requirements.',
  );
  const front = englishFrontPageDescription(9408, { fresh: 1500, today: 180 });
  assert.match(
    front,
    /^Jobs in Georgia: 9,408 active vacancies, 180 added today\./,
  );
  assert.ok(front.length <= 160);
});
