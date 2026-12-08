import test from 'node:test';
import assert from 'node:assert/strict';
import { brokenConnection } from '../lib/server/search-plan';

const failure = (message: string, code?: string) =>
  Object.assign(new Error(message), code ? { code } : {});

void test('connections lost while the function slept are retried', () => {
  for (const error of [
    failure('server conn crashed?', '08P01'),
    failure('terminating connection due to idle-in-transaction timeout', '25P03'),
    failure('timeout exceeded when trying to connect'),
    failure('Connection terminated unexpectedly'),
    failure('terminating connection due to administrator command', '57P01'),
    failure('read ECONNRESET'),
  ])
    assert.equal(brokenConnection(error), true, error.message);
});

void test('a busy database and ordinary query errors are not retried', () => {
  for (const error of [
    failure('canceling statement due to statement timeout', '57014'),
    failure('syntax error at or near "FROM"', '42601'),
    failure('invalid input syntax for type uuid', '22P02'),
    null,
    'text',
  ])
    assert.equal(brokenConnection(error), false, String(error));
});
