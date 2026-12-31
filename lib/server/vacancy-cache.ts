import type { QueryResultRow } from 'pg';
import { db } from './db';
import { publicJobsTag, sharedCache } from './shared-cache';

// Only the expensive public search projection is reused. Ownership, logos,
// company profiles and application eligibility stay outside this cache.
export async function displayProjection(
  id: string,
  load: () => Promise<QueryResultRow>,
) {
  // A minute boundary is also a hard stop at midnight in Tbilisi. Do not
  // serve yesterday's expired jobs while a stale entry refreshes.
  const minute = Math.floor(Date.now() / 60_000);
  let loaded = false;
  const result = await sharedCache(
    ['vacancy-display-v1', id, String(minute)],
    [publicJobsTag, 'company-branding'],
    60,
    async () => {
      loaded = true;
      return load();
    },
  );
  if (loaded) return result;
  const row = result.page_rows?.[0];
  // A previous miss must never hide a newly published vacancy.
  if (!row || row.id !== id || !row.row_revision) return load();
  if (row.placement_expires_at && Date.parse(row.placement_expires_at) <= Date.now())
    return load();

  // Imports can run outside Next. Recheck visibility and the exact database
  // row on hits even when a writer couldn't invalidate the cache tag.
  const current = await db().query(
    `SELECT 1 FROM jobs j
      WHERE j.id=$1 AND j.status='published' AND j.published IS NOT NULL
        AND j.xmin::text=$2
        AND EXISTS (SELECT 1 FROM source_items si JOIN sources s ON s.id=si.source_id
                    WHERE si.job_id=j.id AND NOT s.retired)`,
    [id, row.row_revision],
  );
  return current.rows.length ? result : load();
}
