import { createHash, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { db, transaction } from '../lib/server/db';
import {
  applyListingHints,
  fingerprint,
  tbilisiDate,
  type ListingHints,
} from './adapters';
import { samePosting } from '../lib/job-intelligence';
import type { SourceId, Vacancy } from '../lib/types';
import { reconcileJob } from './automation';
import {
  publishIndexingNotifications,
  type IndexingNotification,
} from '../lib/server/google-indexing';
import { assessVacancy } from './quality';
import { importDateReason, importVacancyDateReason } from './new-only';
import { carriedElsewhere } from './carried';
export function hashVacancy(v: Vacancy) {
  return createHash('sha256').update(JSON.stringify(v)).digest('hex');
}
const clearedQualitySql = `quality_candidate=NULL,quality_signature=NULL,quality_warning=NULL,
  quality_first_seen=NULL,quality_last_seen=NULL,quality_observations=0`;
export async function stageVacancy(itemId: string, v: Vacancy, _hours = 6) {
  const notifications: IndexingNotification[] = [];
  const result = await transaction(async (c) => {
    const item = (
      await c.query(
        `SELECT id,source_id,job_id,url,raw,content_hash,quality_signature,quality_first_seen,quality_last_seen,quality_observations,quality_warning,refresh_requested_at,refresh_completed_at FROM source_items WHERE id=$1 FOR UPDATE`,
        [itemId],
      )
    ).rows[0];
    if (!item) throw Error('Item missing');
    // Successful source snapshots are immutable in the new-only worker.
    if (item.job_id || item.raw) return 'unchanged';
    // Check before duplicate linking: a blocked secondary snapshot must not be
    // attached to an otherwise clean job and later become its public candidate.
    const suppression = (await c.query(
      'SELECT employer_suppression_for($1::jsonb) id', [v],
    )).rows[0]?.id;
    if (suppression) {
      await c.query(
        `UPDATE source_items SET raw=$2,content_hash=$3,last_checked_at=now(),
          next_check_at='infinity'::timestamptz,error='Employer opt-out',failures=0,
          ${clearedQualitySql} WHERE id=$1`, [itemId, v, hashVacancy(v)],
      );
      return 'suppressed';
    }
    const quality = assessVacancy(item.raw, v, {
      signature: item.quality_signature,
      firstSeen: item.quality_first_seen,
      lastSeen: item.quality_last_seen,
      observations: item.quality_observations || 0,
    });
    if (quality.hold && quality.structural) {
      // Structural invalidity has no scheduled retry. Record its terminal result
      // immediately instead of displaying a review that can never run again.
      await c.query(
        `UPDATE source_items SET last_checked_at=now(),error=$2,failures=failures+1,
        ${clearedQualitySql},next_check_at='infinity'::timestamptz WHERE id=$1`,
        [itemId, 'invalid source data: ' + (quality.warning ?? '')],
      );
      return 'quality_held';
    }
    if (quality.hold) {
      await c.query(
        `UPDATE source_items SET quality_candidate=$2,quality_signature=$3,quality_warning=$4,
        quality_first_seen=$5,quality_last_seen=$6,quality_observations=$7,last_checked_at=now(),error=NULL,failures=0,
        next_check_at=COALESCE($8::timestamptz,'infinity'::timestamptz) WHERE id=$1`,
        [
          itemId,
          v,
          quality.signature,
          quality.warning,
          quality.firstSeen,
          quality.lastSeen,
          quality.observations,
          quality.recheckAt,
        ],
      );
      return 'quality_held';
    }
    const hash = hashVacancy(v);
    const skipReason =
      v.deadline && v.deadline < tbilisiDate()
        ? 'expired'
        : importVacancyDateReason(v) ||
          // An employer-board vacancy another board's record already covers is not doubled.
          (!item.job_id && (await carriedElsewhere(c, v, item.source_id))
            ? 'duplicate'
            : null);
    if (skipReason) {
      await c.query(
        `UPDATE source_items SET raw=CASE WHEN raw IS DISTINCT FROM $2::jsonb THEN $2::jsonb ELSE raw END,
        content_hash=$3,last_checked_at=now(),next_check_at='infinity'::timestamptz,error=NULL,failures=0,
        ${clearedQualitySql} WHERE id=$1`,
        [itemId, v, hash],
      );
      return skipReason;
    }
    let outcome = 'unchanged';
    let jobId = item.job_id;
    if (!jobId) {
      // Serializes identical imports arriving from independent source workers.
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
        'posting:' + fingerprint(v),
      ]);
      const candidates = (
        await c.query(
          `SELECT j.id,j.draft FROM jobs j WHERE j.fingerprint=$1
        AND (j.status='pending' OR (j.status='published' AND j.automation_managed AND NOT j.automation_paused)) AND EXISTS (SELECT 1 FROM source_items other
          JOIN sources s ON s.id=other.source_id WHERE other.job_id=j.id AND NOT s.retired AND other.source_id<>$2)
        AND NOT EXISTS (SELECT 1 FROM source_items same WHERE same.job_id=j.id AND same.source_id=$2)
        ORDER BY j.created_at,j.id FOR UPDATE`,
          [fingerprint(v), item.source_id],
        )
      ).rows;
      const matches = candidates.filter((candidate) =>
        samePosting(candidate.draft, v),
      );
      if (matches.length === 1) {
        jobId = matches[0].id;
        outcome = 'linked';
        await c.query(
          'UPDATE jobs SET version=version+1,needs_review=true,updated_at=now() WHERE id=$1',
          [jobId],
        );
      }
    }
    if (!jobId) {
      jobId = randomUUID();
      await c.query('INSERT INTO jobs(id,draft,fingerprint) VALUES($1,$2,$3)', [
        jobId,
        v,
        fingerprint(v),
      ]);
      outcome = 'imported';
    }
    // Clear recovered quality state in the necessary freshness update, saving a
    // query and tuple version. Reuse unchanged raw's TOAST value instead of
    // storing another copy of a large description on every successful recheck.
    // Existing editorial draft and published snapshot are never overwritten by crawling.
    await c.query(
      `UPDATE source_items SET job_id=$2,raw=CASE WHEN raw IS DISTINCT FROM $3::jsonb THEN $3::jsonb ELSE raw END,
      content_hash=$4,last_checked_at=now(),last_verified_at=now(),refresh_completed_at=CASE WHEN refresh_requested_at IS NOT NULL THEN now() ELSE refresh_completed_at END,
      next_check_at='infinity'::timestamptz,error=NULL,failures=0,${clearedQualitySql} WHERE id=$1`,
      [itemId, jobId, v, hash],
    );
    if (outcome !== 'unchanged')
      await audit(
        c,
        jobId,
        'source.' + outcome,
        'crawler:' + item.source_id,
        item.raw,
        v,
      );
    await reconcileJob(c, jobId, notifications);
    return outcome;
  });
  await publishIndexingNotifications(notifications);
  return result;
}
/** Listing hints accumulate: a later page without a category keeps the one already known. */
export async function discoverItems(
  source: SourceId,
  links: { externalId: string; url: string; hints?: ListingHints }[],
  { updateStoredHints = false }: { updateStoredHints?: boolean } = {},
) {
  let inserted = 0;
  for (let i = 0; i < links.length; i += 100) {
    const chunk = links.slice(i, i + 100);
    const values: unknown[] = [];
    const placeholders = chunk.map((a, k) => {
      values.push(
        randomUUID(),
        source,
        a.externalId,
        a.url,
        a.hints && Object.keys(a.hints).length ? a.hints : null,
        Boolean(a.hints?.datePosted && importDateReason(a.hints.datePosted)),
      );
      const n = k * 6;
      return `($${n + 1},$${n + 2},$${n + 3},$${n + 4},$${n + 5},CASE WHEN $${n + 6}::boolean THEN 'infinity'::timestamptz ELSE now() END)`;
    });
    if (chunk.length)
      inserted +=
        (
          await db().query(
            `INSERT INTO source_items(id,source_id,external_id,url,listing_hints,next_check_at) VALUES ${placeholders.join(',')}
        ON CONFLICT(source_id,external_id) DO NOTHING`,
            values,
          )
        ).rowCount || 0;
    // A new listing can give a still-pending ID its actual publication date.
    // Completed IDs and retired tombstones never receive a rewrite or revival.
    const dated = chunk.filter((a) => a.hints?.datePosted);
    if (dated.length)
      await db().query(
        `UPDATE source_items i SET listing_hints=COALESCE(i.listing_hints,'{}'::jsonb)||d.hints,
          next_check_at=CASE WHEN d.old THEN 'infinity'::timestamptz ELSE i.next_check_at END
         FROM jsonb_to_recordset($2::jsonb) AS d(external_id text,hints jsonb,old boolean)
         WHERE i.source_id=$1 AND i.external_id=d.external_id
           AND i.job_id IS NULL AND i.raw IS NULL AND i.next_check_at<'infinity'::timestamptz
           AND (i.listing_hints IS DISTINCT FROM COALESCE(i.listing_hints,'{}'::jsonb)||d.hints OR d.old)`,
        [
          source,
          JSON.stringify(
            dated.map((a) => ({
              external_id: a.externalId,
              hints: a.hints,
              old: Boolean(importDateReason(a.hints!.datePosted)),
            })),
          ),
        ],
      );
    if (chunk.length && updateStoredHints)
      await applyStoredHints(
        source,
        chunk.map((a) => a.externalId),
      );
  }
  return inserted;
}
/**
 * A hint that arrives after a vacancy was imported is applied to the stored copy right away.
 *
 * Until now it waited for the worker to parse that detail page again, and on jobs.ge, read
 * slowly under its crawl delay, 265 published vacancies went without the city and 179 without
 * the category their own listing named. The stored copy is updated through the same function
 * the detail parse uses, with its hash, so the next read of that page finds nothing changed;
 * the job is moved to the front of the reconcile queue so automation publishes the fuller copy
 * on its next pass. An editor's published text is untouched — only the source copy moves.
 */
async function applyStoredHints(source: SourceId, externalIds: string[]) {
  const items = (
    await db().query(
      `SELECT id, job_id, raw, listing_hints FROM source_items
       WHERE source_id=$1 AND external_id = ANY($2) AND job_id IS NOT NULL AND raw IS NOT NULL AND listing_hints IS NOT NULL`,
      [source, externalIds],
    )
  ).rows;
  for (const item of items) {
    const next = applyListingHints(source, item.raw, item.listing_hints);
    const hash = hashVacancy(next);
    if (hash === hashVacancy(item.raw)) continue;
    await transaction(async (c) => {
      await c.query(
        'UPDATE source_items SET raw=$2, content_hash=$3 WHERE id=$1',
        [item.id, next, hash],
      );
      await c.query('UPDATE jobs SET automation_checked_at=NULL WHERE id=$1', [
        item.job_id,
      ]);
      await audit(
        c,
        item.job_id,
        'source.hints_applied',
        'importer',
        { city: item.raw.city, category: item.raw.category },
        { city: next.city, category: next.category },
      );
    });
  }
}
const plainObject = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v);
/** Long text is kept as a readable head plus its original length, at every depth. */
const shortened = (v: unknown): unknown => {
  if (typeof v === 'string')
    return v.length > 240
      ? Array.from(v).slice(0, 240).join('') + `…(${v.length})`
      : v;
  if (Array.isArray(v)) return v.map(shortened);
  if (plainObject(v))
    return Object.fromEntries(
      Object.entries(v).map(([k, value]) => [k, shortened(value)]),
    );
  return v;
};
/**
 * The trail records what changed, not a second copy of the record. Both sides carried a full
 * vacancy on every automatic publication, which made audit_log the largest table in the
 * database while nothing ever read those payloads back. Differing fields are kept, nested
 * objects are compared field by field, and long text is shortened with its original length.
 */
export function auditChange(
  before: unknown,
  after: unknown,
): [unknown, unknown] {
  if (!plainObject(before) || !plainObject(after))
    return [shortened(before), shortened(after)];
  const left: Record<string, unknown> = {};
  const right: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = before[key],
      b = after[key];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    if (plainObject(a) && plainObject(b)) {
      const [l, r] = auditChange(a, b);
      left[key] = l;
      right[key] = r;
    } else {
      if (key in before) left[key] = shortened(a);
      if (key in after) right[key] = shortened(b);
    }
  }
  return [left, right];
}
export async function audit(
  c: PoolClient,
  jobId: string,
  action: string,
  actor: string,
  before: unknown,
  after: unknown,
) {
  const [from, to] = auditChange(before, after);
  await c.query(
    'INSERT INTO audit_log(job_id,action,actor,before_data,after_data) VALUES($1,$2,$3,$4,$5)',
    [jobId, action, actor, from, to],
  );
}
