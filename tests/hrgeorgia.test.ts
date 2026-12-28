import '../worker/adapters';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hrgeorgia } from '../worker/adapters/hrgeorgia';
import { UnavailableVacancy } from '../worker/adapters/module';

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/hrgeorgia-${name}`, import.meta.url), 'utf8');
const detail = (id: number) => fixture(`detail-${id}.html`);

void test('only public hrgeorgia.ge vacancy addresses identify a vacancy', () => {
  const id = (url: string) => hrgeorgia.externalId(new URL(url));
  assert.equal(id('https://hrgeorgia.ge/vakansia/243-mzareuli'), '243');
  assert.equal(id('https://hrgeorgia.ge/vakansia/243'), '243');
  assert.equal(id('https://hrgeorgia.ge/vakansiebi/mzareuli'), null);
  assert.equal(id('https://hrgeorgia.ge/vakansia/243-mzareuli/edit'), null);
  assert.equal(id('https://hrgeorgia.ge/edit_job.php?id=243'), null);
  assert.equal(id('https://hr.ge/vakansia/243-mzareuli'), null);
  assert.equal(id('https://www.hrgeorgia.ge.example.com/vakansia/243'), null);
  assert.equal(hrgeorgia.publicUrl('243'), 'https://hrgeorgia.ge/vakansia/243');
  assert.equal(
    hrgeorgia.detailRequestUrl('https://hrgeorgia.ge/vakansia/243-mzareuli'),
    'https://hrgeorgia.ge/vakansia/243-mzareuli',
  );
  assert.deepEqual(hrgeorgia.config.hosts, ['hrgeorgia.ge']);
});

void test('the vacancy sitemap lists every vacancy once, newest first, with its posting day', () => {
  const xml = fixture('list.xml');
  assert.equal(hrgeorgia.listingUrl(1), 'https://hrgeorgia.ge/sitemap-jobs.xml');
  assert.deepEqual(hrgeorgia.listingInfo(xml), {
    reportedTotal: null,
    pageSize: null,
    totalPages: 1,
  });
  const links = hrgeorgia.listLinks(xml);
  assert.equal(links.length, 116);
  assert.equal(new Set(links.map((l) => l.externalId)).size, links.length);
  assert.deepEqual(links[0], {
    externalId: '252',
    url: 'https://hrgeorgia.ge/vakansia/252-diasakhlisi',
    hints: { datePosted: '2026-12-09' },
  });
  for (let i = 1; i < links.length; i++) {
    assert.ok(Number(links[i - 1].externalId) > Number(links[i].externalId));
    assert.ok(links[i - 1].hints!.datePosted! >= links[i].hints!.datePosted!);
  }
  assert.deepEqual(links.at(-1), {
    externalId: '104',
    url: 'https://hrgeorgia.ge/vakansia/104-laundry-attendant',
    hints: { datePosted: '2026-06-30' },
  });
  assert.deepEqual(hrgeorgia.listLinks('<html><body>blocked</body></html>'), []);
});

void test('a salaried vacancy keeps the printed figure and never a pay period', () => {
  const url = 'https://hrgeorgia.ge/vakansia/243-mzareuli';
  const job = hrgeorgia.parseDetail(detail(243), url);
  assert.equal(job.title, 'მზარეული');
  assert.equal(job.company, 'ლიკასთან');
  assert.equal(job.city, 'თბილისი');
  assert.equal(job.salary, '2500 ₾');
  assert.equal(job.salaryMin, 2500);
  assert.equal(job.currency, 'GEL');
  assert.equal(job.salaryPeriod, '');
  assert.equal(job.employmentType, 'სრული განაკვეთი');
  assert.equal(job.mode, '');
  assert.equal(job.datePosted, '2026-12-09');
  assert.equal(job.deadline, '');
  assert.equal(job.url, url);
  assert.equal(job.source, 'hrgeorgia.ge');
  assert.ok(job.description.startsWith('საკონდიტრო „ლიკასთან“'));
  assert.ok(job.description.includes('დაგვიკავშირდით: 510 003 380'));
  assert.ok(!job.description.includes('მსგავსი ვაკანსიები'));
  assert.ok(!job.description.includes('სრულად ნახვა'));
});

void test('a pay range gives its lower end', () => {
  const job = hrgeorgia.parseDetail(
    detail(250),
    'https://hrgeorgia.ge/vakansia/250-gaqidvebis-spetsialisti',
  );
  assert.equal(job.title, 'გაყიდვების სპეციალისტი');
  assert.equal(job.salary, '700–1400 ₾');
  assert.equal(job.salaryMin, 700);
  assert.equal(job.currency, 'GEL');
  assert.equal(job.salaryPeriod, '');
});

void test('negotiable pay stays empty and the contact e-mail joins the description', () => {
  const job = hrgeorgia.parseDetail(
    detail(242),
    // The number alone is a valid public address; the board redirects it to this page.
    'https://hrgeorgia.ge/vakansia/242',
  );
  assert.equal(
    job.title,
    'Primary / Secondary Substitute Teacher — Happy EDU',
  );
  assert.equal(job.company, 'Happy EDU / შპს ჰეფი ედუ');
  assert.equal(job.city, 'თბილისი / Tbilisi');
  assert.equal(job.employmentType, 'კონტრაქტი');
  assert.equal(job.salary, '');
  assert.equal(job.salaryMin, null);
  assert.equal(job.currency, '');
  assert.equal(job.datePosted, '2026-12-08');
  assert.ok(job.description.endsWith('ელ-ფოსტა: infohschool@gmail.com'));
  // The board's own address in the footer is not an application contact.
  assert.ok(!job.description.includes('infohrgeorgia@gmail.com'));
});

void test('the Remote label is a work mode, not an employment type', () => {
  const job = hrgeorgia.parseDetail(
    detail(180),
    'https://hrgeorgia.ge/vakansia/180-avejis-dizaineri',
  );
  assert.equal(job.title, 'ავეჯის დიზაინერი');
  assert.equal(job.company, 'Miodastudio');
  assert.equal(job.mode, 'დისტანციური');
  assert.equal(job.employmentType, '');
  assert.equal(job.datePosted, '2026-11-16');
});

void test('a page for another vacancy is refused and a removed one is unavailable', () => {
  assert.throws(
    () =>
      hrgeorgia.parseDetail(
        detail(243),
        'https://hrgeorgia.ge/vakansia/250-gaqidvebis-spetsialisti',
      ),
    /identity missing or mismatched/,
  );
  assert.throws(
    () =>
      hrgeorgia.parseDetail(
        detail(243).replace('"value":"243"', '"value":"244"'),
        'https://hrgeorgia.ge/vakansia/243-mzareuli',
      ),
    /identity missing or mismatched/,
  );
  assert.throws(
    () =>
      hrgeorgia.parseDetail(
        fixture('missing.html'),
        'https://hrgeorgia.ge/vakansia/999999-ar-arsebobs',
      ),
    UnavailableVacancy,
  );
  // An unrecognised page is a structural failure, not a withdrawn vacancy.
  assert.throws(
    () =>
      hrgeorgia.parseDetail(
        '<html><body>Just a moment...</body></html>',
        'https://hrgeorgia.ge/vakansia/243-mzareuli',
      ),
    /identity missing or mismatched/,
  );
});
