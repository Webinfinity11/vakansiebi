import { groupDigits } from './landing-facts';
import { roundPay, type SalaryRole } from './salary-pages';
import { currentYear } from './seo-landing';

const months = [
  'იანვარი',
  'თებერვალი',
  'მარტი',
  'აპრილი',
  'მაისი',
  'ივნისი',
  'ივლისი',
  'აგვისტო',
  'სექტემბერი',
  'ოქტომბერი',
  'ნოემბერი',
  'დეკემბერი',
];
/** "8 დეკემბერი 2026", in Tbilisi: the figures are recomputed within the hour. */
export function salaryUpdated(now = new Date()) {
  const [year, month, day] = now
    .toLocaleDateString('en-CA', { timeZone: 'Asia/Tbilisi' })
    .split('-')
    .map(Number);
  return `${day} ${months[month - 1]} ${year}`;
}

/** The figures a page leads with: monthly when stated, daily otherwise. */
function leading(role: SalaryRole) {
  if (role.month) return { period: 'month' as const, sample: role.month };
  if (role.day) return { period: 'day' as const, sample: role.day };
  return null;
}
const per = (period: 'month' | 'day') => (period === 'day' ? 'დღეში' : 'თვეში');

/** The page's own name, as on screen: "ფარმაცევტის ხელფასი", "ფინანსები — ხელფასები". */
export function salaryHeading(role: SalaryRole) {
  return role.kind === 'legacy'
    ? `${role.genitive} ხელფასი`
    : `${role.label} — ხელფასები`;
}

/* "ფარმაცევტის ხელფასი 2026: დაახლოებით 1 500 ₾ თვეში" — the question people
   type, answered in the result itself. The median, rounded, is what
   "დაახლოებით" promises; parts fall away until it fits. */
export function salaryTitle(role: SalaryRole, year = currentYear()) {
  const heading = salaryHeading(role);
  const lead = leading(role);
  const amount = lead
    ? `: დაახლოებით ${groupDigits(roundPay(lead.sample.median, lead.period))} ₾ ${per(lead.period)}`
    : '';
  // contentMetadata adds " – JOBX" (7 characters); a result shows about 70.
  for (const title of [`${heading} ${year}${amount}`, `${heading} ${year}`])
    if (title.length <= 63) return title;
  return heading;
}

export function salaryDescription(role: SalaryRole) {
  const lead = leading(role);
  if (!lead)
    return 'აქტიურ ვაკანსიებში მითითებული საწყისი ანაზღაურება და შესაბამისი ვაკანსიები. მონაცემები ყოველდღიურად ახლდება.';
  const { sample, period } = lead;
  const low = groupDigits(roundPay(sample.low, period));
  const high = groupDigits(roundPay(sample.high, period));
  const median = groupDigits(roundPay(sample.median, period));
  const kind = period === 'day' ? 'დღიური' : 'თვიური';
  const range = low === high ? `დაახლოებით ${low} ₾-ია` : `${low}–${high} ₾-ია`;
  const text = `${groupDigits(sample.count)} განცხადებაში მითითებული ${kind} ხელფასის შუა 50% ${range}, შუა მაჩვენებელი ${median} ₾.`;
  const tail = ' მონაცემები აქტიური ვაკანსიებიდანაა და ყოველდღიურად ახლდება.';
  return (text + tail).length <= 160 ? text + tail : text;
}

/* A category is not a profession: "კატეგორიაში „ფინანსები“", never "ამ პროფესიისთვის". */
export function salaryIntro(role: SalaryRole, updated = salaryUpdated()) {
  const count = groupDigits(role.total);
  const where =
    role.kind === 'legacy'
      ? `${role.genitive} ${count} აქტიური ვაკანსიაა.`
      : role.kind === 'category'
        ? `კატეგორიაში „${role.label}“ ${count} აქტიური განცხადებაა.`
        : `მიმართულებაში „${role.label}“ ${count} აქტიური განცხადებაა.`;
  return `${where} ქვემოთ მოცემულია მხოლოდ განცხადებებში მითითებული საწყისი თანხები. მონაცემები განახლდა: ${updated}.`;
}

/** The index: how much is behind it, in one sentence a result can show. */
export function salaryIndexDescription(roles: SalaryRole[]) {
  const stated = roles
    .filter((role) => role.kind === 'category')
    .reduce((sum, role) => sum + role.monthCount, 0);
  const fields = roles.filter(
    (role) => role.kind !== 'legacy' && role.month,
  ).length;
  if (!stated || !fields)
    return 'შეადარე აქტიურ ვაკანსიებში მითითებული ანაზღაურება პროფესიების მიხედვით. თვიური და დღიური თანხები ცალ-ცალკე.';
  return `შეადარე ${groupDigits(stated)} ვაკანსიაში მითითებული თვიური ხელფასი ${fields} სფეროსა და პროფესიაში. თვიური და დღიური თანხები ცალ-ცალკე, მონაცემები ყოველდღიურად ახლდება.`;
}
