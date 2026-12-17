import { db, transaction } from '../lib/server/db';
import { undatedVacancyDays } from '../lib/server/search-plan';

/* Removes vacancies that have ended, once it is certain they will not come back.

   Measured before choosing the windows (audit log, all time): of 93 vacancies archived because
   their deadline passed, none was published again; of 53 archived because the source answered
   404/410, one came back after 21 hours. A deadline is a fixed date, so a day is enough; a
   removal can be a page being edited, and the worker rechecks those for seven days, so it waits
   the seven days.

   An editor's own archive or rejection waits a month before it goes (the archive must not
   grow without end); JOBX submissions, invoices and application history are retained.

   The source item is retained after clearing its job link. Its ID and raw snapshot
   prevent the new-only worker from importing it again, even if a listing repeats it.

   The foreign keys to jobs have no ON DELETE rule, so the order below is not optional: clear
   every reference, then delete. One transaction per run, so a failure deletes nothing. */
const windows = {
  expired: '1 day',
  removed: '7 days',
  // Not verified for a week before it was archived; another week is enough.
  unverified: '14 days',
  // An editor's archive or rejection, kept a month in case it is wanted back.
  editor: '30 days',
} as const;
export const purgeBatchSize = 200;
/** Archiving only changes a status, so it may take more at once than deleting. */
const staleBatchSize = 500;

export type PurgeResult = {
  expired: number;
  removed: number;
  unverified: number;
  editor: number;
  /** Hand-managed vacancies past their deadline, moved to the archive. */
  archived: number;
  /** Hidden leftovers automation never reaches: undated and old, or from a switched-off source. */
  stale: number;
  applied: boolean;
};

/* Applications have an ON DELETE CASCADE foreign key: explicitly protect them
   too, including failed attempts. Cleanup must not erase delivery history.
   A vacancy owned by a company account is that company's history: it leaves
   the site when it ends but is never deleted. Only anonymous submissions'
   and scraped vacancies are removed. */
const keep = `NOT EXISTS (SELECT 1 FROM job_submissions s WHERE s.job_id=j.id)
    AND NOT EXISTS (SELECT 1 FROM job_invoices i WHERE i.job_id=j.id)
    AND NOT EXISTS (SELECT 1 FROM swipe_applications a WHERE a.job_id=j.id)
    AND NOT EXISTS (SELECT 1 FROM company_job_ownership o WHERE o.job_id=j.id)`;
const candidates = `SELECT id, CASE
    WHEN automation_managed AND NOT automation_paused AND automation_reason IN ('expired','removed','unverified') THEN automation_reason
    ELSE 'editor' END AS kind FROM jobs j
  WHERE status IN ('archived','rejected') AND ${keep} AND (
    (automation_managed AND NOT automation_paused AND status='archived' AND (
      (automation_reason='expired' AND updated_at < now() - interval '${windows.expired}') OR
      (automation_reason='removed' AND updated_at < now() - interval '${windows.removed}') OR
      (automation_reason='unverified' AND updated_at < now() - interval '${windows.unverified}'))) OR
    updated_at < now() - interval '${windows.editor}')`;
/* A hand-managed vacancy is outside automation, so nothing archived it when its
   deadline passed: it sat "published" in the admin, hidden from the site. */
const expiredManual = `FROM jobs j WHERE status IN ('published','pending') AND automation_paused
    AND COALESCE(draft->>'deadline','')<>''
    AND draft->>'deadline' < to_char(now() AT TIME ZONE 'Asia/Tbilisi','YYYY-MM-DD')
    AND ${keep}`;
/* Two kinds stayed "published" for ever while the site no longer showed them (4,020 and 332
   on 2026-12-17): ads with no deadline older than the public window, and ads past their
   deadline whose source is switched off, which automation therefore never visits. They are
   archived as 'stale' and leave with the editor's 30 days. A board that confirms its undated
   roles on every run (mushebi) is live, not stale; JOBX's own vacancies are never touched. */
const tbilisiDay = `to_char(now() AT TIME ZONE 'Asia/Tbilisi','YYYY-MM-DD')`;
const deadlineOf = `COALESCE(j.published->>'deadline','')`;
const staleLeftovers = `FROM jobs j WHERE j.status='published' AND j.published IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM job_submissions s WHERE s.job_id=j.id)
    AND NOT EXISTS (SELECT 1 FROM job_invoices i WHERE i.job_id=j.id)
    AND NOT EXISTS (SELECT 1 FROM company_job_ownership o WHERE o.job_id=j.id)
    AND EXISTS (SELECT 1 FROM source_items si WHERE si.job_id=j.id)
    AND NOT EXISTS (SELECT 1 FROM source_items si WHERE si.job_id=j.id AND si.source_id='jobx')
    AND ((${deadlineOf}=''
        AND COALESCE(NULLIF(j.published->>'datePosted',''),to_char(j.created_at AT TIME ZONE 'Asia/Tbilisi','YYYY-MM-DD'))
          < to_char((now() AT TIME ZONE 'Asia/Tbilisi')::date-${undatedVacancyDays},'YYYY-MM-DD')
        AND NOT EXISTS (SELECT 1 FROM source_items si WHERE si.job_id=j.id AND si.error IS NULL
          AND si.last_verified_at > now() - interval '7 days'))
      OR (${deadlineOf}<>'' AND ${deadlineOf} < ${tbilisiDay}
        AND NOT EXISTS (SELECT 1 FROM source_items si JOIN sources src ON src.id=si.source_id
          WHERE si.job_id=j.id AND src.enabled AND NOT src.retired)))`;
const count = (rows: { kind: string }[], kind: string) =>
  rows.filter((r) => r.kind === kind).length;

export async function purgeEnded({
  apply = false,
  batchSize = purgeBatchSize,
}: { apply?: boolean; batchSize?: number } = {}): Promise<PurgeResult> {
  if (
    !Number.isInteger(batchSize) ||
    batchSize < 1 ||
    batchSize > purgeBatchSize
  )
    throw new Error(`Purge batch size must be between 1 and ${purgeBatchSize}`);
  if (!apply) {
    const rows = (
      await db().query<{ kind: string; count: number }>(
        `SELECT kind,count(*)::int AS count FROM (${candidates}) eligible GROUP BY kind`,
      )
    ).rows;
    const total = (kind: string) =>
      rows.find((row) => row.kind === kind)?.count ?? 0;
    const archived = (
      await db().query(`SELECT count(*)::int n ${expiredManual}`)
    ).rows[0].n;
    const stale = (
      await db().query(`SELECT count(*)::int n ${staleLeftovers}`)
    ).rows[0].n;
    return {
      expired: total('expired'),
      removed: total('removed'),
      unverified: total('unverified'),
      editor: total('editor'),
      archived,
      stale,
      applied: false,
    };
  }
  return transaction(async (c) => {
    await c.query("SET LOCAL statement_timeout='15s'");
    await c.query("SET LOCAL lock_timeout='2s'");
    // Several scraper jobs run at once; only one of them purges, the rest skip.
    const locked = (
      await c.query('SELECT pg_try_advisory_xact_lock(917410) ok')
    ).rows[0].ok;
    if (!locked)
      return {
        expired: 0,
        removed: 0,
        unverified: 0,
        editor: 0,
        archived: 0,
        stale: 0,
        applied: false,
      };
    const archived = (
      await c.query(
        `UPDATE jobs SET status='archived',automation_reason='expired',needs_review=false,
          published=NULL,version=version+1,updated_at=now()
         WHERE id IN (SELECT id ${expiredManual} ORDER BY updated_at,id LIMIT $1 FOR UPDATE OF j SKIP LOCKED)`,
        [batchSize],
      )
    ).rowCount;
    const stale = (
      await c.query(
        `WITH gone AS (
           UPDATE jobs SET status='archived',automation_reason='stale',needs_review=false,
             published=NULL,version=version+1,updated_at=now()
           WHERE id IN (SELECT j.id ${staleLeftovers} ORDER BY j.created_at,j.id LIMIT $1 FOR UPDATE OF j SKIP LOCKED)
           RETURNING id)
         INSERT INTO audit_log(job_id,action,actor,before_data,after_data)
         SELECT id,'automation.archived','automation','{"status":"published"}'::jsonb,
           '{"status":"archived","reason":"stale"}'::jsonb FROM gone`,
        [staleBatchSize],
      )
    ).rowCount;
    // Oldest eligible records first; keep each transaction small and leave
    // anything being edited to the next pass. The dry run still reports all.
    const lockedRows = (
      await c.query(
        candidates +
          ' ORDER BY updated_at,id LIMIT $1 FOR UPDATE OF j SKIP LOCKED',
        [batchSize],
      )
    ).rows;
    // Use a new snapshot after acquiring the job locks. A submission/invoice/
    // application that committed just before those locks must still protect it.
    const protectedCheck = lockedRows.length
      ? (
          await c.query(
            `SELECT j.id FROM jobs j WHERE j.id=ANY($1::uuid[]) AND ${keep}`,
            [lockedRows.map((r) => r.id)],
          )
        ).rows
      : [];
    const deletable = new Set(protectedCheck.map((r) => r.id));
    const rows = lockedRows.filter((r) => deletable.has(r.id));
    const ids = rows.map((r) => r.id);
    if (ids.length) {
      await c.query(
        'UPDATE jobs SET merged_into=NULL WHERE merged_into = ANY($1)',
        [ids],
      );
      await c.query(
        'UPDATE source_items SET job_id=NULL WHERE job_id = ANY($1)',
        [ids],
      );
      await c.query('DELETE FROM audit_log WHERE job_id = ANY($1)', [ids]);
      await c.query('DELETE FROM jobs WHERE id = ANY($1)', [ids]);
    }
    return {
      expired: count(rows, 'expired'),
      removed: count(rows, 'removed'),
      unverified: count(rows, 'unverified'),
      editor: count(rows, 'editor'),
      archived: archived ?? 0,
      stale: stale ?? 0,
      applied: true,
    };
  });
}
