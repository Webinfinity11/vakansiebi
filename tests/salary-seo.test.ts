import assert from 'node:assert/strict';
import test from 'node:test';
import { groupDigits } from '../lib/landing-facts';
import { roundPay, type SalaryRole } from '../lib/salary-pages';
import {
  salaryDescription,
  salaryIntro,
  salaryTitle,
  salaryUpdated,
} from '../lib/salary-seo';

const role = (patch: Partial<SalaryRole>): SalaryRole =>
  ({
    label: 'ფინანსები',
    genitive: 'ფინანსები',
    slug: 'category-finansebi',
    group: 'ფინანსები',
    kind: 'category',
    href: '/?category=finansebi',
    total: 611,
    monthCount: 86,
    dayCount: 0,
    month: { count: 86, low: 1026, median: 1700, high: 2500 },
    day: null,
    ...patch,
  }) as SalaryRole;

void test('pay is rounded the way people quote it', () => {
  assert.equal(roundPay(1026, 'month'), 1050);
  assert.equal(roundPay(1001, 'month'), 1000);
  assert.equal(roundPay(1994, 'month'), 2000);
  assert.equal(roundPay(62, 'day'), 60);
});

void test('salary titles carry the year and the rounded median, within a result', () => {
  const title = salaryTitle(role({}), '2026');
  assert.equal(
    title,
    `ფინანსები — ხელფასები 2026: დაახლოებით ${groupDigits(1700)} ₾ თვეში`,
  );
  assert.ok(title.length + ' – JOBX'.length <= 70);
  const pharmacist = role({
    kind: 'legacy',
    label: 'ფარმაცევტი',
    genitive: 'ფარმაცევტის',
  });
  assert.match(salaryTitle(pharmacist, '2026'), /^ფარმაცევტის ხელფასი 2026: /);
  assert.equal(
    salaryTitle(role({ month: null, day: null }), '2026'),
    'ფინანსები — ხელფასები 2026',
  );
});

void test('descriptions state the range and stay within 160 characters', () => {
  const text = salaryDescription(role({}));
  assert.match(text, /86 განცხადებაში მითითებული თვიური ხელფასის შუა 50%/);
  assert.ok(text.includes(`${groupDigits(1050)}–${groupDigits(2500)} ₾`));
  assert.ok(text.length <= 160);
});

void test('a category is never called a profession, and the date is stated', () => {
  const intro = salaryIntro(role({}), '8 დეკემბერი 2026');
  assert.match(intro, /^კატეგორიაში „ფინანსები“ 611 აქტიური განცხადებაა\./);
  assert.doesNotMatch(intro, /პროფესიისთვის/);
  assert.match(intro, /განახლდა: 8 დეკემბერი 2026\.$/);
  assert.equal(
    salaryUpdated(new Date('2026-12-07T21:30:00Z')),
    '8 დეკემბერი 2026',
  );
});
