import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from 'cheerio';
import { listLinks, parseDetail } from '../worker/adapters';

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/awork-${name}`, import.meta.url), 'utf8');
const pages = [1, 2, 3].map((n) => fixture(`detail-${n}.html`));
const urls = pages.map((html) =>
  load(html)('link[rel="canonical"]').attr('href')!,
);

void test('fresh awork sitemap discovers the captured vacancies newest first', () => {
  const links = listLinks('awork', fixture('list.xml'));
  assert.ok(links.length > 200);
  assert.equal(
    new Set(links.map((link) => link.externalId)).size,
    links.length,
  );
  for (const [i, url] of urls.entries())
    assert.equal(links[i].externalId, url.match(/vacancy\/([a-f0-9]{24})/)![1]);
});

void test('live h1 markup retains identity, company, dates, description and application URL', (t) => {
  t.mock.timers.enable({
    apis: ['Date'],
    now: new Date('2026-11-30T12:00:00Z'),
  });
  const expected = [
    [
      'სამეურნეო განყოფილების სპეციალისტი',
      'ისი პარი',
      'https://ici-paris.selfrecruit.ge/s/VpPQ1',
    ],
    ['ყასაბი', 'აჭარა ჯგუფი', 'https://wrk.ge/Vyw2uEhWBq'],
  ];
  for (const [i, [title, company, apply]] of expected.entries()) {
    const job = parseDetail('awork', pages[i], urls[i]);
    assert.equal(job.title, title);
    assert.equal(job.company, company);
    assert.equal(job.city, 'თბილისი');
    assert.equal(job.datePosted, '2026-11-30');
    assert.equal(job.deadline, '2026-12-30');
    assert.ok(job.description.includes(apply));
    assert.deepEqual(job.applicationLinks, [{ label: apply, url: apply }]);
    assert.equal(job.salary, '');
    assert.deepEqual(job.warnings, []);
    assert.ok(!job.description.includes('მსგავსი ვაკანსიები'));
  }
});

void test('region-only source address stays explicit and vacancy contact text survives', (t) => {
  t.mock.timers.enable({
    apis: ['Date'],
    now: new Date('2026-11-30T12:00:00Z'),
  });
  const job = parseDetail('awork', pages[2], urls[2]);
  assert.equal(job.title, 'სავაჭრო წარმომადგენელი (პრისეილერი) - ბათუმი');
  assert.equal(job.company, 'შპს მზიური');
  assert.equal(job.datePosted, '2026-11-27');
  assert.equal(job.deadline, '2026-12-27');
  assert.equal(job.city, '');
  assert.ok(
    job.facts?.some(
      ({ label, value }) => label === 'მისამართი' && value === 'აჭარა',
    ),
  );
  assert.equal(job.employmentType, 'სრული განაკვეთი');
  assert.match(job.description, /032 2 00 11 55/);
});

void test('h1 salary and mailto text retain the existing parsing rules', () => {
  const $ = load(pages[0]);
  $('.overview-item')
    .filter(
      (_, el) => $(el).find('.overview-item-title').text().trim() === 'ხელფასი',
    )
    .find('.overview-item-info')
    .text('1100-1500 ₾');
  $('.job-detail-description').append(
    '<p><a href="mailto:awork-test@example.com">გამოგზავნეთ რეზიუმე</a></p>',
  );
  const job = parseDetail('awork', $.html(), urls[0]);
  assert.equal(job.salary, '1100-1500 ₾');
  assert.equal(job.salaryMin, 1100);
  assert.equal(job.currency, 'GEL');
  assert.match(job.description, /awork-test@example.com/);
});

void test('wrong canonical, absent heading and unrelated recommendation headings cannot import', () => {
  assert.throws(() => parseDetail('awork', pages[0], urls[1]), /identity/);
  const $ = load(pages[0]);
  $('.vacancy-info .vacancy-content h1').remove();
  assert.throws(() => parseDetail('awork', $.html(), urls[0]), /structure/);
});

void test('the company is read from the redesigned business card too', () => {
  const page = readFileSync(new URL('./fixtures/awork-detail-1.html', import.meta.url), 'utf8');
  const redesigned = page.replace(/company-info /g, 'biz-card-title ');
  assert.notEqual(redesigned, page);
  const url = 'https://awork.ge/user/vacancy/' + page.match(/user\/vacancy\/([a-f0-9]{24})/)![1];
  assert.equal(parseDetail('awork', redesigned, url).company, parseDetail('awork', page, url).company);
  assert.ok(parseDetail('awork', redesigned, url).company);
});
