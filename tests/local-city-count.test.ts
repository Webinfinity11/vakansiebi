import test from 'node:test';
import assert from 'node:assert/strict';
import { searchPlan } from '../lib/server/search-plan';

void test('a town census can leave out postings open in every city', () => {
  const params = new URLSearchParams({ city: 'საჩხერე' });
  const shown = searchPlan(params);
  const own = searchPlan(params, false, { localCity: true });
  const nationwide = (args: unknown[]) =>
    args.some(
      (value) => typeof value === 'string' && value.includes('მასშტაბ'),
    );
  // The page still lists nationwide postings; the census counts the town's own.
  assert.ok(nationwide(shown.args));
  assert.ok(!nationwide(own.args));
  assert.notEqual(shown.where, own.where);
});

void test('the whole board is unaffected by the town census option', () => {
  const params = new URLSearchParams();
  assert.equal(
    searchPlan(params, false, { localCity: true }).where,
    searchPlan(params).where,
  );
});
