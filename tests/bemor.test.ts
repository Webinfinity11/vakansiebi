// The registry first: a module imported on its own would start the import cycle half-way.
import '../worker/adapters';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { UnavailableVacancy } from '../worker/adapters/module';
import { bemor } from '../worker/adapters/bemor';

// Captured 2026-12-28 and trimmed. The vacancy pages lost their styling, icons and the page
// state the parser does not read; the board keeps eight of its 113 cards (without the
// account and package ids) and three of their description rows, cut into chunks again the
// way the site streams them.
const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/bemor-${name}`, import.meta.url), 'utf8');
const list = fixture('list.html');
const consultant = 'podsy-გაყიდვების-კონსულტანტი-1';
const manager = 'podsy-კატეგორიის-მენეჯერი';
const encoded =
  'podsy-%E1%83%92%E1%83%90%E1%83%A7%E1%83%98%E1%83%93%E1%83%95%E1%83%94%E1%83%91%E1%83%98%E1%83%A1-%E1%83%99%E1%83%9D%E1%83%9C%E1%83%A1%E1%83%A3%E1%83%9A%E1%83%A2%E1%83%90%E1%83%9C%E1%83%A2%E1%83%98-1';

/** The board with its cards changed, as one unsplit chunk of page state. */
function board(change: (cards: Record<string, unknown>[]) => void) {
  const state = [
    ...list.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g),
  ]
    .map((m) => JSON.parse(m[1]) as string)
    .join('');
  const start = state.indexOf('"initialJobs":') + '"initialJobs":'.length;
  const end = state.indexOf(',"skills":', start);
  const cards = JSON.parse(state.slice(start, end)) as Record<
    string,
    unknown
  >[];
  change(cards);
  const next = state.slice(0, start) + JSON.stringify(cards) + state.slice(end);
  return `<script>self.__next_f.push([1,${JSON.stringify(next)}])</script>`;
}

void test('a Georgian slug gives one id whether or not the address is percent-encoded', () => {
  for (const address of [
    `https://bemor.io/jobs/${encoded}`,
    `https://bemor.io/jobs/${consultant}`,
    `https://jobs.bemor.io/jobs/${encoded}/`,
    `https://bemor.io/jobs/${encoded.toLowerCase()}`,
  ])
    assert.equal(bemor.externalId(new URL(address)), consultant);
  assert.equal(bemor.publicUrl(consultant), `https://bemor.io/jobs/${encoded}`);
  assert.equal(
    bemor.externalId(new URL(bemor.publicUrl(consultant))),
    consultant,
  );
  assert.equal(
    bemor.detailRequestUrl(bemor.publicUrl(consultant)),
    `https://jobs.bemor.io/${encoded}`,
  );
  assert.equal(
    bemor.externalId(new URL('https://bemor.io/jobs/zooinc-qa')),
    'zooinc-qa',
  );
});

void test('other hosts, other pages and malformed addresses are not vacancies', () => {
  for (const address of [
    `https://hrthoth.com/jobs/${encoded}`,
    `https://www.bemor.io/jobs/${encoded}`,
    `https://jobs.bemor.io/${encoded}`,
    `https://bemor.io/jobs/${encoded}?apply=true`,
    'https://bemor.io/jobs',
    'https://bemor.io/jobs/',
    'https://bemor.io/jobs/zooinc-qa/apply',
    'https://bemor.io/company-profile/podsy-143fc9e9',
    'https://bemor.io/jobs/zooinc_qa',
    'https://bemor.io/jobs/zooinc--qa',
    'https://bemor.io/jobs/%E1%83',
    'https://bemor.io/jobs/a%2Fb',
  ])
    assert.equal(bemor.externalId(new URL(address)), null, address);
  assert.throws(
    () => bemor.detailRequestUrl('https://bemor.io/pricing'),
    /Invalid bemor.io vacancy URL/,
  );
  assert.deepEqual(bemor.config.hosts, ['bemor.io', 'jobs.bemor.io']);
});

void test('the board lists its open vacancies newest first with their posting days', () => {
  const links = bemor.listLinks(list);
  assert.deepEqual(
    links.map((link) => [link.externalId, link.hints?.datePosted]),
    [
      [consultant, '2026-12-11'],
      ['gmt-hospitality-შეფ-დეპარდი', '2026-12-02'],
      [manager, '2026-11-27'],
      ['gmt-hospitality-sous-chef-1', '2026-10-22'],
      ['hampshire-pharmacy-senior-full-stack-developer', '2025-11-22'],
      [
        'maven-კორპორატიული-გაყიდვების-სპეციალისტი-ფინანსური-სექტორი',
        '2025-11-01',
      ],
      ['პური-გულიანი-puri-guliani-დიასახლისი-1', '2025-10-24'],
      ['zooinc-qa', '2025-10-19'],
    ],
  );
  assert.equal(links[0].url, `https://bemor.io/jobs/${encoded}`);
  for (const link of links) {
    assert.equal(bemor.externalId(new URL(link.url)), link.externalId);
    assert.equal(
      link.hints?.city,
      'თბილისი',
    );
  }
  const salaried = (id: string) =>
    links.find((link) => link.externalId === id)?.hints?.salaried;
  assert.equal(salaried(manager), true);
  assert.equal(salaried(consultant), false);
  // "$$90,000-$120,000" under a "$$" sign is not a figure to filter by.
  assert.equal(
    salaried('hampshire-pharmacy-senior-full-stack-developer'),
    false,
  );
});

void test('the board reports no total and is a single page', () => {
  assert.deepEqual(bemor.listingInfo(list), {
    reportedTotal: null,
    pageSize: null,
    totalPages: 1,
  });
  assert.equal(bemor.listingUrl(1), 'https://jobs.bemor.io/');
  assert.equal(bemor.listingUrl(2), 'https://jobs.bemor.io/');
});

void test('closed, hidden, deleted, repeated and malformed cards are not listed', () => {
  const html = board((cards) => {
    cards[0].status = 'closed';
    cards[1].hidden_at = '2026-12-20T10:00:00+00:00';
    cards[2].deleted_at = '2026-12-20T10:00:00+00:00';
    cards[3].slug = '../admin';
    cards[4].slug = cards[5].slug;
    // 20:30 UTC is already the next day in Tbilisi.
    cards[4].created_at = '2026-12-27T20:30:00.000+00:00';
    cards[6].created_at = 'yesterday';
  });
  const links = bemor.listLinks(html);
  assert.equal(links.length, 3);
  assert.equal(links[0].externalId, 'zooinc-qa');
  assert.equal(links[0].hints?.datePosted, '2026-12-28');
  // The card without a readable instant comes last and carries no posting day.
  assert.equal(links[2].hints?.datePosted, undefined);
  assert.equal(links.filter((link) => !link.hints?.datePosted).length, 1);
  assert.deepEqual(bemor.listLinks('<html><body>Loading</body></html>'), []);
  assert.deepEqual(
    bemor.listLinks(
      '<script>self.__next_f.push([1,"19:{\\"initialJobs\\":[{\\"slug\\""])</script>',
    ),
    [],
  );
});

void test('a vacancy page gives title, employer, city, dates, mode and description', () => {
  const url = bemor.publicUrl(consultant);
  const job = bemor.parseDetail(fixture('detail-1.html'), url);
  assert.equal(job.title, 'გაყიდვების კონსულტანტი');
  assert.equal(job.company, 'PODSY');
  assert.equal(job.city, 'თბილისი');
  assert.equal(job.datePosted, '2026-12-11');
  assert.equal(job.deadline, '2027-01-10');
  assert.equal(job.mode, 'ადგილზე');
  assert.equal(job.employmentType, 'სრული განაკვეთი');
  assert.equal(job.salary, '');
  assert.equal(job.salaryMin, null);
  assert.equal(job.currency, '');
  assert.equal(job.salaryPeriod, '');
  assert.equal(job.url, url);
  assert.equal(job.source, 'bemor.io');
  assert.deepEqual(job.applicationLinks, []);
  assert.match(
    job.description,
    /PODSY აცხადებს ვაკანსიას გაყიდვების კონსულტანტის პოზიციაზე/,
  );
  assert.match(job.description, /• I ცვლა — 09:00–17:30/);
  assert.match(job.description, /სალაროს მართვა და კონტროლი/);
  // Neither the neighbouring cards nor the page chrome leak into the text.
  assert.ok(!job.description.includes('Similar Opportunities'));
  assert.ok(!job.description.includes('Apply Now'));
});

void test('a lari figure is taken from the page badge, not from the record that calls it USD per year', () => {
  const html = fixture('detail-2.html');
  assert.match(html, /"currency":"USD"/);
  const job = bemor.parseDetail(html, bemor.publicUrl(manager));
  assert.equal(job.title, 'კატეგორიის მენეჯერი');
  assert.equal(job.salary, '1800 ₾');
  assert.equal(job.salaryMin, 1800);
  assert.equal(job.currency, 'GEL');
  assert.equal(job.salaryPeriod, '');
  assert.equal(job.datePosted, '2026-11-27');
  // The source states no deadline for this vacancy; none is invented.
  assert.equal(job.deadline, '');
  assert.match(job.description, /ანაზღაურება: 1800 net/);
});

void test('pay text that is not a plain lari figure fills no amount', () => {
  const html = fixture('detail-2.html');
  const badge = '<span data-slot="badge">₾<!-- --> <!-- -->1800</span>';
  assert.ok(html.includes(badge));
  const withPay = (sign: string, value: string) =>
    bemor.parseDetail(
      html.replace(
        badge,
        `<span data-slot="badge">${sign}<!-- --> <!-- -->${value}</span>`,
      ),
      bemor.publicUrl(manager),
    );
  const range = withPay('₾', '1200–1400');
  assert.equal(range.salary, '1200–1400 ₾');
  assert.equal(range.salaryMin, 1200);
  const extra = withPay('₾', '1000-1500 + ჩაი');
  assert.equal(extra.salary, '1000-1500 + ჩაი ₾');
  assert.equal(extra.salaryMin, 1000);
  for (const job of [
    withPay('₾', '0'),
    withPay('₾', 'შეთანხმებით'),
    withPay('₾', '1400-1200'),
    withPay('$$', '$$90,000-$120,000'),
  ]) {
    assert.equal(job.salary, '');
    assert.equal(job.salaryMin, null);
    assert.equal(job.currency, '');
  }
});

void test('a page for another vacancy, or without its record, cannot import', () => {
  assert.throws(
    () => bemor.parseDetail(fixture('detail-1.html'), bemor.publicUrl(manager)),
    /identity/,
  );
  const foreign = fixture('detail-1.html').replaceAll(
    'https://bemor.io/jobs/',
    'https://hrthoth.com/jobs/',
  );
  assert.throws(
    () => bemor.parseDetail(foreign, bemor.publicUrl(consultant)),
    /identity/,
  );
  assert.throws(
    () =>
      bemor.parseDetail(
        '<html><title>BEMOR</title></html>',
        bemor.publicUrl(consultant),
      ),
    /data missing/,
  );
});

void test('the "Job Not Found" page the site serves with status 200 is an unavailable vacancy', () => {
  assert.throws(
    () =>
      bemor.parseDetail(
        fixture('missing.html'),
        bemor.publicUrl('podsy-არარსებული-ვაკანსია-99'),
      ),
    UnavailableVacancy,
  );
});

void test('dates are the source instants on the Tbilisi calendar, never a guess', () => {
  const html = fixture('detail-1.html');
  const url = bemor.publicUrl(consultant);
  const late = bemor.parseDetail(
    html.replace(
      '"datePosted":"2026-12-11T11:17:05.513+00:00"',
      '"datePosted":"2026-12-11T21:17:05.513+00:00"',
    ),
    url,
  );
  assert.equal(late.datePosted, '2026-12-12');
  const undated = bemor.parseDetail(
    html
      .replace(
        '"datePosted":"2026-12-11T11:17:05.513+00:00"',
        '"datePosted":"Dec 11, 2026"',
      )
      .replace('"validThrough":"2027-01-10"', '"validThrough":"soon"'),
    url,
  );
  assert.equal(undated.datePosted, '');
  assert.equal(undated.deadline, '');
});
