import 'dotenv/config';
import { db, transaction } from '../lib/server/db';
import { enqueueIndexingNotifications } from '../lib/server/indexing-queue';
import { indexingTransition, publishIndexingNotifications } from '../lib/server/google-indexing';
import type { SourceId, Vacancy } from '../lib/types';
import { vacancySchema } from '../lib/vacancy-schema';
import { UnavailableVacancy } from '../worker/adapters';
import { UnpublishableVacancy } from '../worker/adapters/module';
import { withFormattedText } from '../worker/enrich';
import { audit, hashVacancy } from '../worker/importer';
import { completeDescription, requireOwnText } from '../worker/linked-description';
import { isTextElsewhere } from '../lib/vacancy-text-format';

/**
 * One-off: live imported vacancies whose text is only "see the link" get the employer's text,
 * or leave the site when that page is closed or cannot be read. Prints a plan; --apply writes.
 */
const apply = process.argv.includes('--apply');
const source = process.argv.find((a) => a.startsWith('--source='))?.split('=')[1] ?? null;
const limit = Number(process.argv.find((a) => a.startsWith('--limit='))?.split('=')[1]) || 1000;
const minutes = Number(process.argv.find((a) => a.startsWith('--minutes='))?.split('=')[1]) || 10;
const deadline = Date.now() + minutes * 60_000;
type Row = { id: string; version: number; published: Vacancy; item_id: string; source_id: SourceId };
const totals = { completed: 0, closed: 0, refused: 0, retry: 0, changed: 0, left: 0 };

async function save(row: Row, next: Vacancy | null, reason: string | null) {
  const events = await transaction(async (c) => {
    const job = (await c.query(
      "SELECT status,published FROM jobs WHERE id=$1 AND version=$2 AND status='published' FOR UPDATE", [row.id, row.version],
    )).rows[0];
    if (!job) return null; // Somebody edited it meanwhile; their version stands.
    if (next)
      await c.query('UPDATE source_items SET raw=$2,content_hash=$3 WHERE id=$1', [row.item_id, next, hashVacancy(next)]);
    else
      await c.query('UPDATE source_items SET error=$2 WHERE id=$1', [
        row.item_id, reason === 'removed' ? 'Source vacancy unavailable' : 'Vacancy text is only on another page',
      ]);
    const status = next ? 'published' : 'archived';
    await c.query(
      `UPDATE jobs SET draft=COALESCE($2::jsonb,draft),published=$2::jsonb,status=$3,automation_reason=$4,
        needs_review=false,version=version+1,updated_at=now() WHERE id=$1`,
      [row.id, next, status, reason],
    );
    await audit(c, row.id, 'repair.' + (reason ?? 'text_completed'), 'maintenance',
      { status: job.status, published: job.published }, { status, published: next, reason });
    const transitions = indexingTransition(row.id, job, { status, published: next });
    await enqueueIndexingNotifications(transitions, c);
    return transitions;
  });
  if (!events) totals.changed++;
  else await publishIndexingNotifications(events);
}

try {
  const rows = (await db().query<Row>(
    `SELECT j.id,j.version,j.published,i.id item_id,i.source_id FROM jobs j
     JOIN source_items i ON i.job_id=j.id AND i.url=j.published->>'url'
     WHERE j.status='published' AND j.automation_managed AND NOT j.automation_paused
       AND ($1::text IS NULL OR i.source_id=$1) AND COALESCE(j.published->>'fullTextUrl','')=''
       AND j.published->>'description' ~* 'https?://' AND length(j.published->>'description')<1500
       AND NOT EXISTS (SELECT 1 FROM job_submissions s WHERE s.job_id=j.id)
       AND NOT EXISTS (SELECT 1 FROM company_job_ownership o WHERE o.job_id=j.id)
     ORDER BY j.published_at DESC`, [source],
  )).rows.filter((row) => isTextElsewhere(row.published.description)).slice(0, limit);
  console.log(JSON.stringify({ apply, found: rows.length }));
  // One queue per employer host: hosts run side by side, requests to one host stay spaced.
  const queues = new Map<string, Row[]>();
  for (const row of rows) {
    const host = new URL(row.published.description.match(/https?:\/\/[^\s<>"')]+/i)![0]).hostname;
    queues.set(host, [...(queues.get(host) ?? []), row]);
  }
  await Promise.all([...queues.values()].map(async (queue) => {
    for (const row of queue) {
      if (Date.now() > deadline) { totals.left++; continue; }
      let next: Vacancy | null = null;
      let reason: string | null = null;
      try {
        next = vacancySchema.parse(withFormattedText(requireOwnText(await completeDescription(row.published))));
        totals.completed++;
      } catch (error) {
        if (error instanceof UnavailableVacancy) { reason = 'removed'; totals.closed++; }
        else if (error instanceof UnpublishableVacancy) { reason = 'text_elsewhere'; totals.refused++; }
        else { totals.retry++; console.log(JSON.stringify({ retry: row.published.url, error: (error as Error).message.slice(0, 160) })); continue; }
      }
      if (apply) await save(row, next, reason);
    }
  }));
  console.log(JSON.stringify(totals));
} finally {
  await db().end();
}
