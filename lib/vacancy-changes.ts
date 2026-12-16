import type { Vacancy } from './types';

export type VacancyChange = { label: string; before: string; after: string };

const contacts = (v: Vacancy) =>
  [
    ...(v.facts || []).map((f) => `${f.label}: ${f.value}`),
    ...(v.applicationLinks || []).map((l) => `${l.label}: ${l.url}`),
  ].join('\n');
const fields: [string, (v: Vacancy) => string | undefined][] = [
  ['პოზიცია', (v) => v.title],
  ['კომპანია', (v) => v.company],
  ['მიმართულება', (v) => v.category],
  ['ქალაქი', (v) => v.city],
  ['სამუშაო რეჟიმი', (v) => v.mode],
  ['განაკვეთი', (v) => v.employmentType],
  ['ანაზღაურება', (v) => v.salary],
  ['ბოლო ვადა', (v) => v.deadline],
  ['დაკავშირების გზა', contacts],
  ['ლოგო', (v) => v.logoUrl],
  ['აღწერა', (v) => v.description],
];
const tidy = (value: string | undefined) => (value ?? '').replace(/\r\n/g, '\n').trim();

/** What differs between the version visitors see and the one waiting for a decision. */
export function vacancyChanges(live: Vacancy, next: Vacancy): VacancyChange[] {
  return fields.flatMap(([label, read]) => {
    const before = tidy(read(live));
    const after = tidy(read(next));
    return before === after ? [] : [{ label, before, after }];
  });
}

/** Only the lines that were taken out or added: a long text with one new line reads as one line. */
export function changedLines({ before, after }: VacancyChange) {
  const split = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);
  const old = split(before);
  const fresh = split(after);
  const removed = old.filter((line) => !fresh.includes(line));
  const added = fresh.filter((line) => !old.includes(line));
  // The same lines in another order are still a change; show both texts whole.
  return removed.length || added.length ? { removed, added } : { removed: old, added: fresh };
}
