import { db } from './db';

/* How many times each article was read. A read is counted once per visit by the browser and
   never for bots or a signed-in editor (see /api/events). Raw events and the daily rollup are
   read together because the rollup moves rows between them atomically. A failed read only
   hides the numbers: it never breaks the blog. */
export async function blogViewCounts(
  slugs: string[],
): Promise<Record<string, number>> {
  if (!slugs.length) return {};
  try {
    const { rows } = await db().query<{ value: string; n: string }>(
      `SELECT value, sum(n)::bigint AS n FROM (
         SELECT value, count(*) AS n FROM analytics_events
         WHERE kind='blog' AND value = ANY($1::text[]) GROUP BY value
         UNION ALL
         SELECT value, sum(count) AS n FROM analytics_daily
         WHERE kind='blog' AND value = ANY($1::text[]) GROUP BY value
       ) counts GROUP BY value`,
      [slugs],
    );
    return Object.fromEntries(rows.map((row) => [row.value, Number(row.n)]));
  } catch (error) {
    console.warn(
      'Blog view counts unavailable:',
      error instanceof Error ? error.message : error,
    );
    return {};
  }
}
