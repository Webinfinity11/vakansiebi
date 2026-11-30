import test from 'node:test';
import assert from 'node:assert/strict';
import { georgianDate } from '../app/local-text';

/* The browser must print exactly what the server printed, or hydration fails. */
void test('Georgian dates are spelled out the same way everywhere, in Tbilisi time', () => {
  assert.equal(georgianDate('2026-11-30'), '30 ნოემბერი, 2026');
  assert.equal(georgianDate('2026-01-05T22:30:00Z'), '6 იანვარი, 2026');
  assert.equal(georgianDate('2026-12-31T21:00:00Z'), '1 იანვარი, 2027');
});
