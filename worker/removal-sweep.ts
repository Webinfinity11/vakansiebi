import { db } from '../lib/server/db';
import type { SourceId } from '../lib/types';
import { listLinks } from './adapters';
import {
  DiscoveryPageGuard,
  readDiscoveryInfo,
  type DiscoverySource,
} from './discovery';
import { reconcileAndNotify } from './automation';
import { sourceFetch } from './http';

/*
 * New-only collection reads a vacancy once, so a board removing it early went unnoticed:
 * on 2026-10-15, 1,433 published jobs.ge records were no longer on jobs.ge, 1,122 of them
 * still before their deadline. Once a day the full listing of each large board is walked
 * (listing pages only, no detail requests). A vacancy missing from two complete walks at
 * least 20 hours apart is marked removed, and the usual automation archives it unless
 * another board still lists it. A walk that fails or comes back short changes nothing.
 */
export const sweepSources = ['jobs', 'hr', 'ss'] as const;
type SweepSource = (typeof sweepSources)[number];
const SWEEP_HOURS = 20;
const MAX_PAGES = 400;

/** The full listing, in an order that does not reshuffle while it is being walked. */
export function sweepListingUrl(source: SweepSource, page: number) {
  if (source === 'jobs') return `https://jobs.ge/ge/ads/?page=${page}&jid=1`;
  if (source === 'hr') return `https://www.hr.ge/search-posting?pg=${page}`;
  return `https://jobs.ss.ge/ka/l/vacancies?sortBy=OrderDate_desc&page=${page}`;
}

export function isSweepSource(source: SourceId): source is SweepSource {
  return (sweepSources as readonly string[]).includes(source);
}

/**
 * Whether a walk saw enough of the board to call anything missing: within 5% of the count
 * the board reports. jobs.ge reports none; there every page the pager announced must have
 * answered full, and the board may not have shrunk by more than a quarter since the last
 * complete walk. (Comparing within 10% of that walk alone stopped every removal from
 * 2026-12-17: the walk paused while jobs.ge blocked us and the board shrank 11% for the
 * holidays meanwhile.) Without a page layout the 10% rule still applies.
 */
export function sweepComplete(
  seen: number,
  reported: number | null,
  previous: number | null,
  layout?: { pages: number; perPage: number },
) {
  if (seen === 0) return false;
  if (reported) return seen >= reported * 0.95;
  if (layout && layout.pages > 1) {
    if (seen < (layout.pages - 1) * layout.perPage * 0.95) return false;
    return !previous || seen >= previous * 0.75;
  }
  if (previous) return seen >= previous * 0.9;
  return true;
}

/** Above this share of live records absent at once, a walk is not believed. */
export const MAX_ABSENT_SHARE = 0.25;

async function walk(source: SweepSource) {
  const ids = new Set<string>();
  const first = await sourceFetch(source, sweepListingUrl(source, 1));
  const info = readDiscoveryInfo(source as DiscoverySource, first);
  // A missing pager is not evidence of a one-page board. Never archive from a
  // truncated walk, even when its partial count happens to pass the tolerance.
  if (!info.totalPages || info.totalPages > MAX_PAGES)
    throw Error('Removal listing page count unavailable or exceeds walk limit');
  const pages = info.totalPages;
  const guard = new DiscoveryPageGuard();
  let perPage = 0;
  for (let page = 1; page <= pages; page++) {
    const url = sweepListingUrl(source, page);
    const html = page === 1 ? first : await sourceFetch(source, url);
    const links = listLinks(source, html, url);
    const accepted = guard.accept(links);
    if (accepted !== 'accepted')
      throw Error(`Removal listing returned ${accepted} page ${page}`);
    if (page === 1) perPage = new Set(links.map((l) => l.externalId)).size;
    for (const link of links) ids.add(link.externalId);
  }
  return { ids, reported: info.reportedTotal, layout: { pages, perPage } };
}

/** Runs at most once per SWEEP_HOURS per source; returns null when not due. */
export async function sweepRemovals(source: SourceId) {
  if (!isSweepSource(source)) return null;
  const config = (
    await db().query<{
      removal_swept_at: Date | null;
      removal_sweep_count: number | null;
    }>('SELECT removal_swept_at,removal_sweep_count FROM sources WHERE id=$1', [
      source,
    ])
  ).rows[0];
  if (
    config?.removal_swept_at &&
    Date.now() - new Date(config.removal_swept_at).getTime() <
      SWEEP_HOURS * 3600000
  )
    return null;
  let listed: Awaited<ReturnType<typeof walk>>;
  try {
    listed = await walk(source);
  } catch (e) {
    return {
      complete: false,
      seen: 0,
      missing: 0,
      removed: 0,
      error: (e as Error).message,
    };
  }
  const seen = listed.ids.size;
  if (
    !sweepComplete(
      seen,
      listed.reported,
      config?.removal_sweep_count ?? null,
      listed.layout,
    )
  )
    return { complete: false, seen, missing: 0, removed: 0 };
  const ids = [...listed.ids];
  // A walk that leaves a large share of what we publish unlisted is more likely broken
  // than a board that deleted it all overnight: change nothing and say so.
  const live = (
    await db().query<{ total: number; absent: number }>(
      `SELECT count(*)::int total,
          count(*) FILTER (WHERE NOT (si.external_id=ANY($2::text[])))::int absent
        FROM source_items si JOIN jobs j ON j.id=si.job_id
        WHERE si.source_id=$1 AND j.status IN ('published','pending') AND si.error IS NULL`,
      [source, ids],
    )
  ).rows[0];
  // A share means little for a handful of records.
  if (live.total >= 50 && live.absent > live.total * MAX_ABSENT_SHARE)
    return {
      complete: false,
      seen,
      missing: 0,
      removed: 0,
      error: `${live.absent} of ${live.total} live vacancies unlisted; walk not believed`,
    };
  // Listed again: whatever was noticed missing before was a reshuffle.
  await db().query(
    `UPDATE source_items SET missing_since=NULL
      WHERE source_id=$1 AND missing_since IS NOT NULL AND external_id=ANY($2::text[])`,
    [source, ids],
  );
  // Missing for the second time, a day apart: the board removed it.
  const removed = (
    await db().query<{ id: string; job_id: string }>(
      `UPDATE source_items SET error='Source vacancy unavailable',last_checked_at=now(),
          next_check_at='infinity'::timestamptz
        WHERE source_id=$1 AND job_id IS NOT NULL AND error IS NULL
          AND NOT EXISTS (SELECT 1 FROM job_submissions sub WHERE sub.job_id=source_items.job_id)
          AND missing_since < now() - interval '${SWEEP_HOURS} hours'
          AND NOT (external_id=ANY($2::text[]))
        RETURNING id,job_id`,
      [source, ids],
    )
  ).rows;
  // Missing for the first time: remembered, nothing changes yet.
  const missing =
    (
      await db().query(
        `UPDATE source_items si SET missing_since=now()
          FROM jobs j
          WHERE si.source_id=$1 AND si.job_id=j.id AND j.status IN ('published','pending')
            AND si.error IS NULL AND si.missing_since IS NULL
            AND NOT EXISTS (SELECT 1 FROM job_submissions sub WHERE sub.job_id=j.id)
            AND si.discovered_at < now() - interval '6 hours'
            AND NOT (si.external_id=ANY($2::text[]))`,
        [source, ids],
      )
    ).rowCount || 0;
  for (const item of removed) {
    await reconcileAndNotify(item.job_id);
    await archiveRemovedByHand(item.job_id, item.id);
  }
  await db().query(
    'UPDATE sources SET removal_swept_at=now(),removal_sweep_count=$2 WHERE id=$1',
    [source, seen],
  );
  return { complete: true, seen, missing, removed: removed.length };
}

/**
 * A record an editor once changed by hand leaves automation, so reconciliation does not
 * archive it. Gone from every source means gone: archive it here. JOBX's own submissions
 * have no scraped source and are never touched.
 */
export async function archiveRemovedByHand(jobId: string, itemId: string) {
  // Logged like automation's own archiving, so the overview counts it among the removed.
  await db().query(
    `WITH before AS (SELECT status FROM jobs WHERE id=$1),
     archived AS (
       UPDATE jobs SET status='archived',automation_reason='removed',needs_review=false,
         version=version+1,updated_at=now()
       WHERE id=$1 AND automation_paused AND status IN ('pending','published')
         AND NOT EXISTS (SELECT 1 FROM job_submissions sub WHERE sub.job_id=$1)
         AND NOT EXISTS (SELECT 1 FROM source_items o JOIN sources s ON s.id=o.source_id
           WHERE o.job_id=$1 AND o.id<>$2 AND COALESCE(o.error,'') !~ '^(Source returned HTTP (404|410)|Source vacancy unavailable)$' AND s.enabled AND NOT s.retired)
       RETURNING id)
     INSERT INTO audit_log(job_id,action,actor,before_data,after_data)
     SELECT a.id,'automation.archived','automation',jsonb_build_object('status',b.status),
       jsonb_build_object('status','archived','reason','removed')
     FROM archived a, before b`,
    [jobId, itemId],
  );
}
