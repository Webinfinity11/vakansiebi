import test from 'node:test';
import assert from 'node:assert/strict';
import { removalAllowance, removalObservation, checkRemovals, markRemovalCandidates } from '../worker/removal-check';
import { SourceHttpError } from '../worker/http';
import { UnavailableVacancy, UnpublishableVacancy } from '../worker/adapters';

void test('only explicit vacancy absence is removal evidence', () => {
  for (const status of [404, 410]) {
    assert.equal(removalObservation(new SourceHttpError(status, ' diagnostic')), 'missing');
  }
  assert.equal(removalObservation(new UnavailableVacancy()), 'missing');
  // v.dk.ge answers 401 for a vacancy that is no longer public; elsewhere a 401 says nothing.
  assert.equal(removalObservation(new SourceHttpError(401), 'dk'), 'missing');
  assert.equal(removalObservation(new SourceHttpError(401), 'myjobs'), 'unknown');
  assert.equal(removalObservation(new SourceHttpError(403), 'dk'), 'unknown');
  assert.equal(removalObservation(new UnpublishableVacancy('no description')), 'present');
  for (const status of [401, 403, 429, 500, 502, 503, 504]) {
    assert.equal(removalObservation(new SourceHttpError(status)), 'unknown');
  }
  for (const message of ['Source request failed: TimeoutError', 'robots.txt unavailable (HTTP 404)', 'Vacancy structure changed']) {
    assert.equal(removalObservation(new Error(message)), 'unknown');
  }
});
void test('verification uses a bounded share of the existing batch', () => {
  assert.equal(removalAllowance(0), 0);
  assert.equal(removalAllowance(1), 1);
  assert.equal(removalAllowance(20), 4);
  assert.equal(removalAllowance(200), 10);
  for (let batch = 1; batch <= 200; batch++) assert.ok(removalAllowance(batch) <= batch);
});
void test('expired budget, zero allowance and boards without a trusted snapshot make no calls', async () => {
  for (const [source, limit, deadline] of [
    ['infobatumi', 0, Date.now() + 60000],
    ['infobatumi', 10, Date.now() - 1],
    ['joob', 10, Date.now() + 60000],
    ['awork', 10, Date.now() + 60000],
    ['hr', 10, Date.now() + 60000],
    ['mushebi', 10, Date.now() + 60000],
  ] as const) {
    assert.deepEqual(await checkRemovals(source, limit, deadline), { attempted: 0, missing: 0, removed: 0, unknown: 0 });
  }
  assert.equal(await markRemovalCandidates('awork', ['1']), 0);
  assert.equal(await markRemovalCandidates('liberty', []), 0);
});
