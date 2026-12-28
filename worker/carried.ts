import type { PoolClient } from 'pg';
import { db } from '../lib/server/db';
import type { SourceId, Vacancy } from '../lib/types';
import { fingerprint } from './adapters';
import { reconcileAndNotify } from './automation';
import { archiveRemovedByHand } from './removal-sweep';

/*
 * selfrecruit.ge and Helio are read because their employers already advertise on the boards
 * we import, so most of what their career boards hold is here already under the other
 * board's record. The ordinary pairing wants title, employer and city identical, and the two
 * copies often differ in exactly the city (one board leaves it out) or in a word of the
 * employer's name ("სასტუმრო რადისონ ბლუ ივერია" / "რადისონ ბლუ ივერია"). For these two
 * sources a vacancy is the same one when the title is identical, one employer name contains
 * the other, and the cities do not contradict each other (owner, 2026-12-28: no duplicates).
 * The other board's record stays; the employer-board copy is not published.
 */
export const boardSources: readonly SourceId[] = ['selfrecruit', 'helio'];

const parts = (print: string) => print.split('|');

/** Both arguments are fingerprints: normalised title|employer|city. */
export function sameVacancyLoosely(a: string, b: string) {
  const [titleA, companyA, cityA] = parts(a);
  const [titleB, companyB, cityB] = parts(b);
  return (
    !!titleA &&
    titleA === titleB &&
    companyA.length >= 3 &&
    companyB.length >= 3 &&
    (companyA.includes(companyB) || companyB.includes(companyA)) &&
    (!cityA || !cityB || cityA === cityB)
  );
}

/** Is this employer-board vacancy already live here from another source? */
export async function carriedElsewhere(
  c: Pick<PoolClient, 'query'>,
  v: Vacancy,
  source: string,
) {
  if (!boardSources.includes(source as SourceId)) return false;
  const print = fingerprint({ title: v.title, company: v.company, city: v.city });
  // The normalised title holds letters and digits only, so it is safe inside LIKE.
  const rows = (
    await c.query<{ fingerprint: string }>(
      `SELECT j.fingerprint FROM jobs j
       WHERE j.status IN ('published','pending') AND j.fingerprint LIKE $1
         AND EXISTS (SELECT 1 FROM source_items o WHERE o.job_id=j.id AND o.source_id<>$2)`,
      [parts(print)[0] + '|%', source],
    )
  ).rows;
  return rows.some((row) => sameVacancyLoosely(print, row.fingerprint));
}

/**
 * Takes down employer-board vacancies that another board's record now covers: the other ad
 * arrived after ours, or ours was imported before this rule. Run at the start of a board run.
 */
export async function retireCarried(source: SourceId) {
  if (!boardSources.includes(source)) return 0;
  const rows = (
    await db().query<{ id: string; item: string; mine: string; other: string }>(
      `SELECT b.id,i.id item,b.fingerprint mine,o.fingerprint other
       FROM jobs b JOIN source_items i ON i.job_id=b.id AND i.source_id=$1
       JOIN jobs o ON o.id<>b.id AND o.status IN ('published','pending')
         AND split_part(o.fingerprint,'|',1)=split_part(b.fingerprint,'|',1)
       WHERE b.status IN ('published','pending')
         AND NOT EXISTS (SELECT 1 FROM source_items x WHERE x.job_id=b.id AND x.source_id<>ALL($2::text[]))
         AND NOT EXISTS (SELECT 1 FROM job_submissions s WHERE s.job_id=b.id)
         AND EXISTS (SELECT 1 FROM source_items y WHERE y.job_id=o.id AND y.source_id<>ALL($2::text[]))`,
      [source, boardSources],
    )
  ).rows;
  const retire = new Map<string, string>();
  for (const row of rows)
    if (sameVacancyLoosely(row.mine, row.other)) retire.set(row.id, row.item);
  for (const [job, item] of retire) {
    await db().query(
      `UPDATE source_items SET error='Source vacancy unavailable',last_checked_at=now(),
         next_check_at='infinity'::timestamptz WHERE job_id=$1 AND source_id=ANY($2::text[])`,
      [job, boardSources],
    );
    await reconcileAndNotify(job);
    await archiveRemovedByHand(job, item);
  }
  return retire.size;
}
