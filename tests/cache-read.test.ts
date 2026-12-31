import assert from 'node:assert/strict';
import test from 'node:test';
import { keepCacheReadAlive } from '../lib/server/cache-read';

void test('a stale response can finish before the tracked transaction releases its client', async () => {
  let finish!: () => void;
  const query = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let released = false;
  const read = query
    .then(() => 'fresh')
    .finally(() => {
      released = true;
    });
  const completions: Promise<void>[] = [];
  const result = keepCacheReadAlive(read, (task) => completions.push(task));
  assert.equal(result, read);
  assert.equal(completions.length, 1);
  assert.equal(await Promise.race([result, Promise.resolve('stale')]), 'stale');
  assert.equal(released, false);
  assert.equal(
    await Promise.race([completions[0], Promise.resolve('pending')]),
    'pending',
  );
  finish();
  await completions[0];
  assert.equal(released, true);
  assert.equal(await result, 'fresh');
});

void test('rollback completes without converting a cache refresh failure into data', async () => {
  const tasks: Promise<void>[] = [];
  let rolledBack = false;
  const failure = new Error('read failed');
  const read = Promise.reject(failure).finally(() => {
    rolledBack = true;
  });
  const result = keepCacheReadAlive(read, (task) => tasks.push(task));
  await assert.rejects(result, failure);
  await Promise.all(tasks);
  assert.equal(rolledBack, true);
});

void test('outside a request the same read is returned without another query', async () => {
  const original = Promise.resolve(42);
  assert.equal(keepCacheReadAlive(original), original);
  assert.equal(await original, 42);
});
