import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bucketLabel,
  ceiling,
  changeOf,
  mergeSeries,
  rangeLabel,
} from '../lib/admin-home';

void test('the two reports meet by bucket; a bucket one lacks is zero, not a shift', () => {
  const own = [
    { bucket: '2026-12-25T00:00', imported: 3, submissions: 0, revenue: 0 },
    { bucket: '2026-12-25T01:00', imported: 0, submissions: 1, revenue: 50 },
  ];
  const merged = mergeSeries(own, [
    { bucket: '2026-12-25T01:00', view: 9, call: 1, mail: 2, apply: 3 },
    { bucket: '2026-12-24T23:00', view: 99, call: 9, mail: 9, apply: 9 },
  ]);
  assert.deepEqual(merged, [
    { ...own[0], view: 0, contact: 0 },
    { ...own[1], view: 9, contact: 6 },
  ]);
  assert.deepEqual(mergeSeries(own)[1], { ...own[1], view: 0, contact: 0 });
});

void test('a change is a percentage, or the difference when there was nothing before', () => {
  assert.deepEqual(changeOf(5, 5), { text: 'უცვლელია', direction: 'same' });
  assert.deepEqual(changeOf(150, 100), { text: '50%', direction: 'up' });
  assert.deepEqual(changeOf(50, 200), { text: '75%', direction: 'down' });
  assert.deepEqual(changeOf(4, 0), { text: '4', direction: 'up' });
  assert.deepEqual(changeOf(50, 0, '₾'), { text: '50 ₾', direction: 'up' });
  assert.equal(changeOf(1001, 1000).text, '<1%');
});

void test('the chart top and its labels read as round figures and plain dates', () => {
  assert.equal(ceiling(0), 4);
  assert.equal(ceiling(57), 60);
  assert.equal(ceiling(391), 400);
  assert.equal(bucketLabel('2026-12-25T14:00', 'hour'), '14:00');
  assert.equal(bucketLabel('2026-12-05T00:00', 'day'), '5 დეკ');
  assert.equal(
    rangeLabel('2026-12-25T00:00', '2026-12-25T14:05', 'hour'),
    '25 დეკ, 00:00 — 14:05',
  );
  assert.equal(
    rangeLabel('2026-12-19T00:00', '2026-12-25T14:05', 'day'),
    '19 დეკ — 25 დეკ, 14:05-მდე',
  );
});
