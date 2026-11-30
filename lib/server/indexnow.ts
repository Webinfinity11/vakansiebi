import type { Pool, PoolClient } from 'pg';
import { db } from './db';

/* IndexNow tells Bing (and through it ChatGPT search, Yandex, Seznam, Naver)
   which vacancy pages changed, minutes after it happens. The key is public by
   design: it is served at /{key}.txt so the engines can check we own the host. */
export const indexNowKey = 'b9e7225900753f5f17c8df05c4b2c6d2';
export const indexNowHost = 'jobx.ge';
const endpoint = 'https://api.indexnow.org/indexnow';
const stateKey = 'indexnow';
// The protocol accepts up to 10,000 URLs in one request.
const batchLimit = 10000;

type Connection = Pick<Pool | PoolClient, 'query'>;

/** Vacancy URLs queued for Google since `since` that IndexNow has not seen:
 *  new rows, and rows whose content changed (the upsert resets attempts and
 *  last_error). A Google budget deferral also touches updated_at but leaves
 *  last_error set, so the daily backlog is not resent. */
export async function indexNowCandidates(
  since: Date,
  connection: Connection = db(),
) {
  const rows = (
    await connection.query<{ url: string }>(
      `SELECT url FROM google_indexing_queue
       WHERE status<>'cancelled'
         AND (created_at>$1 OR (updated_at>$1 AND attempts=0 AND last_error IS NULL))
       ORDER BY updated_at DESC LIMIT $2`,
      [since, batchLimit],
    )
  ).rows;
  return rows
    .map((row) => row.url)
    .filter((url) => new URL(url).hostname === indexNowHost);
}

export async function submitIndexNow({
  connection = db(),
  send = fetch,
}: {
  connection?: Connection;
  send?: typeof fetch;
} = {}) {
  if (process.env.INDEXNOW_ENABLED === 'false')
    return { submitted: 0, disabled: true };
  // The database clock, the same one that stamps the queue rows.
  const startedAt = (
    await connection.query<{ now: Date }>('SELECT now() AS now')
  ).rows[0].now;
  const state = (
    await connection.query<{ value: { since?: string } }>(
      'SELECT value FROM notification_state WHERE key=$1',
      [stateKey],
    )
  ).rows[0]?.value;
  // First run: one day back, so the launch announces today's vacancies only.
  const since = state?.since
    ? new Date(state.since)
    : new Date(startedAt.getTime() - 86400000);
  const urls = await indexNowCandidates(since, connection);
  if (urls.length) {
    const response = await send(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        host: indexNowHost,
        key: indexNowKey,
        keyLocation: `https://${indexNowHost}/${indexNowKey}.txt`,
        urlList: urls,
      }),
      signal: AbortSignal.timeout(15000),
    });
    // 200 and 202 both mean accepted; anything else is retried next run
    // because the cursor stays where it was.
    if (response.status !== 200 && response.status !== 202)
      return { submitted: 0, status: response.status };
  }
  await connection.query(
    `INSERT INTO notification_state(key,value) VALUES($1,$2)
     ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=now()`,
    [stateKey, { since: startedAt.toISOString() }],
  );
  return { submitted: urls.length, status: urls.length ? 'accepted' : 'idle' };
}
