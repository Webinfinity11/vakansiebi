import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fixture,
  startWork,
  saveWork,
  simulateRefresh,
  pending,
  dueToday,
} from '../app/local-call-queue/model';
const now = new Date('2026-12-08T12:00:00');
void test('source refresh preserves work after every vacancy closes and adds one company only', () => {
  let s = startWork(fixture(now), 'demo-0', now);
  s = saveWork(
    s,
    'demo-0',
    {
      outcome: 'გადასარეკია',
      followup: '2026-12-08T18:00',
      note: 'დაუკავშირდით საღამოს',
    },
    now,
  );
  const refreshed = simulateRefresh(s, now);
  assert.deepEqual(refreshed.work, s.work);
  assert.equal(
    refreshed.leads[0].jobs.some((j) => j.active),
    false,
  );
  assert.equal(pending(refreshed.work['demo-0']), true);
  assert.equal(dueToday(refreshed.work['demo-0'], now), true);
  assert.equal(simulateRefresh(refreshed, now).leads.length, 6);
  assert.deepEqual(JSON.parse(JSON.stringify(refreshed)), refreshed);
});
void test('do not contact removes pending followup without losing history', () => {
  const s = saveWork(
    fixture(now),
    'demo-0',
    {
      outcome: 'აღარ დავუკავშირდეთ',
      followup: '2026-12-08T18:00',
      note: 'უარი',
    },
    now,
  );
  assert.equal(s.work['demo-0'].followup, '');
  assert.equal(pending(s.work['demo-0']), false);
  assert.equal(dueToday(s.work['demo-0'], now), false);
  assert.equal(s.work['demo-0'].history.length, 2);
});
