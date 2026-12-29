// The registry first: a module imported on its own would start the import cycle half-way.
import '../worker/adapters';
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { UnavailableVacancy } from '../worker/adapters/module';
import {
  selfrecruit,
  selfrecruitEmployers,
} from '../worker/adapters/selfrecruit';

// Captured 2026-12-28 and trimmed: scripts, styles, the footer, the application form's fields
// and the cards' description previews are gone; everything the parser reads is as served.
const fixture = (name: string) =>
  readFileSync(
    new URL(`./fixtures/selfrecruit-${name}.html`, import.meta.url),
    'utf8',
  );
const nurse = 'fe33ed7d-5f4b-4a5d-9a42-b4d561f405c5';
const nurseUrl = `https://aversiclinic.selfrecruit.ge/${nurse}`;
const underwriter =
  'https://alpha.selfrecruit.ge/9751e331-6465-4e5c-9683-66a52776a1cc';
const consultant =
  'https://asbc.selfrecruit.ge/eb576d25-bf48-406a-8855-c0b5bf2a4116';

/** Listings are compared with the Tbilisi day; the captures are from 2026-12-28. */
function on(day: string, run: () => void) {
  mock.timers.enable({ apis: ['Date'], now: new Date(`${day}T08:00:00Z`) });
  try {
    run();
  } finally {
    mock.timers.reset();
  }
}
const short = (id: string) => id.split('/')[1].slice(0, 8);

void test('a vacancy is an employer board plus a UUID, whatever the share link adds', () => {
  for (const address of [
    nurseUrl,
    `${nurseUrl}/`,
    `${nurseUrl}?share_channel=facebook&sig=abc123`,
    `https://aversiclinic.selfrecruit.ge/${nurse.toUpperCase()}`,
  ])
    assert.equal(
      selfrecruit.externalId(new URL(address)),
      `aversiclinic/${nurse}`,
      address,
    );
  assert.equal(selfrecruit.publicUrl(`aversiclinic/${nurse}`), nurseUrl);
  assert.equal(
    selfrecruit.detailRequestUrl(`${nurseUrl}?share_channel=facebook&sig=x`),
    nurseUrl,
  );
});

void test('other hosts, other pages and malformed addresses are not vacancies', () => {
  for (const address of [
    `http://aversiclinic.selfrecruit.ge/${nurse}`,
    `https://www.selfrecruit.ge/${nurse}`,
    `https://selfrecruit.ge/${nurse}`,
    `https://not-a-listed-employer.selfrecruit.ge/${nurse}`,
    `https://aversiclinic.selfrecruit.ge.example.com/${nurse}`,
    `https://aversiclinic.selfrecruit.ge:8443/${nurse}`,
    'https://aversiclinic.selfrecruit.ge/',
    'https://aversiclinic.selfrecruit.ge/vacancies/10',
    'https://aversiclinic.selfrecruit.ge/s/seLm3',
    `https://aversiclinic.selfrecruit.ge/${nurse}/apply`,
    `https://aversiclinic.selfrecruit.ge/ka/${nurse}`,
    `https://aversiclinic.selfrecruit.ge/${nurse.slice(0, -1)}`,
    // Not a version 4 UUID.
    'https://aversiclinic.selfrecruit.ge/fe33ed7d-5f4b-1a5d-9a42-b4d561f405c5',
  ])
    assert.equal(selfrecruit.externalId(new URL(address)), null, address);
  assert.throws(
    () => selfrecruit.detailRequestUrl('https://aversiclinic.selfrecruit.ge/'),
    /Invalid selfrecruit.ge vacancy URL/,
  );
  assert.throws(
    () => selfrecruit.publicUrl(`unknown/${nurse}`),
    /Invalid selfrecruit.ge id/,
  );
});

void test('the listing is one page per known employer board', () => {
  const count = selfrecruitEmployers.length;
  assert.ok(count > 100);
  assert.equal(
    (selfrecruit as { employerBoards?: boolean }).employerBoards,
    true,
  );
  assert.equal(selfrecruit.config.origin, 'https://www.selfrecruit.ge');
  assert.equal(selfrecruit.config.sitemap, null);
  assert.deepEqual(
    selfrecruit.config.hosts,
    selfrecruitEmployers.map((e) => `${e.sub}.selfrecruit.ge`),
  );
  assert.ok(selfrecruit.config.hosts.includes('aversiclinic.selfrecruit.ge'));
  assert.equal(new Set(selfrecruit.config.hosts).size, count);
  for (const employer of selfrecruitEmployers) {
    assert.match(employer.sub, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(employer.name.trim());
  }
  assert.equal(selfrecruit.listingUrl(1), selfrecruit.config.list);
  assert.equal(
    selfrecruit.listingUrl(1),
    `https://${selfrecruitEmployers[0].sub}.selfrecruit.ge/`,
  );
  assert.equal(
    selfrecruit.listingUrl(count),
    `https://${selfrecruitEmployers[count - 1].sub}.selfrecruit.ge/`,
  );
  for (const page of [0, count + 1, 1.5, -1])
    assert.throws(() => selfrecruit.listingUrl(page), /no such employer board/);
  // A board's own "13 records, 2 pages" is not the listing's size.
  for (const text of ['', fixture('board-aversiclinic')])
    assert.deepEqual(selfrecruit.listingInfo(text), {
      reportedTotal: null,
      pageSize: null,
      totalPages: count,
    });
});

void test('a board lists its cards with posting day and, when the location names one, the town', () => {
  on('2026-12-28', () => {
    const links = selfrecruit.listLinks(fixture('board-aversiclinic'));
    assert.equal(links.length, 10);
    assert.deepEqual(links[0], {
      externalId: `aversiclinic/${nurse}`,
      url: nurseUrl,
      // "ცენტრალური ფილიალი" is a branch, not a town.
      hints: { datePosted: '2026-12-28' },
    });
    // "თელავის ფილიალი".
    assert.deepEqual(links[1].hints, {
      datePosted: '2026-12-22',
      city: 'თელავი',
    });
    const days = links.map((link) => link.hints?.datePosted || '');
    assert.deepEqual(
      days,
      [...days].sort((a, b) => b.localeCompare(a)),
    );
    for (const link of links)
      assert.equal(selfrecruit.externalId(new URL(link.url)), link.externalId);
  });
});

void test('a board that is not in posting order is listed newest first', () => {
  on('2026-12-28', () => {
    assert.deepEqual(
      selfrecruit
        .listLinks(fixture('board-vacancy'))
        .map((link) => [
          short(link.externalId),
          link.hints?.datePosted,
          link.hints?.city,
        ]),
      [
        ['f4b4c3b4', '2026-12-07', undefined],
        ['ba91327f', '2026-12-07', 'თბილისი'],
        ['39db290b', '2026-10-12', 'თბილისი'],
        ['cb9fc3ce', '2026-09-16', 'თბილისი'],
        ['1e1bb7e5', '2026-05-20', undefined],
        ['f1fb2af8', '2026-05-20', undefined],
      ],
    );
  });
});

void test('cards whose last day has passed are skipped', () => {
  // Two cards end on 2026-12-31: still listed that day, not the next.
  on('2026-12-31', () =>
    assert.equal(selfrecruit.listLinks(fixture('board-vacancy')).length, 6),
  );
  on('2027-01-01', () =>
    assert.deepEqual(
      selfrecruit
        .listLinks(fixture('board-vacancy'))
        .map((link) => short(link.externalId)),
      ['f4b4c3b4', 'cb9fc3ce', '1e1bb7e5', 'f1fb2af8'],
    ),
  );
});

void test('an employer that publishes no dates is listed in board order without them', () => {
  on('2026-12-28', () => {
    const links = selfrecruit.listLinks(fixture('board-asbc'));
    assert.deepEqual(
      links.map((link) => [short(link.externalId), link.hints]),
      [
        ['f439f00f', undefined],
        ['ce9a35bd', undefined],
        ['8f782cf5', undefined],
        ['c802ed94', undefined],
        ['eb576d25', { city: 'ბათუმი' }],
        ['d732f11e', undefined],
      ],
    );
  });
});

void test('an empty board, an unrelated page and foreign cards list nothing', () => {
  assert.deepEqual(selfrecruit.listLinks(fixture('board-empty')), []);
  assert.deepEqual(selfrecruit.listLinks(''), []);
  assert.deepEqual(selfrecruit.listLinks('<html><body>503</body></html>'), []);
  on('2026-12-28', () => {
    const board = fixture('board-asbc');
    assert.deepEqual(
      selfrecruit.listLinks(
        board.replaceAll('asbc.selfrecruit.ge', 'unlisted.selfrecruit.ge'),
      ),
      [],
    );
    assert.deepEqual(
      selfrecruit.listLinks(
        board.replaceAll('https://asbc.selfrecruit.ge', 'https://example.com'),
      ),
      [],
    );
    assert.deepEqual(
      selfrecruit.listLinks(board.replaceAll('https://asbc.', 'http://asbc.')),
      [],
    );
    // The same card twice is one vacancy.
    assert.equal(selfrecruit.listLinks(board + board).length, 6);
  });
});

void test('a vacancy page gives the title, dates, address, hours and text; the name comes from the list', () => {
  const job = selfrecruit.parseDetail(fixture('detail-aversiclinic'), nurseUrl);
  assert.equal(job.title, 'საოპერაციოს ექთანი ზოგად ქირურგიაში');
  assert.equal(job.company, 'ავერსის კლინიკა');
  assert.equal(job.datePosted, '2026-12-28');
  assert.equal(job.deadline, '2027-01-10');
  // A street address names no town; it is kept as written.
  assert.equal(job.city, '');
  assert.deepEqual(job.facts, [
    { label: 'ლოკაცია', value: 'ვაჟა-ფშაველას 27 ბ' },
  ]);
  assert.equal(job.employmentType, 'სრული განაკვეთი');
  assert.equal(
    job.logoUrl,
    'https://aversiclinic.selfrecruit.ge/buffer/tmp/aversiclinic/PublicPhoto/25062-brands_logo_1753879333.png',
  );
  assert.match(job.description, /^დასახელება: საოპერაციოს ექთანი/);
  assert.match(job.description, /\n• საოპერაციოს, ქირურგიული ინსტუმენტების/);
  assert.ok(job.description.length > 1500);
  assert.doesNotMatch(job.description, /ბმულის კოპირება|<\w/);
  assert.equal(job.salary, '');
  assert.equal(job.salaryMin, null);
  assert.equal(job.currency, '');
  assert.equal(job.salaryPeriod, '');
  assert.equal(job.mode, '');
  assert.equal(job.category, '');
  assert.deepEqual(job.applicationLinks, [
    { label: 'განაცხადის გაგზავნა', url: nurseUrl },
  ]);
  assert.equal(job.source, 'selfrecruit.ge');
  assert.equal(job.url, nurseUrl);
});

void test('a share link reads the same vacancy', () => {
  const job = selfrecruit.parseDetail(
    fixture('detail-aversiclinic'),
    `${nurseUrl}?share_channel=facebook&sig=abc`,
  );
  assert.equal(job.title, 'საოპერაციოს ექთანი ზოგად ქირურგიაში');
  assert.ok(job.logoUrl?.startsWith('https://aversiclinic.'));
});

void test('a page without a location line has no city and no location fact', () => {
  const job = selfrecruit.parseDetail(fixture('detail-alpha'), underwriter);
  assert.equal(job.title, 'არასამედიცინო დაზღვევის უფროსი ანდერაიტერი');
  assert.equal(job.company, 'ალფა დაზღვევა');
  assert.equal(job.datePosted, '2026-12-17');
  assert.equal(job.deadline, '2027-01-18');
  // The town is only on the board's card; the workplace line inside the text is not read here.
  assert.equal(job.city, '');
  assert.deepEqual(job.facts, []);
  assert.match(job.description, /სამუშაო ადგილი: ქ\. თბილისი/);
});

void test('a page without dates gets none', () => {
  const job = selfrecruit.parseDetail(fixture('detail-asbc'), consultant);
  assert.equal(job.title, 'iSpace - საცალო გაყიდვების კონსულტანტი ბათუმი');
  assert.equal(job.company, 'iSpace');
  assert.equal(job.datePosted, '');
  assert.equal(job.deadline, '');
  assert.equal(job.employmentType, 'სრული განაკვეთი');
  assert.ok(job.description.length > 1000);
});

void test('an impossible date is not a date', () => {
  const job = selfrecruit.parseDetail(
    fixture('detail-alpha').replace(
      '17-12-2026 - 18-01-2027',
      '31-02-2026 - 18-13-2027',
    ),
    underwriter,
  );
  assert.equal(job.datePosted, '');
  assert.equal(job.deadline, '');
});

void test('a closed or unknown vacancy, which answers with the board, is unavailable', () => {
  // `/<uuid>` answered 302 to `/?ref=NOVACANCY`; this is that page.
  for (const uuid of [nurse, '00000000-0000-4000-8000-000000000000'])
    assert.throws(
      () =>
        selfrecruit.parseDetail(
          fixture('gone'),
          `https://aversiclinic.selfrecruit.ge/${uuid}`,
        ),
      UnavailableVacancy,
    );
  assert.throws(
    () =>
      selfrecruit.parseDetail(
        fixture('board-empty'),
        `https://4hospitals.selfrecruit.ge/${nurse}`,
      ),
    UnavailableVacancy,
  );
});

void test('another vacancy, another board or an unrelated page is an error, not a closure', () => {
  const page = fixture('detail-aversiclinic');
  const other =
    'https://aversiclinic.selfrecruit.ge/f12747eb-0c76-4171-84b9-c2bb77be5e0f';
  const mismatch = /identity missing or mismatched/;
  const not = (error: unknown) => !(error instanceof UnavailableVacancy);
  for (const run of [
    // The page of one vacancy served for another address.
    () => selfrecruit.parseDetail(page, other),
    () =>
      selfrecruit.parseDetail(page, `https://alpha.selfrecruit.ge/${nurse}`),
    // Only one of the two marks names the vacancy.
    () =>
      selfrecruit.parseDetail(
        page.replace(
          `action="/${nurse}"`,
          'action="/f12747eb-0c76-4171-84b9-c2bb77be5e0f"',
        ),
        nurseUrl,
      ),
    // A board of another employer is not this vacancy's closure.
    () => selfrecruit.parseDetail(fixture('board-empty'), nurseUrl),
    () => selfrecruit.parseDetail('<html><body>503</body></html>', nurseUrl),
    () => selfrecruit.parseDetail('', nurseUrl),
  ]) {
    assert.throws(run, mismatch);
    assert.throws(run, not);
  }
  assert.throws(
    () => selfrecruit.parseDetail(page, 'https://aversiclinic.selfrecruit.ge/'),
    /Invalid selfrecruit.ge vacancy URL/,
  );
  // One mark is enough when the other is absent.
  assert.equal(
    selfrecruit.parseDetail(
      page.replace(/<meta property="og:url"[^>]*>/, ''),
      nurseUrl,
    ).deadline,
    '2027-01-10',
  );
});
