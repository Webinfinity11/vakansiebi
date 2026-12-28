import { db } from '../lib/server/db';
import type { SourceId } from '../lib/types';
import { detailRequestUrl, modules, parseDetail, UnavailableVacancy, UnpublishableVacancy } from './adapters';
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
/* v.dk.ge is read to its last page on every run (worker/run.ts), which makes the walk a whole
   listing too; the run nominates only after a walk that reached that last page. */
export const candidateSources: readonly SourceId[] = ['infobatumi', 'liberty', 'dk'];
/*
 * Boards whose listing we never read whole: each live record's own page is opened about
 * once a week instead (a seventh of them a day, after new imports, in the time left).
 * An explicit "gone" there removes the vacancy at once (one answer, owner 2026-12-28).
 * The five boards added on 2026-12-28 are checked this way too.
 * gancxadebebi is not here: a removed advertisement redirects ambiguously.
 */
export const rotationSources: readonly SourceId[] = [
  'myjobs', 'awork', 'hrgov', 'worknet',
  'jobify', 'teacherjobs', 'bemor', 'selfrecruit', 'helio',
  'hrgeorgia', 'findjobs',
];
const ROTATION_DAYS = 7;
/** At most this many pages a run per board for the weekly pass. */
export const ROTATION_CAP = 120;
/** Confirmations a rotation board may spend a run on. */
export const ROTATION_CONFIRMATIONS = 40;
/*
 * joob.ge has no whole listing, but the archive of a calendar day holds every post of that day
 * on one page (65 posts on 2026-12-10, exactly the 65 imported from that day). Once a day the
 * archives of every day a vacancy can still be public are read (worker/day-archives.ts); a
 * vacancy posted on a day whose archive no longer shows it is nominated, and one answer from
 * its own page decides (owner, 2026-12-28: "if it is a 404 there, or any error, it goes"): a
 * missing page, any other error status, or a page that is no longer that advertisement removes
 * it at once. Only a refusal of the crawler (403/429) or no answer at all decides nothing, as
 * those are about the whole site and would empty the board here. The board republishes
 * private advertisements, and people whose advertisement was taken down there were still
 * being phoned from the copy here: the owner switched the source off for that (2026-12-11)
 * and made this check the condition for switching it back on (2026-12-28).
 */
export const archiveSources: readonly SourceId[] = ['joob'];
/** Confirmations an archive board may spend a run on. */
export const ARCHIVE_CONFIRMATIONS = 60;
/** Completeness of these listings is not established: absences are only counted. */
export const shadowSources: readonly SourceId[] = ['awork'];

/** A share of the existing detail allowance: 20% rounded up, at most ten. */
export function removalAllowance(batch: number) {
  return Math.min(10, Math.max(0, Math.ceil(batch / 5)));
}
export type RemovalObservation = 'present' | 'missing' | 'unknown';
export function removalObservation(error: unknown, source?: SourceId): RemovalObservation {
  const gone = [404, 410, ...((source && modules[source]?.goneStatuses) || [])];
  if (error instanceof UnavailableVacancy ||
      (error instanceof SourceHttpError && gone.includes(error.status))) return 'missing';
  // A parsed but description-less advertisement still exists.
  if (error instanceof UnpublishableVacancy) return 'present';
  return 'unknown';
}

/** One answer about an advertisement its day archive no longer shows. */
export function archiveObservation(error: unknown): RemovalObservation {
  if (error instanceof UnpublishableVacancy) return 'present';
  if (error instanceof SourceHttpError)
    return [403, 429].includes(error.status) ? 'unknown' : 'missing';
  // The page answered and is not this advertisement any more.
  if (error instanceof ParsedPageError || error instanceof UnavailableVacancy) return 'missing';
  // Timeout, DNS, robots denial: the site did not answer.
  return 'unknown';
}
class ParsedPageError extends Error {}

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

/**
 * Nominations from day archives. `days` are the days whose archive was read and listed at
 * least one post; only vacancies posted on those days can be nominated, so a day that could
 * not be read removes nothing.
 */
export async function markArchiveCandidates(source: SourceId, listed: string[], days: string[]) {
  if (!archiveSources.includes(source) || !listed.length || !days.length) return 0;
  await db().query(
    `UPDATE source_items SET missing_since=NULL,
       listing_hints=listing_hints - 'removalMissingAt' - 'removalPresentAt'
     WHERE source_id=$1 AND external_id=ANY($2::text[])
       AND (missing_since IS NOT NULL OR listing_hints ?| array['removalMissingAt','removalPresentAt'])`,
    [source, listed],
  );
  return (await db().query(
    `UPDATE source_items i SET missing_since=now() ${eligible}
       AND i.missing_since IS NULL AND NOT (i.external_id=ANY($2::text[]))
       AND i.raw->>'datePosted'=ANY($3::text[])
       AND COALESCE((i.listing_hints->>'removalPresentAt')::timestamptz < now()-interval '7 days',true)`,
    [source, listed, days],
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
  if (limit <= 0 || Date.now() >= deadline ||
      !(candidateSources.includes(source) || rotationSources.includes(source) ||
        archiveSources.includes(source))) return result;
  const items = (await db().query<{
    id: string; job_id: string; url: string;
    listing_hints: Parameters<typeof parseDetail>[3]; confirmable: boolean;
  }>(queueSql, [source, limit])).rows;
  for (const item of items) {
    // Leave room for the existing 25-second HTTP timeout; host crawl delay is unchanged.
    if (Date.now() + 30000 >= deadline) break;
    result.attempted++;
    const archive = archiveSources.includes(source);
    let observation: RemovalObservation = 'present';
    try {
      const page = await sourceFetch(source, detailRequestUrl(source, item.url));
      try {
        parseDetail(source, page, item.url, item.listing_hints);
      } catch (error) {
        throw archive && !(error instanceof UnpublishableVacancy || error instanceof UnavailableVacancy)
          ? new ParsedPageError((error as Error).message) : error;
      }
    } catch (error) {
      observation = archive ? archiveObservation(error) : removalObservation(error, source);
    }
    // One explicit answer from the vacancy's own page decides (owner, 2026-12-28).
    const removed = observation === 'missing';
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

/** A seventh of the live records a day, oldest check first; at least a few. */
export function rotationAllowance(live: number) {
  return Math.min(ROTATION_CAP, Math.ceil(live / ROTATION_DAYS) + (live ? 2 : 0));
}

const rotationSql = `SELECT i.id,i.job_id,i.url,i.listing_hints
  FROM source_items i JOIN jobs j ON j.id=i.job_id JOIN sources s ON s.id=i.source_id
  WHERE i.source_id=$1 AND s.enabled AND NOT s.retired AND i.missing_since IS NULL
    AND j.status IN ('published','pending')
    AND NOT EXISTS (SELECT 1 FROM job_submissions sub WHERE sub.job_id=j.id)
    AND COALESCE(i.error,'') !~ '^(Source returned HTTP (404|410)|Source vacancy unavailable)$'
    AND COALESCE(i.last_checked_at,i.discovered_at) < now()-interval '${ROTATION_DAYS} days'
  ORDER BY COALESCE(i.last_checked_at,i.discovered_at),i.id
  LIMIT $2`;

/**
 * The weekly pass. Present: checked, nothing else changes. Gone: nominated with its first
 * answer, so checkRemovals confirms it no sooner than 20 hours later. Inconclusive: the
 * pass stops; nothing is recorded. Called under runSource's lease.
 */
export async function rotateRemovalChecks(source: SourceId, deadline: number) {
  const result = { attempted: 0, present: 0, missing: 0, removed: 0, unknown: 0 };
  if (!rotationSources.includes(source) || Date.now() + 30000 >= deadline) return result;
  const live = (await db().query<{ n: number }>(
    `SELECT count(*)::int n FROM source_items i JOIN jobs j ON j.id=i.job_id
     WHERE i.source_id=$1 AND j.status IN ('published','pending')`, [source],
  )).rows[0].n;
  const items = (await db().query<{
    id: string; job_id: string; url: string; listing_hints: Parameters<typeof parseDetail>[3];
  }>(rotationSql, [source, rotationAllowance(live)])).rows;
  for (const item of items) {
    if (Date.now() + 30000 >= deadline) break;
    result.attempted++;
    let observation: RemovalObservation = 'present';
    try {
      parseDetail(source, await sourceFetch(source, detailRequestUrl(source, item.url)), item.url, item.listing_hints);
    } catch (error) {
      observation = removalObservation(error, source);
    }
    if (observation === 'unknown') {
      result.unknown++;
      break;
    }
    if (observation === 'present') {
      result.present++;
      await db().query(
        `UPDATE source_items SET last_checked_at=now(),
           listing_hints=(COALESCE(listing_hints,'{}'::jsonb)-'removalMissingAt')||jsonb_build_object('removalPresentAt',now())
         WHERE id=$1`, [item.id],
      );
    } else {
      result.missing++;
      await db().query(
        `UPDATE source_items SET last_checked_at=now(),missing_since=now(),
           listing_hints=COALESCE(listing_hints,'{}'::jsonb)||jsonb_build_object('removalMissingAt',now()),
           error='Source vacancy unavailable',next_check_at='infinity'::timestamptz
         WHERE id=$1`, [item.id],
      );
      await reconcileAndNotify(item.job_id);
      await archiveRemovedByHand(item.job_id, item.id);
      result.removed++;
    }
  }
  return result;
}
