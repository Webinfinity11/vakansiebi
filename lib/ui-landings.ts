import { landingFor, landingOf, type Landing } from './seo-landing';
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

/** Same scope as the Georgian landing description; vacancy text is not translated. */
export function englishLandingDescription(
  landing: Parameters<typeof englishLandingHeading>[0],
  count?: number,
) {
  const heading = englishLandingHeading(landing);
  return `${heading} on JOBX, covering the country of Georgia.${count !== undefined ? ` Browse ${count} active vacancies.` : ''} Compare salaries, schedules, responsibilities and requirements.`;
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
      'Post a job on JOBX for free without registering. Manage candidates, CVs and your team with a company account. Compare Standard, VIP and Super VIP placements.',
    intro:
      'Post a job for free, with no registration. With a company account you manage candidates, CVs and your team in one place.',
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
export function englishLandingTitle(
  landing: Parameters<typeof englishLandingHeading>[0],
  count?: number,
  page = 1,
) {
  const heading = englishLandingHeading(landing).replace(/ jobs\b/, ' Jobs');
  const rounded =
    count === undefined ? null : roundedEnglishVacancyCount(count);
  return `${heading}${rounded ? `: ${rounded} Vacancies` : ''}${page > 1 ? ` — ${englishPageLabel(page)}` : ''} – JOBX`;
}
