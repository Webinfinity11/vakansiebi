import { db } from '../lib/server/db';
import type { SourceId } from '../lib/types';
import { detailRequestUrl, parseDetail, UnavailableVacancy, UnpublishableVacancy } from './adapters';
import { sourceFetch, SourceHttpError } from './http';
import { reconcileAndNotify } from './automation';
import { archiveRemovedByHand } from './removal-sweep';

/*
 * Candidate-driven removal for boards whose one listing response, already fetched by
 * discovery, holds every active vacancy. Absence from it only nominates a record; removal
 * needs the vacancy's own page to say "gone" twice, at least 20 hours apart.
 *
 * missing_since       = nominated by a listing snapshot (never proof by itself).
 * listing_hints keys  = written only here, from detail responses:
 *   removalMissingAt  = first explicit 404/410/unavailable answer
 *   removalPresentAt  = the page was alive although the listing omitted it
 */
export const candidateSources: readonly SourceId[] = ['infobatumi', 'liberty'];
/** Completeness of these listings is not established: absences are only counted. */
export const shadowSources: readonly SourceId[] = ['awork'];

/** A share of the existing detail allowance: 20% rounded up, at most ten. */
export function removalAllowance(batch: number) {
  return Math.min(10, Math.max(0, Math.ceil(batch / 5)));
}
export type RemovalObservation = 'present' | 'missing' | 'unknown';
export function removalObservation(error: unknown): RemovalObservation {
  if (error instanceof UnavailableVacancy ||
      (error instanceof SourceHttpError && [404, 410].includes(error.status))) return 'missing';
  // A parsed but description-less advertisement still exists.
  if (error instanceof UnpublishableVacancy) return 'present';
  return 'unknown';
}

const eligible = `FROM jobs j WHERE j.id=i.job_id AND i.source_id=$1
    AND j.status IN ('published','pending')
    AND NOT EXISTS (SELECT 1 FROM job_submissions sub WHERE sub.job_id=j.id)
    AND COALESCE(i.error,'') !~ '^(Source returned HTTP (404|410)|Source vacancy unavailable)$'`;

/** Call only with the ids of a listing that parsed completely and without a warning. */
export async function markRemovalCandidates(source: SourceId, listed: string[]) {
  if (!candidateSources.includes(source) || !listed.length) return 0;
  // Listed again: all earlier evidence is void.
  await db().query(
    `UPDATE source_items SET missing_since=NULL,
       listing_hints=listing_hints - 'removalMissingAt' - 'removalPresentAt'
     WHERE source_id=$1 AND external_id=ANY($2::text[])
       AND (missing_since IS NOT NULL OR listing_hints ?| array['removalMissingAt','removalPresentAt'])`,
    [source, listed],
  );
  // An already nominated record keeps its state. One found alive waits a week.
  return (await db().query(
    `UPDATE source_items i SET missing_since=now() ${eligible}
       AND i.missing_since IS NULL AND NOT (i.external_id=ANY($2::text[]))
       AND COALESCE((i.listing_hints->>'removalPresentAt')::timestamptz < now()-interval '7 days',true)`,
    [source, listed],
  )).rowCount || 0;
}

export async function countShadowAbsences(source: SourceId, listed: string[]) {
  return (await db().query<{ n: number }>(
    `SELECT count(*)::int n FROM source_items i JOIN jobs j ON j.id=i.job_id
     WHERE i.source_id=$1 AND j.status IN ('published','pending') AND i.error IS NULL
       AND NOT (i.external_id=ANY($2::text[]))`,
    [source, listed],
  )).rows[0].n;
}

/* Confirmations first. A first answer is not repeated for 20 hours, and neither is an
   inconclusive one; a fresh nomination is due at once. All times are the database's. */
const queueSql = `SELECT i.id,i.job_id,i.url,i.listing_hints,
    COALESCE((i.listing_hints->>'removalMissingAt')::timestamptz <= now()-interval '20 hours',false) confirmable
  FROM source_items i JOIN jobs j ON j.id=i.job_id JOIN sources s ON s.id=i.source_id
  WHERE i.source_id=$1 AND s.enabled AND NOT s.retired AND i.missing_since IS NOT NULL
    AND j.status IN ('published','pending')
    AND NOT EXISTS (SELECT 1 FROM job_submissions sub WHERE sub.job_id=j.id)
    AND COALESCE(i.error,'') !~ '^(Source returned HTTP (404|410)|Source vacancy unavailable)$'
    AND CASE WHEN i.listing_hints ? 'removalMissingAt'
      THEN (i.listing_hints->>'removalMissingAt')::timestamptz <= now()-interval '20 hours'
      ELSE i.last_checked_at IS NULL OR i.last_checked_at < i.missing_since
        OR i.last_checked_at < now()-interval '20 hours' END
  ORDER BY COALESCE(i.listing_hints ? 'removalMissingAt',false) DESC,i.last_checked_at ASC NULLS FIRST,i.id
  LIMIT $2`;

/** Called under runSource's lease. Never updates immutable source text or retries inline. */
export async function checkRemovals(source: SourceId, limit: number, deadline: number) {
  const result = { attempted: 0, missing: 0, removed: 0, unknown: 0 };
  if (limit <= 0 || !candidateSources.includes(source) || Date.now() >= deadline) return result;
  const items = (await db().query<{
    id: string; job_id: string; url: string;
    listing_hints: Parameters<typeof parseDetail>[3]; confirmable: boolean;
  }>(queueSql, [source, limit])).rows;
  for (const item of items) {
    // Leave room for the existing 25-second HTTP timeout; host crawl delay is unchanged.
    if (Date.now() + 30000 >= deadline) break;
    result.attempted++;
    let observation: RemovalObservation = 'present';
    try {
      parseDetail(source, await sourceFetch(source, detailRequestUrl(source, item.url)), item.url, item.listing_hints);
    } catch (error) {
      observation = removalObservation(error);
    }
    const removed = observation === 'missing' && item.confirmable;
    await db().query(
      `UPDATE source_items SET last_checked_at=now(),
        missing_since=CASE WHEN $2='present' THEN NULL ELSE missing_since END,
        listing_hints=CASE
          WHEN $2='missing' AND listing_hints ? 'removalMissingAt' THEN listing_hints
          WHEN $2='missing' THEN COALESCE(listing_hints,'{}'::jsonb)||jsonb_build_object('removalMissingAt',now())
          WHEN $2='present' THEN (COALESCE(listing_hints,'{}'::jsonb)-'removalMissingAt')||jsonb_build_object('removalPresentAt',now())
          ELSE listing_hints - 'removalMissingAt' END,
        error=CASE WHEN $3 THEN 'Source vacancy unavailable' ELSE error END,
        next_check_at=CASE WHEN $3 THEN 'infinity'::timestamptz ELSE next_check_at END
        WHERE id=$1`, [item.id, observation, removed],
    );
    if (observation === 'missing') result.missing++;
    if (removed) {
      await reconcileAndNotify(item.job_id);
      await archiveRemovedByHand(item.job_id, item.id);
      result.removed++;
    }
    if (observation === 'unknown') {
      result.unknown++;
      // 403/429/5xx, timeouts, robots denial, parser drift: no more verification this run.
      break;
    }
  }
  return result;
}
