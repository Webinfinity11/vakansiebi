import { db } from './db';
import { filteredEmptyMark } from '../analytics-actions';
import { analyticsComparison } from './analytics-comparison';
import type { AnalyticsComparison } from '../analytics-comparison';

/* Usage counts store a kind, a value and a time, without an IP address, cookie, session or
   user agent. Filtering obvious contacts from searches reduces their storage but does not
   guarantee anonymity: names and other identifying text can still pass. The route's rate
   limiter separately keeps address-based keys in memory and periodically removes expired ones. */
export const eventKinds = [
  'search',
  'search_empty',
  'view',
  'outbound',
  'filter',
  'save',
  'saved_search',
  'application',
  /* What a reader does with a vacancy beyond reading it, by vacancy id. */
  'call',
  'cv',
  'email',
  'apply',
  /* How far an employer got in the posting form, by step name. */
  'post',
  /* How far a reader got in the CV builder, by step name. */
  'resume',
  /* Which public control was used or which error was met, by code name. */
  'action',
  /* A blog article read, by slug. */
  'blog',
] as const;
export type EventKind = (typeof eventKinds)[number];

const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const email = /[^\s@]+@[^\s@]+\.[^\s@]+/;
// Seven or more digits, including separated phone numbers and unseparated 11+ digit numbers.
const phoneLike = /\d(?:[ ()+.-]*\d){6}/;

/* Returns the value as it will be stored, or null when the event should not be recorded.
   A search is folded to lower case with its spacing collapsed, so "Მოლარე " and "მოლარე" count
   as one; a view or an outbound click must name a real vacancy id. Anything else is refused
   rather than trimmed into something the reader never typed. */
export function normalizeEvent(
  kind: unknown,
  value: unknown,
): {
  kind: EventKind;
  value: string;
} | null {
  if (typeof kind !== 'string' || !eventKinds.includes(kind as EventKind))
    return null;
  if (typeof value !== 'string') return null;
  if (
    kind === 'view' ||
    kind === 'outbound' ||
    kind === 'save' ||
    kind === 'call' ||
    kind === 'cv' ||
    kind === 'email' ||
    kind === 'apply'
  )
    return uuid.test(value) ? { kind, value: value.toLowerCase() } : null;
  if (kind === 'blog')
    return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 80
      ? { kind, value }
      : null;
  // Which filter was used, which stage was chosen, how far the posting form got:
  // a short code name, never reader text.
  if (
    kind === 'filter' ||
    kind === 'application' ||
    kind === 'saved_search' ||
    kind === 'post' ||
    kind === 'resume' ||
    kind === 'action'
  )
    return /^[a-zA-Z_]{2,24}$/.test(value) ? { kind, value } : null;
  const query = value
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  if (query.length < 2 || query.length > 80) return null;
  if (email.test(query) || phoneLike.test(query)) return null;
  return { kind: kind as EventKind, value: query };
}

export async function recordEvent(kind: EventKind, value: string) {
  await db().query('INSERT INTO analytics_events(kind,value) VALUES($1,$2)', [
    kind,
    value,
  ]);
}

export type Ranked = {
  value: string;
  count: number;
  title?: string;
  company?: string;
};
/** One point of the activity curve: the bucket's start, in Tbilisi time. */
export type ActivityPoint = {
  bucket: string;
  search: number;
  view: number;
  outbound: number;
  /** A call button pressed. */
  call: number;
  /** An e-mail button pressed: sending a CV or writing to the employer. */
  mail: number;
  /** The employer's own application page opened. */
  apply: number;
};
export type AnalyticsSummary = {
  comparison?: AnalyticsComparison;
  swipe?: SwipeSummary;
  days: number;
  period?: 'today' | 'yesterday';
  /** How wide one point of the curve is; a day of activity is read by the hour. */
  unit: 'hour' | 'day' | 'week';
  from: string;
  to: string;
  totals: Record<EventKind, number>;
  activity: ActivityPoint[];
  /** How far the posting form got, by step name. */
  steps: Ranked[];
  /** How far the CV builder got, by step name. */
  resume: Ranked[];
  resumeStorage?: { active: number; created: number; updated: number };
  /** Submissions received by the server, not client-side form clicks. */
  receivedPosts?: number;
  /** Public controls used and errors met, by code name; every code, not a top list. */
  actions: Ranked[];
  searches: Ranked[];
  filters: Ranked[];
  searchPerformance: {
    value: string;
    searches: number;
    empty: number;
    /** Of the empty ones, how many found nothing only because filters narrowed them. */
    filtered: number;
  }[];
  emptySearches: Ranked[];
  views: Ranked[];
  outbound: Ranked[];
};
/* A window of one day is read hour by hour; a year, week by week. Everything in
   between is a day, which is also the grain the rollup keeps, so a long window
   still adds up the same events. */
const grainOf = (days: number): AnalyticsSummary['unit'] =>
  days <= 1 ? 'hour' : days > 180 ? 'week' : 'day';

/* Raw events cover the last 30 days and daily totals cover what is older, so a window reads
   both and adds them. The two never overlap: the rollup moves an event from one table to the
   other inside a single statement, so no upper bound on the daily side is needed and a boundary
   day cannot fall between them. A vacancy row is matched for its title where it still exists; a deleted
   vacancy keeps its count and simply has no title. */
export async function analyticsSummary(
  period: number | 'today' | 'yesterday' = 30,
  top = 20,
): Promise<AnalyticsSummary> {
  const days = typeof period === 'number' ? period : 1;
  // Every window starts at Tbilisi midnight and includes today (except yesterday).
  // This agrees with posting analytics and avoids partially including a rolled-up day.
  // Resolve both edges once so queries cannot cross into different days mid-report.
  const midnight = `date_trunc('day',instant AT TIME ZONE 'Asia/Tbilisi') AT TIME ZONE 'Asia/Tbilisi'`;
  const since =
    period === 'today'
      ? midnight
      : period === 'yesterday'
        ? `(${midnight}) - interval '1 day'`
        : `(${midnight}) - ((days - 1) * interval '1 day')`;
  const until = period === 'yesterday' ? midnight : 'instant';
  const bounds = (
    await db().query(
      `SELECT starts_at::text AS from_instant,ends_at::text AS to_instant,
       to_char(starts_at AT TIME ZONE 'Asia/Tbilisi','YYYY-MM-DD"T"HH24:MI') AS local_from,
       to_char(ends_at AT TIME ZONE 'Asia/Tbilisi','YYYY-MM-DD"T"HH24:MI') AS local_to
       FROM (SELECT ${since} AS starts_at,${until} AS ends_at
         FROM (SELECT now() AS instant,$1::int AS days) clock) edges`,
      [days],
    )
  ).rows[0];
  // Keep PostgreSQL's microseconds; converting through JS Date would round away
  // events recorded in the report's final millisecond.
  const params = [bounds.from_instant, bounds.to_instant];
  const rawRange = `created_at >= $1::timestamptz AND created_at < $2::timestamptz`;
  const dailyRange = `day >= ($1::timestamptz AT TIME ZONE 'Asia/Tbilisi')::date
    AND (day::timestamp AT TIME ZONE 'Asia/Tbilisi') < $2::timestamptz`;
  const counted = `(SELECT kind, value, count(*)::int n FROM analytics_events WHERE ${rawRange} GROUP BY 1,2
     UNION ALL
     SELECT kind, value, sum(count)::int n FROM analytics_daily WHERE ${dailyRange} GROUP BY 1,2)`;
  const totals = (
    await db().query(
      `SELECT kind, sum(n)::int n FROM ${counted} c GROUP BY 1`,
      params,
    )
  ).rows;
  // Rank all event kinds in one scan, rather than rescanning both tables for
  // every card. Join job titles only for the bounded list of ranked records.
  // Funnels need every step, so post and resume are not limited to the top 20.
  const rankings = (
    await db().query(
      `WITH counted AS (SELECT kind,value,sum(n)::int count FROM ${counted} c GROUP BY kind,value),
      ranked AS (SELECT *,row_number() OVER (PARTITION BY kind ORDER BY count DESC,value) position FROM counted)
     SELECT r.kind,r.value,r.count,j.published->>'title' title,j.published->>'company' company
     FROM ranked r LEFT JOIN jobs j ON r.kind IN ('view','outbound') AND j.id::text=r.value
     WHERE (r.position<=$3 OR r.kind IN ('post','resume','action')) ORDER BY r.kind,r.position`,
      [...params, top],
    )
  ).rows;
  const ranked = (kind: EventKind): Ranked[] =>
    rankings
      .filter((r) => r.kind === kind)
      .map((r) => ({
        value: r.value,
        count: r.count,
        ...(r.title ? { title: r.title, company: r.company || '' } : {}),
      }));
  const searchPerformance = (
    await db().query(
      /* An empty search that only filters narrowed carries the mark; it is folded
         into its word, and the words that find nothing even unfiltered lead. */
      `SELECT * FROM (SELECT CASE WHEN right(value,length($4))=$4 THEN left(value,length(value)-length($4)) ELSE value END AS value,
      COALESCE(sum(n) FILTER (WHERE kind='search'),0)::int searches,
      COALESCE(sum(n) FILTER (WHERE kind='search_empty'),0)::int empty,
      COALESCE(sum(n) FILTER (WHERE kind='search_empty' AND right(value,length($4))=$4),0)::int filtered
     FROM ${counted} c WHERE kind IN ('search','search_empty') GROUP BY 1) words
     ORDER BY empty-filtered DESC,empty DESC,searches DESC,value LIMIT $3`,
      [...params, top, filteredEmptyMark],
    )
  ).rows;
  const byKind = Object.fromEntries(eventKinds.map((k) => [k, 0])) as Record<
    EventKind,
    number
  >;
  for (const row of totals) byKind[row.kind as EventKind] = row.n;
  /* The curve keeps its empty buckets: a quiet Sunday is a reading, and a line
     that skips it would draw the week shorter than it was. The grain is chosen
     here, never taken from the request, so it can be written into the statement. */
  const unit = grainOf(days);
  const step = { hour: '1 hour', day: '1 day', week: '1 week' }[unit];
  const counts = `(SELECT date_trunc('${unit}',created_at AT TIME ZONE 'Asia/Tbilisi') AS bucket,kind,count(*)::int n
       FROM analytics_events WHERE ${rawRange} GROUP BY 1,2
     UNION ALL
     SELECT date_trunc('${unit}',day::timestamp),kind,sum(count)::int
       FROM analytics_daily WHERE ${dailyRange} GROUP BY 1,2)`;
  const activity = (
    await db().query(
      `WITH edge AS (SELECT date_trunc('${unit}',($2::timestamptz - interval '1 microsecond') AT TIME ZONE 'Asia/Tbilisi') AS last_bucket),
         buckets AS (SELECT generate_series(
           date_trunc('${unit}',$1::timestamptz AT TIME ZONE 'Asia/Tbilisi'),
           (SELECT last_bucket FROM edge), interval '${step}') AS bucket)
       SELECT to_char(b.bucket,'YYYY-MM-DD"T"HH24:MI') AS bucket,
         COALESCE(sum(c.n) FILTER (WHERE c.kind='search'),0)::int AS search,
         COALESCE(sum(c.n) FILTER (WHERE c.kind='view'),0)::int AS view,
         COALESCE(sum(c.n) FILTER (WHERE c.kind='outbound'),0)::int AS outbound,
         COALESCE(sum(c.n) FILTER (WHERE c.kind='call'),0)::int AS call,
         COALESCE(sum(c.n) FILTER (WHERE c.kind IN ('cv','email')),0)::int AS mail,
         COALESCE(sum(c.n) FILTER (WHERE c.kind='apply'),0)::int AS apply
       FROM buckets b LEFT JOIN ${counts} c ON c.bucket=b.bucket
       GROUP BY b.bucket ORDER BY b.bucket`,
      params,
    )
  ).rows as ActivityPoint[];
  const resumeStorage = (
    await db().query(
      `SELECT count(*) FILTER(WHERE expires_at>now())::int active,
       count(*) FILTER(WHERE created_at >= $1::timestamptz AND created_at < $2::timestamptz)::int created,
       count(*) FILTER(WHERE updated_at >= $1::timestamptz AND updated_at < $2::timestamptz)::int updated FROM resumes`,
      params,
    )
  ).rows[0] as { active: number; created: number; updated: number };
  const receivedPosts = (
    await db().query(
      `SELECT count(*)::int count FROM job_submissions
       WHERE NOT is_test AND created_at >= $1::timestamptz AND created_at < $2::timestamptz`,
      params,
    )
  ).rows[0].count as number;
  return {
    days,
    ...(typeof period === 'string' ? { period } : {}),
    unit,
    from: bounds.local_from,
    to: bounds.local_to,
    totals: byKind,
    activity,
    filters: ranked('filter'),
    searchPerformance,
    steps: ranked('post'),
    resume: ranked('resume'),
    resumeStorage,
    receivedPosts,
    comparison: await analyticsComparison(params, period),
    swipe: await swipeSummary(params, ranked('action')),
    actions: ranked('action'),
    searches: ranked('search'),
    emptySearches: ranked('search_empty'),
    views: ranked('view'),
    outbound: ranked('outbound'),
  };
}

/* Folds raw events older than 30 days into daily totals and deletes them, in one transaction
   so an event is never both counted in a total and still present, nor lost from both. */
export async function rollupAnalytics(client: {
  query: (sql: string) => Promise<{ rowCount: number | null }>;
}) {
  const folded = await client.query(
    `WITH old AS (DELETE FROM analytics_events WHERE created_at < now() - interval '30 days' RETURNING kind, value, created_at)
     INSERT INTO analytics_daily(day, kind, value, count)
     SELECT (created_at AT TIME ZONE 'Asia/Tbilisi')::date, kind, value, count(*) FROM old GROUP BY 1,2,3
     ON CONFLICT (day, kind, value) DO UPDATE SET count = analytics_daily.count + excluded.count`,
  );
  return folded.rowCount ?? 0;
}

export type SwipeSummary = {
  opens: number;
  skips: number;
  sends: number;
  candidates: number;
  failed: number;
  upload: number;
  jobx: number;
  latest: {
    id: string;
    jobId: string;
    title: string;
    recipient: string;
    sentAt: string;
    name: string;
    email: string;
    phone: string;
    cvKind: 'upload' | 'jobx';
    hasFile: boolean;
    resumeId: string | null;
  }[];
};
// Events stay anonymous; candidate counts use only the existing application records.
// Successful deliveries use sent_at; failed attempts use created_at.
export async function swipeSummary(
  params: string[],
  actions: Ranked[],
): Promise<SwipeSummary> {
  const counts = (
    await db().query(
      `SELECT
    count(*) FILTER (WHERE status='sent')::int sends,
    count(DISTINCT candidate_key) FILTER (WHERE status='sent')::int candidates,
    count(*) FILTER (WHERE status='failed')::int failed,
    count(*) FILTER (WHERE status='sent' AND cv_kind='upload')::int upload,
    count(*) FILTER (WHERE status='sent' AND cv_kind='jobx')::int jobx
    FROM swipe_applications
    WHERE (CASE WHEN status='sent' THEN sent_at ELSE created_at END) >= $1::timestamptz
      AND (CASE WHEN status='sent' THEN sent_at ELSE created_at END) < $2::timestamptz`,
      params,
    )
  ).rows[0];
  const latest = (
    await db().query(
      `SELECT a.id, a.job_id "jobId", a.sent_at "sentAt", a.recipient,
    a.candidate_name name, a.candidate_email email, a.candidate_phone phone,
    a.cv_kind "cvKind", a.cv_file IS NOT NULL "hasFile", r.id "resumeId",
    COALESCE(j.published->>'title',j.draft->>'title','ვაკანსია') title
    FROM swipe_applications a JOIN jobs j ON j.id=a.job_id
    LEFT JOIN resumes r ON r.id=a.resume_id AND r.expires_at>now()
    WHERE a.status='sent' AND a.sent_at >= $1::timestamptz AND a.sent_at < $2::timestamptz
    ORDER BY a.sent_at DESC,a.id DESC LIMIT 20`,
      params,
    )
  ).rows;
  return {
    ...counts,
    opens: actions.find((a) => a.value === 'swipe_open')?.count ?? 0,
    skips: actions.find((a) => a.value === 'swipe_skip')?.count ?? 0,
    latest,
  };
}
