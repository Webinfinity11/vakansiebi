import '../worker/adapters';
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findjobs } from '../worker/adapters/findjobs';
import { UnavailableVacancy } from '../worker/adapters/module';

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/findjobs-${name}`, import.meta.url), 'utf8');
const at = (t: TestContext) =>
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-28T09:00:00Z') });

void test('findjobs ids come only from the Georgian vacancy address on the board host', () => {
  const id = (url: string) => findjobs.externalId(new URL(url));
  assert.equal(
    id('https://findjobs.ge/vacancy/WNYSRTVB-real-estate-agent'),
    'WNYSRTVB',
  );
  assert.equal(id('https://findjobs.ge/vacancy/WNYSRTVB'), 'WNYSRTVB');
  assert.equal(id('https://findjobs.ge/en/vacancy/WNYSRTVB-real-estate-agent'), null);
  assert.equal(id('https://www.findjobs.ge/vacancy/WNYSRTVB-real-estate-agent'), null);
  assert.equal(id('https://demo.findjobs.ge/vacancy/WNYSRTVB'), null);
  assert.equal(id('https://findjobs.ge/vacancy/wnysrtvb-real-estate-agent'), null);
  assert.equal(id('https://findjobs.ge/vacancy/WNYSRTVB-x/apply'), null);
  assert.equal(id('https://findjobs.ge/company/nonneberg-rjkr34'), null);
  assert.equal(findjobs.publicUrl('WNYSRTVB'), 'https://findjobs.ge/vacancy/WNYSRTVB');
  assert.equal(
    findjobs.detailRequestUrl('https://findjobs.ge/vacancy/WNYSRTVB-real-estate-agent'),
    'https://findjobs.ge/vacancy/WNYSRTVB-real-estate-agent',
  );
  assert.deepEqual(findjobs.config.hosts, ['findjobs.ge']);
});

void test('job sitemap lists each own vacancy once, most recently changed first', () => {
  const xml = fixture('sitemap.xml');
  const links = findjobs.listLinks(xml);
  assert.equal(links.length, 70);
  assert.equal(new Set(links.map((l) => l.externalId)).size, 70);
  for (const link of links) {
    assert.equal(findjobs.externalId(new URL(link.url)), link.externalId);
    assert.equal(link.hints, undefined);
  }
  assert.equal(
    links[0].url,
    'https://findjobs.ge/vacancy/833EGFJ1-operator-kontakt-tsentra-so-znaniem-russkogo-yazyka',
  );
  const modified = links.map(
    (l) => xml.match(new RegExp(`${l.externalId}[^<]*</loc><lastmod>([^<]+)`))![1],
  );
  assert.deepEqual(modified, [...modified].sort().reverse());
  assert.equal(findjobs.listingUrl(1), 'https://findjobs.ge/sitemap-jobs-1.xml');
  assert.deepEqual(findjobs.listingInfo(xml), {
    reportedTotal: null,
    pageSize: null,
    totalPages: 1,
  });
  assert.deepEqual(findjobs.listLinks('<html>challenge</html>'), []);
});

void test('own vacancy keeps title, employer, pay, dates and the stated deadline', (t) => {
  at(t);
  const url = 'https://findjobs.ge/vacancy/WNYSRTVB-real-estate-agent';
  const job = findjobs.parseDetail(fixture('detail-direct.html'), url);
  assert.equal(job.title, 'უძრავი ქონების აგენტი');
  assert.equal(job.company, 'Nonneberg');
  assert.equal(job.city, 'თბილისი');
  assert.equal(job.employmentType, 'სრული განაკვეთი');
  assert.equal(job.mode, '');
  assert.equal(job.salary, '₾6000 / თვეში');
  assert.equal(job.salaryMin, 6000);
  assert.equal(job.currency, 'GEL');
  assert.equal(job.salaryPeriod, 'თვე');
  assert.equal(job.datePosted, '2026-12-13');
  assert.equal(job.deadline, '2027-01-13');
  assert.equal(job.url, url);
  assert.equal(job.source, 'findjobs.ge');
  assert.match(job.description, /^Nonneberg Ltd – წამყვანი საერთაშორისო/);
  assert.match(job.description, /პიროვნული ზრდის შესაძლებლობა\.$/);
  assert.ok(!job.description.includes('გააზიარე'));
  assert.deepEqual(job.applicationLinks, []);
  assert.deepEqual(job.facts, [
    { label: 'კატეგორია', value: 'გაყიდვები' },
    {
      label: 'თარგმანი',
      value: 'ავტომატურად ნათარგმნია ორიგინალი განცხადებიდან',
    },
  ]);
  // The bare reference redirects to this page, so it is the same vacancy.
  assert.equal(
    findjobs.parseDetail(fixture('detail-direct.html'), findjobs.publicUrl('WNYSRTVB')).title,
    job.title,
  );
  // A notice chip before the city ("მხოლოდ 18+") is not the place.
  const noticed = findjobs.parseDetail(
    fixture('detail-direct.html').replace(
      '<span class="chip fj-arrive-chip"',
      '<span class="chip chip-brand fj-arrive-chip">მხოლოდ 18+</span><span class="chip fj-arrive-chip"',
    ),
    url,
  );
  assert.equal(noticed.city, job.city);
  assert.equal(noticed.employmentType, job.employmentType);
  // A listing past its last day has no scale; the header line still gives the posting day.
  const ended = findjobs.parseDetail(
    fixture('detail-direct.html').replaceAll('scale-ends', 'scale-gone'),
    url,
  );
  assert.equal(ended.datePosted, job.datePosted);
});

void test('remote hourly vacancy: no city, no assumed deadline, listing end kept as a fact', (t) => {
  at(t);
  const job = findjobs.parseDetail(
    fixture('detail-translated.html'),
    'https://findjobs.ge/vacancy/833EGFJ1-operator-kontakt-tsentra-so-znaniem-russkogo-yazyka',
  );
  assert.equal(job.title, 'რუსულენოვანი საკონტაქტო ცენტრის ოპერატორი');
  assert.equal(job.company, 'Naymark');
  assert.equal(job.city, '');
  assert.equal(job.mode, 'დისტანციური');
  assert.equal(job.employmentType, 'ნახევარი განაკვეთი');
  assert.equal(job.salary, '₾5 საათში');
  assert.equal(job.salaryMin, 5);
  assert.equal(job.salaryPeriod, 'საათი');
  assert.equal(job.datePosted, '2026-12-27');
  assert.equal(job.deadline, '');
  assert.ok(
    job.facts?.some(
      (f) => f.label === 'განცხადების ბოლო დღე' && f.value === '2027-01-26',
    ),
  );
});

void test('vacancy without structured data still parses; the "other" bucket is not a city', (t) => {
  at(t);
  const html = fixture('detail-plain.html');
  assert.ok(!html.includes('JobPosting'));
  const job = findjobs.parseDetail(html, 'https://findjobs.ge/vacancy/X3D2106V-diasakhlisi');
  assert.equal(job.title, 'დიასახლისი');
  assert.equal(job.company, 'რესტორანი "მიმინო"');
  assert.equal(job.city, '');
  assert.equal(job.employmentType, 'სრული განაკვეთი');
  assert.equal(job.salaryMin, 1800);
  assert.equal(job.datePosted, '2026-12-26');
  assert.equal(job.deadline, '');
  assert.equal(
    job.description,
    'ვეძებთ დიასახლისს ბაკურიანში, რესტორან მიმინოში. სამუშაო არის სეზონური.\nგანაცხადი გამოაგზავნეთ ამ გვერდზე არსებული ღილაკით.',
  );
  assert.deepEqual(job.facts, [
    { label: 'კატეგორია', value: 'დასუფთავება' },
    { label: 'განცხადების ბოლო დღე', value: '2027-01-25' },
  ]);
});

void test('a posting day ahead of today belongs to the previous year', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-05T09:00:00Z') });
  const job = findjobs.parseDetail(
    fixture('detail-direct.html'),
    'https://findjobs.ge/vacancy/WNYSRTVB-real-estate-agent',
  );
  assert.equal(job.datePosted, '2026-12-13');
  assert.equal(job.deadline, '2027-01-13');
});

void test('mirrored, closed and mismatched pages are refused', (t) => {
  at(t);
  const direct = fixture('detail-direct.html');
  const url = 'https://findjobs.ge/vacancy/WNYSRTVB-real-estate-agent';
  // Copied from another board, which the page does not name.
  assert.throws(
    () =>
      findjobs.parseDetail(
        fixture('detail-mirrored.html'),
        'https://findjobs.ge/vacancy/GW5V7E0H-fmg-distributsiis-operatori',
      ),
    UnavailableVacancy,
  );
  assert.throws(
    () => findjobs.parseDetail(direct.replace(' data-top-apply', ''), url),
    UnavailableVacancy,
  );
  assert.throws(
    () => findjobs.parseDetail(direct, 'https://findjobs.ge/vacancy/X3D2106V-diasakhlisi'),
    /identity/,
  );
  assert.throws(
    () => findjobs.parseDetail(direct.replace('ledger-flag--own', 'ledger-flag'), url),
    /origin/,
  );
  assert.throws(
    () => findjobs.parseDetail(direct.replaceAll('გამოქვეყნდა ', ''), url),
    /publication date/,
  );
});
