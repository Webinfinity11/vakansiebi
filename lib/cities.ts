/** Cities offered as filter options, shared by the board and the search plan. */
export const cities = [
  'თბილისი',
  'ბათუმი',
  'ქუთაისი',
  'რუსთავი',
  'გორი',
  'ზუგდიდი',
  'ფოთი',
  'თელავი',
  'კასპი',
  'მცხეთა',
  'ახალციხე',
  'ბორჯომი',
  'ოზურგეთი',
  // Towns and resorts with steady vacancies (production count, 2026-11-30).
  // Each gets a filter option and a landing page; the page is indexable only
  // while it holds minimumLandingJobs vacancies, so a quiet season stays noindex.
  'მარნეული',
  'გუდაური',
  'ბოლნისი',
  'გურჯაანი',
  'ხაშური',
  'ყვარელი',
  'ზესტაფონი',
  'ბაკურიანი',
  'დუშეთი',
  'ყაზბეგი',
  'სენაკი',
  'ქობულეთი',
  'გარდაბანი',
  'ამბროლაური',
  'ხონი',
  'მესტია',
  'თერჯოლა',
  'საგარეჯო',
  'ლაგოდეხი',
  'სამტრედია',
  'ხელვაჩაური',
  'ახალქალაქი',
  // Imereti and Samegrelo towns with ten or more vacancies (production, 2026-12-08).
  'საჩხერე',
  'მარტვილი',
  'წყალტუბო',
  'ხარაგაული',
] as const;
/** The option meaning "a city that is not in the list above", never a literal city name. */
export const otherCity = 'სხვა';
export const cityOptions: readonly string[] = [...cities, otherCity];
/**
 * Georgian place names decline by suffix (თბილისი → თბილისში, თბილისის), so a
 * posting text is matched on the stem: a trailing nominative -ი is dropped.
 */
export function cityStem(name: string) {
  const city = name.normalize('NFKC').trim().toLowerCase();
  return city.length > 3 && city.endsWith('ი') ? city.slice(0, -1) : city;
}

/** Nominative and common declined forms, also used for branch names such as
 * „სამტრედიის ს/ც“ and „საჩხერის ს/ც“. Caller supplies word boundaries. */
export function cityNamePattern(name: string) {
  const normalized = name.normalize('NFKC').trim().toLowerCase();
  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (normalized.length <= 3) return escaped + '(|ში|სა?|დან|მდე)';
  if (normalized.endsWith('ი'))
    return escaped.slice(0, -1) + '(ი|ისა?|ში|სა?|იდან|ით|ამდე)';
  if (normalized.endsWith('ე'))
    return escaped.slice(0, -1) + '(ე|ეში|ეს|ისა?|იდან|ემდე)';
  if (normalized.endsWith('ა'))
    return escaped.slice(0, -1) + '(ა|აში|ას|ისა?|იდან|ამდე)';
  return escaped + '(|ში|სა?|დან|მდე)';
}
