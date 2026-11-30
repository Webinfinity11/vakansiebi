import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// Load the adapter registry first: psp.ts imports helpers from it.
import { listLinks, parseDetail, externalId } from '../worker/adapters';
import { psp } from '../worker/adapters/psp';

const listing = readFileSync('tests/fixtures/psp-list.html', 'utf8');
const detail = readFileSync('tests/fixtures/psp-gudauri.html', 'utf8');
const url = 'https://vacancy.psp.ge/clientside/application/f1c3e32ad842ddf7';

test('PSP complete listing excludes the permanent talent pool', () => {
  const links = listLinks('psp', listing);
  assert.equal(links.length, 22);
  assert.equal(psp.listingInfo(listing).totalPages, 1);
  assert.ok(!links.some((l) => l.externalId === '31433a7c46292bb4'));
  assert.equal(links.find((l) => l.url === url)?.hints?.city, 'გუდაური');
  assert.throws(() => psp.listLinks('<html>maintenance</html>'));
  assert.throws(() => psp.listLinks(listing.replace('df7a8ac6fc13cafe', 'invalid')));
  assert.throws(() => psp.listLinks(listing + '<a rel="next" href="?page=2">Next</a>'));
});

test('PSP keeps source dates, city, description and application URL', () => {
  const job = parseDetail('psp', detail, url);
  assert.equal(job.title, 'PSP - გუდაური');
  assert.equal(job.company, 'შპს "პსპ ფარმა"');
  assert.equal(job.city, 'გუდაური');
  assert.equal(job.datePosted, '2026-11-18');
  assert.equal(job.deadline, '2026-12-31');
  assert.equal(job.salaryMin, null);
  assert.match(job.description, /5 დღიან სამუშაო გრაფიკს/);
  assert.ok(!job.description.includes('პირადი ინფორმაციის დაცვა'));
  assert.equal(job.applicationLinks?.[0]?.url, url);
  assert.equal(job.logoUrl, 'https://psp.ge/logo.png');
  assert.throws(() => psp.parseDetail(detail.replace('f1c3e32ad842ddf7', 'df7a8ac6fc13cafe'), url));
  assert.throws(() => psp.parseDetail(detail.replace('18 ნოემბერი 2026', ''), url));
});

test('PSP rejects unrelated, credentialed and parameterized URLs', () => {
  assert.equal(externalId('psp', url), 'f1c3e32ad842ddf7');
  for (const bad of [url + '?private=1', url + '#form', url.replace('https://', 'https://user@'), url.replace('vacancy.psp.ge', 'example.com')])
    assert.equal(psp.externalId(new URL(bad)), null);
});

test('PSP preserves vacancy contacts and explicitly printed salary through shared normalization', () => {
  const withContact = detail.replace('5 დღიან სამუშაო გრაფიკს', 'ანაზღაურება: 1500 ლარი თვეში; hr@example.com; 599 123 456. 5 დღიან სამუშაო გრაფიკს');
  const job = parseDetail('psp', withContact, url);
  assert.match(job.description, /hr@example.com/);
  assert.match(job.description, /599 123 456/);
  assert.equal(job.salaryMin, 1500);
});
