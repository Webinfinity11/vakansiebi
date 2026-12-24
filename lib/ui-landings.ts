import {
  currentYear,
  landingFor,
  landingOf,
  type Landing,
} from './seo-landing';
import type { LandingFacts } from './landing-facts';
import { subcategoryFor } from './subcategories';
import { translateUi } from './ui-language';
import type { SearchFilters } from './personal-space';

const en = (text: string) => translateUi(text, 'en');
export const englishCategoryNames: Record<string, string> = {
  ტექნოლოგიები: 'IT',
  ფინანსები: 'Finance and accounting',
  მომსახურება: 'Hospitality and customer service',
  ლოჯისტიკა: 'Logistics and driver',
  ადმინისტრაცია: 'Office and administrative',
  გაყიდვები: 'Sales',
  განათლება: 'Teaching and education',
  სამედიცინო: 'Medical',
};
const categoryName = (value: string) =>
  englishCategoryNames[value] ?? en(value);
const conditions: Record<string, string> = {
  remote: 'Remote',
  daily: 'Daily pay',
  'daily-100': 'Daily pay from ₾100',
  entry: 'Entry-level',
  paid: 'Salary-listed',
  'part-time': 'Part-time',
  internship: 'Internship',
};

export function englishLandingHeading(
  landing: Pick<
    Landing,
    'category' | 'city' | 'trait' | 'role' | 'subcategory'
  >,
) {
  const sub =
    landing.subcategory && landing.category
      ? subcategoryFor(landing.category, landing.subcategory)
      : null;
  const subject = sub?.label || landing.role || landing.category;
  const title = subject
    ? `${subject === landing.category ? categoryName(subject) : en(subject)} jobs`
    : 'Jobs';
  const qualifier = landing.trait ? conditions[landing.trait] : '';
  return `${qualifier ? qualifier + ' ' + (title.startsWith('IT ') ? title : title.charAt(0).toLowerCase() + title.slice(1)) : title}${landing.city ? ` in ${en(landing.city)}, Georgia` : ' in Georgia'}`;
}

export function englishLandingLink(path: string, fallback: string) {
  const landing = path.startsWith('/?')
    ? landingFor(new URLSearchParams(path.slice(2)))
    : null;
  return landing ? englishLandingHeading(landing) : en(fallback);
}

/** "თბილისი" rather than "ვაკანსიები თბილისში"; anything with more parts keeps its full name. */
export function shortLandingLink(
  path: string,
  fallback: string,
  locale: 'ka' | 'en',
) {
  const landing = path.startsWith('/?')
    ? landingFor(new URLSearchParams(path.slice(2)))
    : null;
  const parts = landing
    ? [landing.category, landing.city, landing.trait, landing.role].filter(Boolean)
    : [];
  if (!landing || parts.length !== 1 || landing.trait || landing.subcategory)
    return locale === 'en' ? englishLandingLink(path, fallback) : fallback;
  if (locale === 'ka') return parts[0]!;
  return en(parts[0]!);
}

export function englishSearchHeading(filters: SearchFilters) {
  const landing = landingOf(filters);
  if (landing) return englishLandingHeading(landing);
  const subcategory = filters.subcategory
    ? subcategoryFor(filters.category, filters.subcategory)
    : null;
  const category = filters.category !== 'ყველა' ? filters.category : '';
  const subject = subcategory?.label || category;
  const query = filters.query.trim();
  const traits = [
    filters.remote && 'Remote',
    filters.salaryPeriod === 'day' && 'Daily pay',
    filters.paid && 'Salary listed',
    filters.entryLevel && 'No experience required',
    filters.employment !== 'all' &&
      {
        'part-time': 'Part-time',
        internship: 'Internship',
        daily: 'Daily / one-off work',
      }[filters.employment],
  ].filter(Boolean);
  if (
    !subject &&
    !query &&
    filters.city === 'ყველა' &&
    !traits.length &&
    filters.salaryFrom === null
  )
    return null;
  const title = query
    ? `Jobs matching “${en(query)}”`
    : subject
      ? `${subject === category ? categoryName(subject) : en(subject)} jobs`
      : 'Jobs';
  return `${title} in ${filters.city === 'ყველა' ? 'Georgia' : `${en(filters.city)}, Georgia`}${traits.length ? ` · ${traits.join(' · ')}` : ''}${filters.salaryFrom !== null ? ` · From ₾${filters.salaryFrom}` : ''}`;
}

const englishNumber = (value: number) => value.toLocaleString('en-US');
const englishDescriptionLimit = 160;

/* ", 120 added today" answers "new jobs today"; a quiet day lets the week speak.
   Same thresholds as the Georgian snippet. */
export function englishFreshnessText(
  count: number,
  facts?: Pick<LandingFacts, 'fresh' | 'today'> | null,
) {
  if (!facts) return '';
  const today = Math.min(facts.today ?? 0, count);
  if (today >= Math.max(3, facts.fresh / 14))
    return `, ${englishNumber(today)} added today`;
  const fresh = Math.min(facts.fresh, count);
  return fresh ? `, ${englishNumber(fresh)} added this week` : '';
}

/** Same scope as the Georgian landing description; vacancy text is not translated.
 * Count, freshness and the usual pay range come first: they are why a reader clicks. */
export function englishLandingDescription(
  landing: Parameters<typeof englishLandingHeading>[0],
  count?: number,
  facts?: Pick<LandingFacts, 'fresh' | 'today' | 'salary'> | null,
) {
  const heading = englishLandingHeading(landing);
  const lead = count
    ? `${heading}: ${englishNumber(count)} active ${count === 1 ? 'vacancy' : 'vacancies'}${englishFreshnessText(count, facts)}.`
    : `${heading} on JOBX.`;
  const salary = count && facts?.salary ? facts.salary : null;
  const step = salary?.period === 'day' ? 5 : 50;
  const round = (value: number) => Math.round(value / step) * step || value;
  const pay = salary
    ? ` Pay is usually ₾${
        round(salary.low) === round(salary.high)
          ? englishNumber(round(salary.low))
          : `${englishNumber(round(salary.low))}–${englishNumber(round(salary.high))}`
      } a ${salary.period === 'day' ? 'day' : 'month'}.`
    : '';
  for (const tail of [
    ...(pay
      ? [
          `${pay} Compare schedules, responsibilities and requirements.`,
          `${pay} Compare schedules and requirements.`,
          pay,
        ]
      : []),
    ' Compare salaries, schedules, responsibilities and requirements.',
    ' Compare salaries, schedules and requirements.',
    ' Updated daily.',
    '',
  ])
    if ((lead + tail).length <= englishDescriptionLimit) return lead + tail;
  return lead;
}

/** The /en front page: how many vacancies and how fresh, like the Georgian one. */
export function englishFrontPageDescription(
  count: number,
  facts?: Pick<LandingFacts, 'fresh' | 'today'> | null,
) {
  const lead = `Jobs in Georgia: ${englishNumber(count)} active vacancies${englishFreshnessText(count, facts)}.`;
  for (const tail of [
    ' Find work in Tbilisi, Batumi, Kutaisi and other cities, or remote jobs.',
    ' Find work in Tbilisi, Batumi and other cities.',
    '',
  ])
    if ((lead + tail).length <= englishDescriptionLimit) return lead + tail;
  return lead;
}

/** Editorial entry point for /en copy. Keep wording here so keyword research
 * can update page headings and metadata without touching route components. */
export const englishPageCopy = {
  home: {
    headingLead: 'Jobs ',
    headingEmphasis: 'in Georgia',
    title: 'Jobs in Georgia: Tbilisi, Batumi, Kutaisi – JOBX',
    description:
      'Find jobs in the country of Georgia on JOBX. Browse vacancies by city, field and schedule, and compare salaries and requirements.',
  },
  business: {
    heading: 'Post a job in Georgia',
    title: 'Post a Job in Georgia – JOBX for Employers',
    description:
      'Post a job on JOBX for free without registering. Manage candidates and CVs with a company account. Compare Free, Standard, VIP and Super VIP placements.',
    intro:
      'Post a job for free, with no registration. With a company account you manage candidates and CVs in one place.',
  },
  brand: 'JOBX',
} as const;

export function englishSearchDescription(heading: string) {
  return `${heading} on JOBX: compare salaries, schedules, responsibilities and requirements.`;
}

export function englishPageLabel(page: number) {
  return `Page ${page}`;
}

export function englishLandingSummary(
  landing: Parameters<typeof englishLandingHeading>[0],
) {
  return `${englishLandingHeading(landing)}. Compare pay, schedules and requirements in the original listings.${landing.trait === 'daily' || landing.trait === 'daily-100' ? ' A daily pay rate does not necessarily mean daily payment; check the payment schedule with the employer.' : ''}`;
}

/** Round down, never imply more vacancies than the live count supports. */
export function roundedEnglishVacancyCount(count: number) {
  if (!Number.isFinite(count) || count < 50) return null;
  const step = count >= 1000 ? 100 : 10;
  return (Math.floor(count / step) * step).toLocaleString('en-US') + '+';
}
/* "Teaching and education Jobs" read as a slip; result titles take title case.
   Short joining words stay lower case, and "IT" or "₾100" are left as written. */
const lowerTitleWords = new Set(['and', 'in', 'from', 'of', 'or', 'with']);
export function englishTitleCase(heading: string) {
  return heading
    .split(' ')
    .map((word, index) =>
      index > 0 && lowerTitleWords.has(word)
        ? word
        : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join(' ');
}

/* Searchers add the year and want a live list, as in Georgian. Longest first;
   the brand, then the count, give way to a long heading. */
export function englishLandingTitle(
  landing: Parameters<typeof englishLandingHeading>[0],
  count?: number,
  page = 1,
  year = currentYear(),
) {
  return englishCountedTitle(
    englishTitleCase(englishLandingHeading(landing)),
    count,
    page,
    year,
  );
}
export function englishCountedTitle(
  heading: string,
  count?: number,
  page = 1,
  year = currentYear(),
) {
  const rounded =
    count === undefined ? null : roundedEnglishVacancyCount(count);
  const pageLabel = page > 1 ? ` — ${englishPageLabel(page)}` : '';
  for (const title of [
    `${heading} ${year}${rounded ? `: ${rounded} Vacancies` : ''}${pageLabel} – JOBX`,
    `${heading} ${year}${rounded ? `: ${rounded} Vacancies` : ''}${pageLabel}`,
    `${heading} ${year}${pageLabel}`,
  ])
    if (title.length <= 70) return title;
  return `${heading}${pageLabel}`;
}
