import test from 'node:test';
import assert from 'node:assert/strict';
import { countedTitle, landingFor, roundedVacancyCount } from '../lib/seo-landing';
import { landingStructuredData } from '../lib/locale-seo';

void test('landing titles name the year and a rounded count, and shed parts to fit', () => {
  assert.equal(roundedVacancyCount(49), null);
  assert.equal(roundedVacancyCount(627), '620+');
  assert.match(roundedVacancyCount(5339)!, /^5\D?300\+$/);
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
