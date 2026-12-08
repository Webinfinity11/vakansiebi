import { siteUrl } from './seo';
import { languageUrl } from './locale-path';

export function languageAlternates(path: string) {
  const ka = siteUrl + (languageUrl(path, 'ka') ?? path);
  const en = siteUrl + (languageUrl(path, 'en') ?? path);
  return { ka, en, 'x-default': ka };
}

/** English pages need a stronger supply floor; Georgian eligibility stays at 10. */
export const minimumEnglishLandingJobs = 50;
export function englishLandingIndexable(count: number | undefined) {
  return (
    count !== undefined &&
    Number.isFinite(count) &&
    count >= minimumEnglishLandingJobs
  );
}

import { breadcrumbs } from './seo';
import { landingFor, landingHeading, type Landing } from './seo-landing';
import { englishSearchPath, englishCitySlugs } from './locale-path';
import { englishCategoryNames, englishLandingHeading } from './ui-landings';
import { translateUi } from './ui-language';
import { vacancyPath } from './vacancy-navigation';

/** Uses the already-loaded page of vacancies; never issues a second query. */
export function englishLandingStructuredData(
  landing: Landing,
  params: URLSearchParams,
  jobs: readonly { id: string; title: string }[],
) {
  const trail = [{ name: 'Home', path: '/en' }];
  const currentPath = englishSearchPath(params);
  if (landing.city)
    trail.push({
      name: englishLandingHeading({
        ...landing,
        category: null,
        subcategory: null,
        role: null,
        trait: null,
      }),
      path: '/en/jobs/' + englishCitySlugs[landing.city],
    });
  if (landing.category) {
    const categoryParams = new URLSearchParams();
    if (landing.city) categoryParams.set('city', landing.city);
    categoryParams.set('category', landing.category);
    const categoryPath = englishSearchPath(categoryParams);
    trail.push({
      name:
        englishCategoryNames[landing.category] ??
        translateUi(landing.category, 'en'),
      path: categoryPath,
    });
  }
  if (trail[trail.length - 1]?.path !== currentPath) {
    trail.push({
      name: englishLandingHeading(landing),
      path: currentPath,
    });
  }
  return [
    breadcrumbs(trail),
    {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      url: siteUrl + englishSearchPath(params),
      numberOfItems: jobs.length,
      itemListElement: jobs.map((job, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: job.title,
        url: siteUrl + vacancyPath(job),
      })),
    },
  ];
}

/* The Georgian landing pages carried no structured data at all. The trail
   starts at the front page under the name people search for, "ვაკანსიები",
   so every list confirms which page answers that word. Uses the already-loaded
   page of vacancies; never issues a second query. */
export function landingStructuredData(
  landing: Landing,
  jobs: readonly { id: string; title: string }[],
) {
  const trail = [{ name: 'ვაკანსიები', path: '/' }];
  const step = (params: Record<string, string>) => {
    const found = landingFor(new URLSearchParams(params));
    if (found && found.path !== trail[trail.length - 1]?.path)
      trail.push({ name: landingHeading(found), path: found.path });
  };
  if (landing.city) step({ city: landing.city });
  if (landing.category)
    step({
      ...(landing.city ? { city: landing.city } : {}),
      category: landing.category,
    });
  if (trail[trail.length - 1]?.path !== landing.path)
    trail.push({ name: landingHeading(landing), path: landing.path });
  return [
    breadcrumbs(trail),
    {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      url: siteUrl + landing.path,
      numberOfItems: jobs.length,
      itemListElement: jobs.map((job, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: job.title,
        url: siteUrl + vacancyPath(job),
      })),
    },
  ];
}
