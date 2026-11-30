import { cities } from './cities';
import { translateUi, type UiLanguage } from './ui-language';
import { searchUrlValue, searchValueFromUrl } from './search-url';

/** Stable English category URLs; display wording remains in ui-landings. */
export const englishCategorySlugs: Readonly<Record<string, string>> = {
  ტექნოლოგიები: 'it',
  ფინანსები: 'finance',
  მომსახურება: 'hospitality',
  ლოჯისტიკა: 'logistics',
  ადმინისტრაცია: 'office',
  გაყიდვები: 'sales',
  განათლება: 'education',
  სამედიცინო: 'medical',
  მარკეტინგი: 'marketing',
  მშენებლობა: 'construction',
  დაცვა: 'security',
  წარმოება: 'production',
  იურიდიული: 'legal',
  სილამაზე: 'beauty',
};
export const englishCitySlugs = Object.fromEntries(
  cities.map((city) => [
    city,
    translateUi(city, 'en')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, ''),
  ]),
) as Record<string, string>;

/** Validate the whole path, not just the /en prefix. */
export function englishRouteFilters(pathname: string): URLSearchParams | null {
  const match = /^\/en\/jobs\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?$/.exec(pathname);
  if (!match) return null;
  const [, place, field] = match;
  const city = Object.keys(englishCitySlugs).find(
    (key) => englishCitySlugs[key] === place,
  );
  const category =
    field &&
    Object.keys(englishCategorySlugs).find(
      (key) => englishCategorySlugs[key] === field,
    );
  if (
    (!city && place !== 'georgia') ||
    (field && !category) ||
    (place === 'georgia' && !category)
  )
    return null;
  const params = new URLSearchParams();
  if (category) params.set('category', searchUrlValue('category', category));
  if (city) params.set('city', searchUrlValue('city', city));
  return params;
}

export function englishSearchParams(pathname: string, query: URLSearchParams) {
  const params = new URLSearchParams(query);
  const filters = englishRouteFilters(pathname);
  if (filters) {
    // Country routes cannot be silently narrowed by a conflicting query city.
    if (pathname.startsWith('/en/jobs/georgia/')) params.delete('city');
    for (const [key, value] of filters) params.set(key, value);
  }
  return params;
}

/** Extra filters and pagination stay in the query; city/category become path segments. */
export function englishSearchPath(query: URLSearchParams) {
  const params = new URLSearchParams(query);
  const city = searchValueFromUrl('city', params.get('city') ?? '');
  const category = searchValueFromUrl('category', params.get('category') ?? '');
  const citySlug = englishCitySlugs[city];
  const categorySlug = englishCategorySlugs[category];
  let path = '/en';
  if (citySlug || (categorySlug && !params.has('city'))) {
    path = '/en/jobs/' + (citySlug || 'georgia');
    if (citySlug) params.delete('city');
    if (categorySlug) {
      path += '/' + categorySlug;
      params.delete('category');
    }
  }
  return path + (params.size ? '?' + params : '');
}

export function routeLocale(pathname: string): UiLanguage | null {
  if (
    pathname === '/en' ||
    pathname === '/en/business' ||
    englishRouteFilters(pathname)
  )
    return 'en';
  if (pathname === '/' || pathname === '/business') return 'ka';
  return null;
}

export function languageUrl(path: string, locale: UiLanguage): string | null {
  const match = path.match(/^([^?#]*)([^#]*)(.*)$/);
  if (!match || routeLocale(match[1]) === null) return null;
  const [, pathname, search, hash] = match;
  if (pathname === '/business' || pathname === '/en/business')
    return (locale === 'en' ? '/en/business' : '/business') + search + hash;
  const params = englishSearchParams(pathname, new URLSearchParams(search));
  if (locale === 'en') return englishSearchPath(params) + hash;
  // Preserve the established Georgian query ordering, including on language switches.
  const ordered = new URLSearchParams();
  for (const key of ['category', 'subcategory', 'city'])
    if (params.has(key)) ordered.set(key, params.get(key)!);
  for (const [key, value] of params)
    if (!ordered.has(key)) ordered.append(key, value);
  return '/' + (ordered.size ? '?' + ordered : '') + hash;
}
