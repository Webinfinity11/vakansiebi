import { categories } from './types';
import { subcategories } from './subcategories';
import { roleVocabulary } from './search-language';
import { searchUrlValue } from './search-url';
import { textSearch } from './search-text';

type SalaryDefinition = {
  label: string;
  genitive: string;
  slug: string;
  group: string;
  kind: 'legacy' | 'category' | 'profession';
  href: string;
  pattern?: string;
};
// The public salary explorer uses exactly the catalogue's categories and role rules.
// Existing profession URLs remain valid for bookmarks and search engines.
export const salaryRoles: SalaryDefinition[] = [
  ...roleVocabulary.map((role) => ({
    ...role,
    // A path segment cannot carry the space a multi-word query value keeps.
    slug: searchUrlValue('q', role.label).replace(/\s+/g, '-'),
    group: '',
    kind: 'legacy' as const,
    href: `/?q=${searchUrlValue('q', role.label)}`,
  })),
  ...categories.map((category) => ({
    label: category,
    genitive: category,
    group: category,
    slug: `category-${searchUrlValue('category', category)}`,
    kind: 'category' as const,
    href: `/?category=${searchUrlValue('category', category)}`,
  })),
  ...subcategories.map((role) => ({
    label: role.label,
    genitive: role.label,
    group: role.category,
    slug: role.id,
    kind: 'profession' as const,
    pattern: role.pattern,
    href: `/?category=${searchUrlValue('category', role.category)}&subcategory=${role.id}`,
  })),
];
/* A reader quotes pay in round figures: "1 026 ₾" reads as a statistic, not a
   salary. Monthly amounts go to the nearest 50, daily ones to the nearest 5. */
export function roundPay(value: number, period: 'month' | 'day') {
  const step = period === 'day' ? 5 : 50;
  return Math.round(value / step) * step || value;
}
export type SalarySample = {
  count: number;
  low: number;
  median: number;
  high: number;
};
export type SalaryRole = (typeof salaryRoles)[number] & {
  total: number;
  monthCount: number;
  dayCount: number;
  month: SalarySample | null;
  day: SalarySample | null;
};

/** Keep the same category/profession when opening the vacancies behind a comparison. */
export function salaryVacanciesHref(href: string, period: 'month' | 'day') {
  const [path, query = ''] = href.split('?');
  const params = new URLSearchParams(query);
  if (period === 'day') params.set('salaryPeriod', 'day');
  else params.delete('salaryPeriod');
  const search = params.toString();
  return path + (search ? `?${search}` : '');
}
export function salarySample(
  values: (number | string | null)[],
): SalarySample | null {
  const sorted = values
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  if (sorted.length < 8) return null;
  const at = (q: number) => {
    const n = (sorted.length - 1) * q,
      lo = Math.floor(n),
      hi = Math.ceil(n);
    return Math.round(sorted[lo] + (sorted[hi] - sorted[lo]) * (n - lo));
  };
  return {
    count: sorted.length,
    low: at(0.25),
    median: at(0.5),
    high: at(0.75),
  };
}
export function summarizeSalaries(
  rows: {
    title: string;
    category?: string;
    month: number | string | null;
    day: number | string | null;
  }[],
): SalaryRole[] {
  return salaryRoles.map((role) => {
    const match =
      role.kind === 'legacy'
        ? textSearch(role.label)
        : role.pattern
          ? (title: string) =>
              new RegExp(role.pattern!, 'i').test(
                title.normalize('NFKC').toLowerCase(),
              )
          : () => true;
    const jobs = rows.filter(
      (row) =>
        (role.kind === 'legacy' || row.category === role.group) &&
        match(row.title),
    );
    return {
      ...role,
      total: jobs.length,
      monthCount: jobs.filter(
        (row) => Number.isFinite(Number(row.month)) && Number(row.month) > 0,
      ).length,
      dayCount: jobs.filter(
        (row) => Number.isFinite(Number(row.day)) && Number(row.day) > 0,
      ).length,
      month: salarySample(jobs.map((row) => row.month)),
      day: salarySample(jobs.map((row) => row.day)),
    };
  });
}
