import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  indexNowHost,
  indexNowKey,
  submitIndexNow,
} from '../lib/server/indexnow';

// A stand-in for the database: answers the four statements submitIndexNow sends.
function fakeDb(urls: string[], since?: string) {
  const calls: { sql: string; args?: unknown[] }[] = [];
  let saved: unknown = since ? { since } : undefined;
  const connection = {
    async query(sql: string, args?: unknown[]) {
      calls.push({ sql, args });
      if (sql.startsWith('SELECT now()'))
        return { rows: [{ now: new Date('2026-11-30T10:00:00Z') }] };
      if (sql.includes('FROM notification_state'))
        return { rows: saved ? [{ value: saved }] : [] };
      if (sql.includes('FROM google_indexing_queue'))
        return { rows: urls.map((url) => ({ url })) };
      if (sql.startsWith('INSERT INTO notification_state')) {
        saved = args?.[1];
        return { rows: [] };
      }
      throw new Error(`unexpected query: ${sql}`);
    },
  };
  return { connection, calls, saved: () => saved };
}

void test('the key file is served from public/ with exactly the key', () => {
  assert.equal(
    readFileSync(`public/${indexNowKey}.txt`, 'utf8'),
    indexNowKey,
  );
});

void test('changed vacancies go to IndexNow in one request and move the cursor', async () => {
  const db = fakeDb(
    [
      'https://jobx.ge/vacancies/kurieri-1',
      'https://jobx.ge/vacancies/molare-2',
      'https://example.com/not-ours',
    ],
    '2026-11-30T09:30:00Z',
  );
  const requests: { url: string; body: Record<string, unknown> }[] = [];
  const result = await submitIndexNow({
    connection: db.connection as never,
    send: (async (url: string, init: RequestInit) => {
      requests.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(null, { status: 202 });
    }) as typeof fetch,
  });
  assert.equal(result.submitted, 2);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.indexnow.org/indexnow');
  assert.deepEqual(requests[0].body, {
    host: indexNowHost,
    key: indexNowKey,
    keyLocation: `https://jobx.ge/${indexNowKey}.txt`,
    urlList: [
      'https://jobx.ge/vacancies/kurieri-1',
      'https://jobx.ge/vacancies/molare-2',
    ],
  });
  // Candidates are read from the previous cursor, then the cursor moves to the run's start.
  const select = db.calls.find((call) =>
    call.sql.includes('FROM google_indexing_queue'),
  )!;
  assert.deepEqual(select.args?.[0], new Date('2026-11-30T09:30:00Z'));
  assert.deepEqual(db.saved(), { since: '2026-11-30T10:00:00.000Z' });
});

void test('a refused request keeps the cursor so the same vacancies are retried', async () => {
  const db = fakeDb(['https://jobx.ge/vacancies/kurieri-1'], '2026-11-30T09:30:00Z');
  const result = await submitIndexNow({
    connection: db.connection as never,
    send: (async () => new Response(null, { status: 429 })) as typeof fetch,
  });
  assert.equal(result.submitted, 0);
  assert.deepEqual(db.saved(), { since: '2026-11-30T09:30:00Z' });
});

void test('nothing new sends nothing but still records the run; the first run looks back one day', async () => {
  const db = fakeDb([]);
  let sent = 0;
  const result = await submitIndexNow({
    connection: db.connection as never,
    send: (async () => {
      sent++;
      return new Response(null, { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(sent, 0);
  assert.equal(result.status, 'idle');
  const select = db.calls.find((call) =>
    call.sql.includes('FROM google_indexing_queue'),
  )!;
  assert.deepEqual(select.args?.[0], new Date('2026-11-29T10:00:00Z'));
});
