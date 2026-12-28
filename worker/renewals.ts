import type { SourceId } from '../lib/types';
import { db, transaction } from '../lib/server/db';
import { modules, parseDetail, type ListedLink } from './adapters';
import { hashVacancy, audit } from './importer';
import { publishable, reconcileJob } from './automation';

/**
 * A board that renews a vacancy keeps its id and moves its posting date. Under the new-only
 * rule a known id is never read again, so such a vacancy aged out here — an undated one is
 * shown for 30 days from its posting date — while the board still listed it as current: on
 * 2026-12-28 v.dk.ge listed 158 vacancies and 78 of them were archived here for that reason.
 *
 * Only a board whose listing entry is the whole record takes part (`listedDocuments`), so this
 * costs no request. A stored vacancy is replaced by the listed record only when the board's
 * own date moved forward; nothing else about new-only collection changes, and the usual
 * publication rules decide what the newer record means for the job.
 */
export async function refreshRenewed(
  source: SourceId,
  documents: ReadonlyMap<string, string>,
  links: readonly ListedLink[],
) {
  const module = modules[source];
  if (!module?.listedDocuments || !documents.size) return { renewed: 0 };
  const hints = new Map(links.map((link) => [link.externalId, link.hints]));
  const known = (
    await db().query(
      `SELECT id,external_id,url,raw->>'datePosted' posted FROM source_items
       WHERE source_id=$1 AND job_id IS NOT NULL AND external_id=ANY($2::text[]) ORDER BY id`,
      [source, [...documents.keys()]],
    )
  ).rows as { id: string; external_id: string; url: string; posted: string }[];
  let renewed = 0;
  for (const row of known) {
    const listedDay = hints.get(row.external_id)?.datePosted;
    // The listing's own date decides; an entry without one, or not newer, is left alone.
    if (!listedDay || !row.posted || listedDay <= row.posted) continue;
    let next;
    try {
      next = publishable(
        parseDetail(
          source,
          documents.get(row.external_id)!,
          row.url,
          hints.get(row.external_id),
        ),
        source,
        row.url,
      );
    } catch {
      continue; // An entry that does not parse renews nothing; the stored record stays.
    }
    if (!next || next.datePosted <= row.posted) continue;
    const done = await transaction(async (c) => {
      const item = (
        await c.query(
          'SELECT id,job_id,raw,content_hash FROM source_items WHERE id=$1 AND source_id=$2 FOR UPDATE',
          [row.id, source],
        )
      ).rows[0];
      if (!item?.job_id || !(item.raw?.datePosted < next.datePosted))
        return false;
      const hash = hashVacancy(next);
      await c.query(
        `UPDATE source_items SET raw=$2,content_hash=$3,last_checked_at=now(),last_verified_at=now(),
         last_seen_at=now(),error=NULL,failures=0,quality_warning=NULL WHERE id=$1`,
        [row.id, next, hash],
      );
      await audit(
        c,
        item.job_id,
        'source.changed',
        'crawler:' + source,
        item.raw,
        next,
      );
      await reconcileJob(c, item.job_id);
      return true;
    });
    if (done) renewed++;
  }
  return { renewed };
}
