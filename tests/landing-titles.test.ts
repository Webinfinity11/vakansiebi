import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countedTitle,
  landingHeading,
  landingDescription,
  landingFor,
  roundedVacancyCount,
} from '../lib/seo-landing';
import { landingStructuredData } from '../lib/locale-seo';
import { groupDigits } from '../lib/landing-facts';

void test('landing titles name the year and a rounded count, and shed parts to fit', () => {
  assert.equal(roundedVacancyCount(49), null);
  assert.equal(roundedVacancyCount(627), '620+');
  assert.equal(roundedVacancyCount(5339), `${groupDigits(5300)}+`);
  assert.equal(
    countedTitle('ვაკანსიები ბათუმში', 627, 1, '2026'),
    'ვაკანსიები ბათუმში 2026: 620+ განცხადება – JOBX',
  );
  // Too few to be worth a number: the year alone.
  assert.equal(
    countedTitle('ვაკანსიები ოზურგეთში', 12, 1, '2026'),
    'ვაკანსიები ოზურგეთში 2026 – JOBX',
  );
  assert.match(countedTitle('ვაკანსიები ბათუმში', 627, 3, '2026'), /— გვერდი 3/);
  const long = countedTitle('ა'.repeat(66), 900, 1, '2026');
  assert.ok(long.length <= 70 || long === 'ა'.repeat(66));
});

void test('Georgian landing structured data starts the trail at the front page', () => {
  const landing = landingFor(new URLSearchParams('category=მშენებლობა&city=ბათუმი'))!;
  const [crumbs, list] = landingStructuredData(landing, [
    { id: 'a', title: 'მშენებელი' },
  ]) as unknown as [
    { itemListElement: { name: string; item: string }[] },
    { numberOfItems: number },
  ];
  assert.equal(crumbs.itemListElement[0].name, 'ვაკანსიები');
  assert.equal(crumbs.itemListElement[0].item, 'https://jobx.ge/');
  assert.equal(
    crumbs.itemListElement.at(-1)!.item,
    'https://jobx.ge' + landing.path,
  );
  assert.equal(list.numberOfItems, 1);
});

void test('landing descriptions add the week\'s new postings and the usual pay, within 160 characters', () => {
  const daily = landingFor(new URLSearchParams('salaryPeriod=day'))!;
  const text = landingDescription(daily, 109, {
    fresh: 40,
    salary: { period: 'day', count: 60, low: 61, median: 80, high: 102 },
  });
  assert.match(text, /109 აქტიური განცხადება, ბოლო კვირაში დაემატა 40 ახალი\./);
  assert.match(text, /ხელფასი ძირითადად 60–100 ₾ დღეში\./);
  assert.ok(text.length <= 160);
  // No figures: the plain description is unchanged.
  assert.doesNotMatch(landingDescription(daily, 109), /ბოლო კვირაში/);
  // More new postings than the live count never reads as more than all of them.
  assert.match(
    landingDescription(daily, 5, { fresh: 9, salary: null }),
    /დაემატა 5 ახალი\./,
  );
});

void test('daily pay from 100 GEL is its own page, and the daily list keeps its address', () => {
  const high = landingFor(new URLSearchParams('salaryPeriod=day&salaryFrom=100'))!;
  assert.equal(high.trait, 'daily-100');
  assert.equal(high.path, '/?salaryPeriod=day&salaryFrom=100');
  assert.equal(landingHeading(high), 'ვაკანსიები დღიური ანაზღაურებით 100 ლარიდან');
  // Parameter order does not matter; the canonical one is fixed.
  assert.equal(
    landingFor(new URLSearchParams('salaryFrom=100&salaryPeriod=day'))!.path,
    high.path,
  );
  assert.equal(landingFor(new URLSearchParams('salaryPeriod=day'))!.trait, 'daily');
  // Other thresholds, or a threshold alone, stay searches.
  assert.equal(landingFor(new URLSearchParams('salaryPeriod=day&salaryFrom=90')), null);
  assert.equal(landingFor(new URLSearchParams('salaryFrom=100')), null);
  assert.equal(
    landingFor(new URLSearchParams('salaryPeriod=day&salaryFrom=100&remote=true')),
    null,
  );
  // A city narrows it like any other condition.
  assert.equal(
    landingFor(new URLSearchParams('city=tbilisi&salaryPeriod=day&salaryFrom=100'))!.path,
    '/?city=tbilisi&salaryPeriod=day&salaryFrom=100',
  );
});

void test('a busy day speaks of today; a quiet one falls back to the week', () => {
  const city = landingFor(new URLSearchParams('city=tbilisi'))!;
  assert.match(
    landingDescription(city, 5339, { fresh: 1298, today: 180, salary: null }),
    new RegExp(`${groupDigits(5339)} აქტიური განცხადება, დღეს დაემატა 180 ახალი\\.`),
  );
  assert.match(
    landingDescription(city, 5339, { fresh: 1298, today: 2, salary: null }),
    new RegExp(`ბოლო კვირაში დაემატა ${groupDigits(1298)} ახალი\\.`),
  );
});
