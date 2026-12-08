import test from 'node:test';
import assert from 'node:assert/strict';
import { undatedVacancyDays } from '../lib/server/search-plan';
import {
  goneAfterUndatedDays,
  vacancyGone,
  vacancyGoneResponse,
} from '../lib/server/vacancy-gone';

const id = 'a595beec-eba7-46a2-9095-75fe0b260087';
const at = (path: string, init?: RequestInit) =>
  new Request(`https://jobx.ge${path}`, init);
const status = (value: string | null) => async () => value;

void test('a deleted, archived or rejected vacancy is gone', async () => {
  const path = `/vacancies/mikro-sakredito-eksperti-${id}`;
  assert.equal(await vacancyGone(at(path), status(null)), true);
  assert.equal(await vacancyGone(at(path), status('archived')), true);
  assert.equal(await vacancyGone(at(path), status('rejected')), true);
  assert.equal(await vacancyGone(at(path), status('expired')), true);
  assert.equal(
    await vacancyGone(at(path, { method: 'HEAD' }), status(null)),
    true,
  );
});

void test('live, uncertain and unrelated requests reach the page', async () => {
  const path = `/vacancies/${id}`;
  const fresh = 'b595beec-eba7-46a2-9095-75fe0b260087';
  assert.equal(
    await vacancyGone(at(`/vacancies/${fresh}`), status('published')),
    false,
  );
  assert.equal(await vacancyGone(at(path), status('merged')), false);
  assert.equal(await vacancyGone(at(`${path}?preview=1`), status(null)), false);
  assert.equal(
    await vacancyGone(at(path, { headers: { rsc: '1' } }), status(null)),
    false,
  );
  assert.equal(
    await vacancyGone(at(path, { method: 'POST' }), status(null)),
    false,
  );
  assert.equal(
    await vacancyGone(at('/vacancies/no-id-here'), status(null)),
    false,
  );
  assert.equal(
    await vacancyGone(at(`${path}/opengraph-image`), status(null)),
    false,
  );
  assert.equal(await vacancyGone(at(`/companies/${id}`), status(null)), false);
  assert.equal(
    await vacancyGone(at(path), async () => {
      throw new Error('database down');
    }),
    false,
  );
  assert.equal(await vacancyGone(at(path), () => new Promise(() => {})), false);
});

void test('a vacancy seen live is not looked up again for ten minutes', async () => {
  const live = 'c595beec-eba7-46a2-9095-75fe0b260087';
  let calls = 0;
  const lookup = async () => {
    calls++;
    return 'published';
  };
  await vacancyGone(at(`/vacancies/${live}`), lookup, 0);
  await vacancyGone(at(`/vacancies/${live}`), lookup, 9 * 60_000);
  assert.equal(calls, 1);
  await vacancyGone(at(`/vacancies/${live}`), lookup, 11 * 60_000);
  assert.equal(calls, 2);
});

void test('the gone page is a 410 that is not indexed', async () => {
  const response = vacancyGoneResponse('GET');
  assert.equal(response.status, 410);
  assert.equal(response.headers.get('x-robots-tag'), 'noindex');
  assert.match(await response.text(), /ვაკანსია აღარ არის ხელმისაწვდომი/);
  assert.equal(await vacancyGoneResponse('HEAD').text(), '');
});

void test('the undated rule matches the search plan', () => {
  assert.equal(goneAfterUndatedDays, undatedVacancyDays);
});
