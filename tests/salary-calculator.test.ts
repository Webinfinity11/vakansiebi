import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatLari,
  fromGross,
  fromNet,
  readLari,
} from '../lib/salary-calculator';

void test('the pension comes off before the 20% income tax', () => {
  assert.deepEqual(fromGross(1000), {
    gross: 1000,
    pension: 20,
    incomeTax: 196,
    net: 784,
    employerPension: 20,
  });
  // The published worked example: 3,000 → 60 pension, 588 tax, 2,352 in hand.
  assert.equal(fromGross(3000).net, 2352);
  assert.equal(fromGross(1000, false).net, 800);
  assert.equal(fromGross(1000, false).employerPension, 0);
});

void test('take-home pay finds the gross that leaves it, to the tetri', () => {
  for (const net of [784, 1000, 1176, 999.99, 2352, 0.01])
    for (const pension of [true, false])
      assert.equal(fromNet(net, pension).net, net, `${net} ${pension}`);
  assert.equal(fromNet(784).gross, 1000);
  assert.equal(fromNet(800, false).gross, 1000);
});

void test('amounts read and print the way people write them', () => {
  assert.equal(readLari('1 500'), 1500);
  assert.equal(readLari('1500,5'), 1500.5);
  assert.equal(readLari('1500.50 ₾'), 1500.5);
  for (const bad of ['', 'abc', '-5', '1.234.5', '12345678'])
    assert.equal(readLari(bad), null, bad);
  assert.equal(formatLari(1176), '1 176 ₾');
  assert.equal(formatLari(1234.5), '1 234,50 ₾');
});
