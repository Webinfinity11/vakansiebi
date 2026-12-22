import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  legalContactEmail,
  legalMetadata,
  legalUpdated,
  privacyPage,
  termsPage,
  type LegalPage,
} from '../lib/legal-pages';

const text = (page: LegalPage) =>
  [page.intro, ...page.sections.flatMap((s) => [s.heading, ...s.paragraphs])]
    .map((c) => `${c.ka}\n${c.en}`)
    .join('\n');
const headings = (page: LegalPage) => page.sections.map((s) => s.heading.ka);

void test('legal pages export indexable metadata with en-dash titles', () => {
  for (const [page, title, path] of [
    [termsPage, 'წესები და პირობები – JOBX', '/terms'],
    [privacyPage, 'კონფიდენციალურობის პოლიტიკა – JOBX', '/privacy'],
  ] as const) {
    const meta = legalMetadata(page);
    assert.equal(meta.title, title);
    assert.ok(!String(meta.title).includes('|'));
    assert.equal(meta.alternates?.canonical, `https://jobx.ge${path}`);
    assert.deepEqual(meta.robots, { index: true, follow: true });
    const source = readFileSync(`app${path}/page.tsx`, 'utf8');
    assert.match(source, /export const metadata = legalMetadata\(/);
  }
});

void test('both documents name the contact e-mail, the date and every copy is bilingual', () => {
  assert.equal(legalContactEmail, 'hr@jobx.ge');
  assert.equal(legalUpdated.ka, 'ბოლო განახლება: 30 ნოემბერი, 2026');
  for (const page of [termsPage, privacyPage]) {
    assert.ok(text(page).includes('hr@jobx.ge'));
    for (const copy of page.sections.flatMap((s) => [s.heading, ...s.paragraphs])) {
      assert.ok(copy.ka.trim() && copy.en.trim());
    }
    // Sections stay numbered in order.
    headings(page).forEach((h, i) => assert.ok(h.startsWith(`${i + 1}. `), h));
  }
});

void test('terms cover the key sections and current prices', () => {
  const body = text(termsPage);
  for (const heading of [
    'JOBX დასაქმების მხარე არ არის',
    'კანდიდატებისთვის',
    'დამსაქმებლებისთვის',
    'რა არის აკრძალული',
    'ფასიანი განთავსება',
    'ვაკანსიის ამოღება',
    'დავები და კანონი',
    'ცვლილებები',
  ])
    assert.ok(headings(termsPage).some((h) => h.endsWith(heading)), heading);
  assert.match(body, /სტანდარტული განთავსება 30 ₾ ღირს, VIP — 50 ₾/);
  assert.match(body, /SUPER VIP — 100 ₾/);
  assert.match(body, /არავის გადაუხადო ფული/);
  assert.match(body, /hr@jobx\.ge-ზე მოწერილი მოთხოვნის საფუძველზე/);
});

void test('privacy policy covers data, retention, cookies, processors and rights', () => {
  const body = text(privacyPage);
  for (const heading of [
    'რეზიუმე',
    'CV-ის გაგზავნა ვაკანსიაზე',
    'ქუქი-ფაილები და ანალიტიკა',
    'ვის გადაეცემა მონაცემები',
    'შენი უფლებები',
  ])
    assert.ok(headings(privacyPage).some((h) => h.endsWith(heading)), heading);
  for (const fact of [
    '12 თვემდე',
    '30 დღის შემდეგ',
    'Google Analytics',
    'Yandex Metrika',
    'Meta Pixel',
    'personaldata.ge',
    'პერსონალურ მონაცემთა დაცვის შესახებ',
  ])
    assert.ok(body.includes(fact), fact);
});
