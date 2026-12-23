import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceCheck } from '../lib/source-checks';

const now = Date.parse('2026-12-23T08:00:00Z');
const board = { enabled: true, auto_enabled: true, interval_minutes: 1440 };
const run = (status: string, hoursAgo: number, error: string | null = null) => ({
  status,
  error,
  started_at: new Date(now - hoursAgo * 3600_000).toISOString(),
});

void test('a skipped vacancy or an unfinished removal check is not a broken board', () => {
  const skipped = sourceCheck(board, [run('partial', 9, '19 invalid new snapshots skipped')], now);
  assert.equal(skipped.state, 'ok');
  assert.match(skipped.note, /19/);
  const removals = sourceCheck(board, [run('partial', 9, 'Removal check incomplete (3967 listed)')], now);
  assert.equal(removals.state, 'ok');
  assert.doesNotMatch(removals.note, /[a-z]{3}/i);
});
void test('a failed last check is a problem and repeated failures are counted', () => {
  assert.equal(sourceCheck(board, [run('failed', 1), run('success', 25)], now).label, 'ბოლო შემოწმება ვერ შედგა');
  const twice = sourceCheck(board, [run('failed', 1), run('interrupted', 25), run('success', 49), run('failed', 73)], now);
  assert.equal(twice.state, 'problem');
  assert.match(twice.label, /ბოლო 2 შემოწმება/);
  assert.equal(sourceCheck(board, [run('success', 1), run('failed', 25)], now).state, 'ok');
});
void test('a late check is normal, two missed turns are not; a switched off board is only off', () => {
  assert.equal(sourceCheck(board, [run('success', 40)], now).state, 'ok');
  assert.equal(sourceCheck(board, [run('success', 60)], now).state, 'problem');
  assert.equal(sourceCheck({ ...board, enabled: false }, [run('failed', 60)], now).state, 'off');
  assert.equal(sourceCheck(board, [run('running', 0.1)], now).state, 'running');
  assert.equal(sourceCheck(board, [run('running', 2)], now).state, 'problem');
});
