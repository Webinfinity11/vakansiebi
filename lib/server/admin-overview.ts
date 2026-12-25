import type { PlacementTier } from '../placement';
import type { HomePoint, HomeUnit } from '../admin-home';
import { db } from './db';
import { currentInvoiceOrder } from './billing';
import { submissionWaits } from './submission-queue';

export const overviewPeriods = [1, 7, 30] as const;
export type OverviewPeriod = (typeof overviewPeriods)[number];

/** An employer's vacancy as the admin's first page lists it: what was sent, by whom, and where
    it stands. Those waiting for a decision come first, the one that has waited longest on top. */
export type HomeSubmission = {
  id: string;
  title: string;
  company: string;
  logo: string;
  placement: PlacementTier | null;
  status: string;
  /** A change to a vacancy already on the site, not a new one. */
  edited: boolean;
  waits: boolean;
  since: string;
  /** Sent from a company account; otherwise from the public form without one. */
  registered: boolean;
  sender: string;
  phone: string;
  email: string;
  /** The state of its paid order, when it has one. */
  invoice: 'pending' | 'paid' | null;
};

/* The admin's first page, for the chosen window and the same stretch of time before it.

   A window is whole Tbilisi days ending now, today included, the way the analytics report
   counts them, so the two can be drawn on one chart: one day is read by the hour, a week or a
   month by the day. Everything is read from small tables or narrow indexes: new vacancies come
   from the scraper runs rather than a count over jobs, and archiving from a partial index on
   the audit log. Test submissions count nowhere. */
export async function adminOverview(days: OverviewPeriod) {
  const bounds = (
    await db().query(
      `SELECT starts_at::text AS from_instant, instant::text AS to_instant,
         to_char(starts_at AT TIME ZONE 'Asia/Tbilisi','YYYY-MM-DD"T"HH24:MI') AS local_from,
         to_char(instant AT TIME ZONE 'Asia/Tbilisi','YYYY-MM-DD"T"HH24:MI') AS local_to
       FROM (SELECT instant, (date_trunc('day', instant AT TIME ZONE 'Asia/Tbilisi') AT TIME ZONE 'Asia/Tbilisi')
           - ($1::int - 1) * interval '1 day' AS starts_at
         FROM (SELECT now() AS instant) clock) edges`,
      [days],
    )
  ).rows[0];
  // PostgreSQL's own text keeps the microseconds a JS Date would round away.
  const params = [bounds.from_instant, bounds.to_instant, days];
  const now = (column: string) =>
    `${column} >= $1::timestamptz AND ${column} < $2::timestamptz`;
  const before = (column: string) =>
    `${column} >= $1::timestamptz - $3::int * interval '1 day' AND ${column} < $2::timestamptz - $3::int * interval '1 day'`;
  const both = (column: string) =>
    `${column} >= $1::timestamptz - $3::int * interval '1 day' AND ${column} < $2::timestamptz`;
  const unit: HomeUnit = days === 1 ? 'hour' : 'day';
  const bucket = (column: string) =>
    `date_trunc('${unit}', ${column} AT TIME ZONE 'Asia/Tbilisi')`;
  const [imported, archived, submissions, revenue, series, recent] =
    await Promise.all([
      db().query(
        `SELECT
           coalesce(sum(imported) FILTER (WHERE ${now('finished_at')}), 0)::int now,
           coalesce(sum(imported) FILTER (WHERE ${before('finished_at')}), 0)::int before
         FROM source_runs WHERE ${both('finished_at')}`,
        params,
      ),
      db().query(
        `SELECT
           count(*) FILTER (WHERE ${now('created_at')})::int now,
           count(*) FILTER (WHERE ${before('created_at')})::int before,
           count(*) FILTER (WHERE ${now('created_at')} AND after_data->>'reason' = 'expired')::int expired,
           count(*) FILTER (WHERE ${now('created_at')} AND after_data->>'reason' = 'removed')::int removed
         FROM audit_log
         WHERE action = 'automation.archived' AND ${both('created_at')}
           AND after_data->>'reason' IS DISTINCT FROM 'stale'`,
        params,
      ),
      db().query(
        `SELECT
           count(*) FILTER (WHERE ${now('s.created_at')})::int now,
           count(*) FILTER (WHERE ${before('s.created_at')})::int before,
           count(*) FILTER (WHERE ${submissionWaits('j')})::int waiting
         FROM job_submissions s JOIN jobs j ON j.id = s.job_id
         WHERE NOT s.is_test`,
        params,
      ),
      db().query(
        `SELECT
           coalesce(sum(i.amount_gel) FILTER (WHERE ${now('i.paid_at')}), 0)::int now,
           coalesce(sum(i.amount_gel) FILTER (WHERE ${before('i.paid_at')}), 0)::int before,
           coalesce(sum(i.amount_gel) FILTER (WHERE i.status = 'pending'), 0)::int awaiting
         FROM job_invoices i
         WHERE i.status IN ('paid', 'pending')
           AND NOT EXISTS (SELECT 1 FROM job_submissions s WHERE s.job_id = i.job_id AND s.is_test)`,
        params,
      ),
      /* The curve keeps its empty buckets: a quiet night is a reading, and a line that skips
         it would draw the day shorter than it was. */
      db().query(
        `WITH buckets AS (SELECT generate_series(
             ${bucket('$1::timestamptz')},
             ${bucket(`($2::timestamptz - interval '1 microsecond')`)},
             interval '1 ${unit}') AS bucket),
           counted AS (
             SELECT ${bucket('finished_at')} AS bucket, 'imported' AS kind, sum(imported)::int n
               FROM source_runs WHERE ${now('finished_at')} GROUP BY 1
             UNION ALL
             SELECT ${bucket('s.created_at')}, 'submissions', count(*)::int
               FROM job_submissions s WHERE NOT s.is_test AND ${now('s.created_at')} GROUP BY 1
             UNION ALL
             SELECT ${bucket('i.paid_at')}, 'revenue', sum(i.amount_gel)::int
               FROM job_invoices i WHERE i.status = 'paid' AND ${now('i.paid_at')}
                 AND NOT EXISTS (SELECT 1 FROM job_submissions s WHERE s.job_id = i.job_id AND s.is_test)
               GROUP BY 1)
         SELECT to_char(b.bucket,'YYYY-MM-DD"T"HH24:MI') AS bucket,
           coalesce(sum(c.n) FILTER (WHERE c.kind = 'imported'), 0)::int AS imported,
           coalesce(sum(c.n) FILTER (WHERE c.kind = 'submissions'), 0)::int AS submissions,
           coalesce(sum(c.n) FILTER (WHERE c.kind = 'revenue'), 0)::int AS revenue
         FROM buckets b LEFT JOIN counted c ON c.bucket = b.bucket
         GROUP BY b.bucket ORDER BY b.bucket`,
        params.slice(0, 2),
      ),
      /* Who sent it: the company account's representative, or the address the public form
         asked for. The window does not apply: what waits is shown however old it is. */
      db().query(
        `SELECT * FROM (
           SELECT j.id, coalesce(j.draft->>'title','') title, coalesce(j.draft->>'company','') company,
             coalesce(nullif(j.draft->>'logoUrl',''), p.logo_url, '') logo,
             s.requested_placement placement, j.status,
             (j.status='published' AND j.needs_review) edited,
             ${submissionWaits('j')} waits,
             CASE WHEN j.status='published' AND j.needs_review THEN j.updated_at ELSE s.created_at END AS since,
             s.created_at AS sent,
             o.company_key IS NOT NULL registered,
             coalesce(a.representative_name,'') sender, coalesce(a.phone,'') phone,
             coalesce(a.email, s.notification_email, '') email,
             (SELECT i.status FROM job_invoices i
               WHERE i.job_id = j.id AND i.status IN ('pending','paid') ${currentInvoiceOrder('i')}) invoice
           FROM job_submissions s JOIN jobs j ON j.id = s.job_id
           LEFT JOIN company_job_ownership o ON o.job_id = j.id
           LEFT JOIN company_profiles p ON p.company_key = o.company_key
           LEFT JOIN LATERAL (
             SELECT c.representative_name, c.phone, c.email FROM company_accounts c
             WHERE c.company_key = o.company_key AND c.enabled
             ORDER BY (c.role = 'owner') DESC, c.created_at LIMIT 1) a ON true
           WHERE NOT s.is_test) q
         ORDER BY waits DESC, CASE WHEN waits THEN since END, sent DESC LIMIT 8`,
      ),
    ]);
  return {
    days,
    unit,
    from: bounds.local_from as string,
    to: bounds.local_to as string,
    imported: imported.rows[0] as { now: number; before: number },
    archived: archived.rows[0] as {
      now: number;
      before: number;
      expired: number;
      removed: number;
    },
    submissions: submissions.rows[0] as {
      now: number;
      before: number;
      waiting: number;
    },
    revenue: revenue.rows[0] as {
      now: number;
      before: number;
      awaiting: number;
    },
    series: series.rows as Pick<
      HomePoint,
      'bucket' | 'imported' | 'submissions' | 'revenue'
    >[],
    recent: recent.rows.map(
      ({ sent: _sent, ...row }) => row,
    ) as HomeSubmission[],
  };
}
export type AdminOverview = Awaited<ReturnType<typeof adminOverview>>;
