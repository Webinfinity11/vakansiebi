import { roleVocabulary } from './search-language';
import { textSearch } from './search-text';
import { roundPay, salarySample } from './salary-pages';

export type CompanySalaryRow = {
  title: string;
  month: number | string | null;
  day: number | string | null;
};
export type CompanySalary = {
  period: 'month' | 'day';
  /** Listings with a stated amount for this period. */
  count: number;
  /** Rounded figures: quartiles from eight listings up, else lowest and highest. */
  low: number;
  high: number;
  median: number | null;
  /** Positions named in the reviewed vocabulary, with their rounded typical pay. */
  roles: { label: string; pay: number; count: number }[];
};

/* Three stated amounts is the floor: fewer would describe one vacancy, not what
   the employer pays. Below eight the honest summary is the span, not quartiles. */
export const companySalaryMinimum = 3;
const matchers = roleVocabulary.map((role) => ({
  label: role.label,
  match: textSearch(role.label),
}));
const amount = (value: number | string | null) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
};

export function companySalary(
  rows: readonly CompanySalaryRow[],
): CompanySalary | null {
  const monthly = rows.filter((row) => amount(row.month) !== null);
  const daily = rows.filter((row) => amount(row.day) !== null);
  const period =
    monthly.length >= companySalaryMinimum
      ? 'month'
      : daily.length >= companySalaryMinimum
        ? 'day'
        : null;
  if (!period) return null;
  const stated = period === 'month' ? monthly : daily;
  const pays = stated.map((row) => amount(row[period])!).sort((a, b) => a - b);
  const sample = salarySample(pays);
  const round = (value: number) => roundPay(value, period);
  const byRole = new Map<string, number[]>();
  for (const row of stated) {
    const role = matchers.find(({ match }) => match(row.title));
    if (!role) continue;
    byRole.set(role.label, [
      ...(byRole.get(role.label) ?? []),
      amount(row[period])!,
    ]);
  }
  const roles = [...byRole]
    .map(([label, values]) => {
      const sorted = values.sort((a, b) => a - b);
      return {
        label,
        pay: round(sorted[Math.floor((sorted.length - 1) / 2)]),
        count: sorted.length,
      };
    })
    .sort((a, b) => b.count - a.count || b.pay - a.pay)
    .slice(0, 6);
  return {
    period,
    count: stated.length,
    low: round(sample ? sample.low : pays[0]),
    high: round(sample ? sample.high : pays[pays.length - 1]),
    median: sample ? round(sample.median) : null,
    roles,
  };
}

/** "ნიკორას ვაკანსიები" → "ნიკორას ხელფასები"; "X — ვაკანსიები" → "X — ხელფასები". */
export function companySalaryHeading(vacancyTitle: string) {
  return vacancyTitle.replace(/ვაკანსიები$/, 'ხელფასები');
}
