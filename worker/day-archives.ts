import { db } from '../lib/server/db';
import type { SourceId } from '../lib/types';
import { undatedVacancyDays } from '../lib/server/search-plan';
import { listLinks, tbilisiDate } from './adapters';
import { joobDayArchive } from './adapters/joob';
import { sourceFetch } from './http';
import { archiveSources, markArchiveCandidates } from './removal-check';

const SWEEP_EVERY_HOURS = 20;

/** The Tbilisi calendar day `back` days before today. */
function dayBefore(back: number) {
  const [y, m, d] = tbilisiDate().split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - back)).toISOString().slice(0, 10);
}

/**
 * Reads the archive of every day a vacancy of this board can still be public for (an undated
 * advertisement is shown for 30 days) and nominates what those archives no longer show. About
 * thirty list pages, once a day, under the source's usual request gap; no detail request.
 * A day whose archive fails or lists nothing is left out, so it nominates nothing.
 */
export async function sweepDayArchives(source: SourceId, deadline: number) {
  const result = { days: 0, listed: 0, nominated: 0, skipped: true };
  if (!archiveSources.includes(source)) return result;
  const due = (
    await db().query<{ due: boolean }>(
      `SELECT removal_swept_at IS NULL OR removal_swept_at < now()-interval '${SWEEP_EVERY_HOURS} hours' due
       FROM sources WHERE id=$1`,
      [source],
    )
  ).rows[0]?.due;
  if (!due) return result;
  result.skipped = false;
  // Only days from which something is still public here are worth a request.
  const wanted = new Set(
    (
      await db().query<{ day: string }>(
        `SELECT DISTINCT i.raw->>'datePosted' AS day FROM source_items i JOIN jobs j ON j.id=i.job_id
         WHERE i.source_id=$1 AND j.status IN ('published','pending') AND i.raw->>'datePosted' >= $2`,
        [source, dayBefore(undatedVacancyDays + 1)],
      )
    ).rows.map((row) => row.day),
  );
  const listed = new Set<string>();
  const days: string[] = [];
  let complete = true;
  for (let back = 0; back <= undatedVacancyDays + 1; back++) {
    const day = dayBefore(back);
    if (!wanted.has(day)) continue;
    // Leave room for the 25-second HTTP timeout; the rest waits for tomorrow's sweep.
    if (Date.now() + 30000 >= deadline) {
      complete = false;
      break;
    }
    try {
      const links = listLinks(source, await sourceFetch(source, joobDayArchive(day)));
      if (!links.length) continue;
      for (const link of links) listed.add(link.externalId);
      days.push(day);
    } catch {
      // Unread day: nothing from it is nominated.
    }
  }
  result.days = days.length;
  result.listed = listed.size;
  result.nominated = await markArchiveCandidates(source, [...listed], days);
  // A sweep cut short by the budget runs again on the next run instead of waiting a day.
  if (complete)
    await db().query('UPDATE sources SET removal_swept_at=now() WHERE id=$1', [
      source,
    ]);
  return result;
}
