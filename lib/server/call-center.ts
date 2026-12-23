import type { PaidPlacement } from '../placement';
import { gzipSync, gunzipSync } from 'node:zlib';
import { after } from 'next/server';
import type { PoolClient } from 'pg';
import { db, transaction } from './db';
import { ApiError } from './auth';
import {
  adminCallActor,
  hashCallPassword,
  newOperatorTempPassword,
} from './call-auth';
import { companyKey } from '../company-key';
import {
  directoryRows,
  EMAIL_PG_RE,
  PHONE_PG_RE,
  type DirectoryEmployer,
} from './employer-directory';
import {
  employerIdentity,
  personalName,
  employerKey,
  mergedIdentities,
} from '../employer-identity';
import {
  scoreSalesLead,
  extractContactsFromJob,
  isUsableLeadEmail,
  normalizeGeorgianPhone,
  TIER1_PAID_SOURCES,
  TIER2_PAID_SOURCES,
  SOURCE_LABELS,
  isPublicSectorEmployer,
  isSuppressedEmployer,
  isTestEmployer,
  type RawJobLeadFact,
} from '../sales-leads';
import { vacancyUrl } from '../seo';
import {
  callFirst,
  leadImportance,
  CLOSED_OUTCOMES,
  callEmailFiltersSchema,
  markEmailOutreachSchema,
  hasCallActivity,
  isLeadNewCallable,
  isFollowupDueTomorrow,
  leadMatchesDateFilter,
  leadMatchesPreset,
  leadMatchesTier,
  normalizePhoneKey,
  type CallLeadEntityType,
  type CallEmailFilters,
  buildCallEmailSegments,
  type CallEmailSegment,
  type AdminCallEmailsResponse,
  adminCreateOperatorSchema,
  adminUpdateOperatorSchema,
  adminResetPasswordSchema,
  adminReassignLeadSchema,
  adminUpdateSettingsSchema,
  claimCallLeadSchema,
  claimNextLeadSchema,
  saveCallWorkSchema,
  computeLeadPriority,
  computePhoneDuplicates,
  phoneQuery,
  isFollowupDueToday,
  isFollowupOverdue,
  isLeadWorkPending,
  offsetTbilisiDate,
  tbilisiDateString,
  type CallActor,
  type CallLeadEvent,
  type CallLeadItem,
  type CallLeadVacancy,
  type CallLeadWork,
  type CallOperatorPublic,
  type CallQueueResponse,
  type CallQueueSettings,
  type AdminCallsOverviewResponse,
  CALL_ACTIVITY_PAGE,
  callActivityFiltersSchema,
  activityOutcomes,
  type CallActivityEvent,
  type CallActivityKind,
  type CallActivityResponse,
  type CallOutcome,
  type PastEmployersResponse,
} from '../call-center';

// Explicit public projections keep password hashes and contact snapshots off responses.
const operatorColumns =
  'id,username,display_name,role,enabled,must_change_password,last_login_at,version,created_at';
const workColumns =
  'employer_key,assigned_operator_id,assigned_actor_label,assigned_is_admin,claimed_at,status,outcome,rejection_reason,attempt_count,no_answer_count,contact_name,contact_role,contact_email,extra_phone,next_step,followup_at,note,is_urgent,do_not_contact,last_call_at,email_outreach_sent_at,email_outreach_sent_by,email_outreach_count,version,updated_by,created_at,updated_at';
const timestampColumns = new Set([
  'created_at',
  'updated_at',
  'claimed_at',
  'followup_at',
  'last_call_at',
  'email_outreach_sent_at',
  'last_login_at',
  'last_activity_at',
]);
function camel<T>(row: Record<string, unknown>): T {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()),
      value instanceof Date
        ? value.toISOString()
        : typeof value === 'string' && timestampColumns.has(key)
          ? new Date(value).toISOString()
          : value,
    ]),
  ) as T;
}
const iso = (v: Date | string | null): string | null =>
  v ? new Date(v).toISOString() : null;
function ownedBy(work: CallLeadWork, actor: CallActor) {
  return actor.role === 'admin'
    ? work.assignedIsAdmin
    : !!actor.id && work.assignedOperatorId === actor.id;
}
function assigned(work: CallLeadWork) {
  return work.assignedIsAdmin || !!work.assignedOperatorId;
}
function checkVersion(actual: number, expected: number) {
  if (actual !== expected)
    throw new ApiError(
      'ჩანაწერი შეიცვალა. განაახლეთ მონაცემები და სცადეთ თავიდან.',
      409,
    );
}
function checkActor(actor: CallActor) {
  if (actor.mustChangePassword)
    throw new ApiError('შეცვალეთ დროებითი პაროლი.', 403);
}

type JobRow = {
  id: string;
  status: string;
  has_published: boolean;
  company: string;
  title: string;
  city: string;
  source: string;
  has_logo: boolean;
  deadline: string;
  date_posted: string;
  desc_emails: string[] | null;
  desc_phones: string[] | null;
  contact_facts: RawJobLeadFact[] | null;
  contact_links: string[] | null;
  published_at: Date;
  created_at: Date;
  source_ids: string[] | null;
  has_live_source: boolean | null;
  category: string;
};
type StoredLead = CallLeadWork & {
  companyNameSnapshot: string;
  phoneSnapshot: string;
  emailSnapshot: string;
  lastVacanciesSnapshot: CallLeadVacancy[];
};
async function withCallClient<T>(
  read: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await db().connect();
  try {
    return await read(client);
  } finally {
    client.release();
  }
}
type JobAnalyticsRow = {
  job_id: string;
  views_30d: number;
  actions_30d: number;
  views_total: number;
  actions_total: number;
};
/* Reading the text of every vacancy is by far the slowest part of building the list, and between
   two visits only a few of them change. The rows are kept in 256 parts (by the first two
   characters of the id) with a signature each, and only the parts that changed are read again. */
type JobRowsCache = {
  day: string;
  parts: Record<string, { sig: string; rows: JobRow[] }>;
  /** Views and clicks only order the list, so half an hour old is fresh enough. */
  analytics: { at: number; rows: JobAnalyticsRow[] } | null;
};
const ANALYTICS_MAX_AGE = 30 * 60_000;
let jobRowsCache: { key: string; cache: JobRowsCache } | null = null;
async function readJobRowsCache(today: string): Promise<JobRowsCache> {
  const key = `${process.env.DATABASE_URL ?? ''}|${today}`;
  if (jobRowsCache?.key === key) return jobRowsCache.cache;
  try {
    const { rows } = await db().query<{ payload: Buffer }>(
      "SELECT payload FROM call_center_catalog_cache WHERE cache_key='jobs_v1' AND tbilisi_day=$1",
      [today],
    );
    if (rows[0]) {
      const cache = JSON.parse(
        gunzipSync(rows[0].payload).toString(),
      ) as JobRowsCache;
      if (cache.day === today && cache.parts) return cache;
    }
  } catch {
    /* Without the kept rows everything is read from the vacancies again. */
  }
  // A new day starts from nothing, so no stored row can outlive a day.
  return { day: today, parts: {}, analytics: null };
}
/** Packing a stored copy takes time the reader should not wait for, so it follows the answer. */
async function afterAnswer(work: () => Promise<void>) {
  try {
    after(work);
  } catch {
    await work(); // Outside a request (tests, scripts) there is no answer to follow.
  }
}
async function saveJobRowsCache(cache: JobRowsCache) {
  jobRowsCache = {
    key: `${process.env.DATABASE_URL ?? ''}|${cache.day}`,
    cache,
  };
  await afterAnswer(async () => {
    try {
      await db().query(
        `INSERT INTO call_center_catalog_cache(cache_key,watermark,tbilisi_day,payload) VALUES('jobs_v1','',$1,$2)
        ON CONFLICT(cache_key) DO UPDATE SET tbilisi_day=excluded.tbilisi_day,payload=excluded.payload,built_at=now()`,
        [cache.day, gzipSync(JSON.stringify(cache), { level: 3 })],
      );
    } catch {
      /* Cache writes are best effort. */
    }
  });
}
async function fetchBaseCatalog(today: string) {
  const kept = await readJobRowsCache(today);
  const keptAnalytics =
    kept.analytics && Date.now() - kept.analytics.at < ANALYTICS_MAX_AGE
      ? kept.analytics
      : null;
  const [jobParts, metadata] = await Promise.all([
    withCallClient(async (client) => {
      const signatures = await client.query<{ part: string; sig: string }>(
        `SELECT left(j.id::text,2) AS part,
          md5(string_agg(concat_ws('|',j.id,j.status,j.version,j.updated_at,j.published_at,s.state),',' ORDER BY j.id)) AS sig
        FROM jobs j LEFT JOIN (SELECT job_id,string_agg(DISTINCT source_id,'+' ORDER BY source_id)||bool_or(missing_since IS NULL)::text AS state
          FROM source_items WHERE job_id IS NOT NULL GROUP BY job_id) s ON s.job_id=j.id
        WHERE j.status IN ('published','archived') GROUP BY 1`,
      );
      const parts: JobRowsCache['parts'] = {};
      const changed: string[] = [];
      for (const { part, sig } of signatures.rows)
        if (kept.parts[part]?.sig === sig) parts[part] = kept.parts[part];
        else {
          parts[part] = { sig, rows: [] };
          changed.push(part);
        }
      if (!changed.length) return { parts, changed };
      const { rows } = await client.query<JobRow>(
        `
      SELECT j.id,j.status,(j.published IS NOT NULL) AS has_published,
        COALESCE(p.company,'') AS company, COALESCE(p.title,'') AS title,
        COALESCE(p.city,'') AS city, COALESCE(p.source,'') AS source,
        (btrim(COALESCE(p."logoUrl",'')) <> '') AS has_logo,
        COALESCE(p.deadline,'') AS deadline,
        CASE WHEN j.published IS NOT NULL THEN COALESCE(p."datePosted",'') ELSE '' END AS date_posted,
        COALESCE(p.category,'') AS category,j.created_at,
        COALESCE(j.published_at,j.created_at) AS published_at,s.source_ids,s.has_live_source,
        CASE WHEN p.description IS NOT NULL AND strpos(p.description,'@') > 0
          THEN ARRAY(SELECT m[1] FROM regexp_matches(p.description,$1,'gi') m) ELSE NULL END AS desc_emails,
        CASE WHEN p.description IS NOT NULL AND p.description ~ '[25][0-9]{2}'
          THEN ARRAY(SELECT m[1] FROM regexp_matches(p.description,$2,'g') m) ELSE NULL END AS desc_phones,
        CASE WHEN p.facts IS NOT NULL AND jsonb_typeof(p.facts)='array'
          THEN (SELECT jsonb_agg(f) FROM jsonb_array_elements(p.facts) f
            WHERE lower(COALESCE(f->>'label','')) ~ '(ელფოსტ|email|მეილ|ტელეფონ|phone|ნომერ)') ELSE NULL END AS contact_facts,
        CASE WHEN p."applicationLinks" IS NOT NULL AND jsonb_typeof(p."applicationLinks")='array'
          THEN (SELECT array_agg(l->>'href') FROM jsonb_array_elements(p."applicationLinks") l
            WHERE lower(COALESCE(l->>'href','')) ~ '^(mailto:|tel:)') ELSE NULL END AS contact_links
      FROM jobs j
      CROSS JOIN LATERAL jsonb_to_record(CASE WHEN j.published IS NULL THEN j.draft
        WHEN j.draft IS NULL OR (j.published ? 'description' AND j.published ? 'company') THEN j.published
        ELSE j.draft || j.published END) AS p(company text,title text,city text,source text,"logoUrl" text,
          deadline text,"datePosted" text,category text,description text,facts jsonb,"applicationLinks" jsonb)
      LEFT JOIN (SELECT job_id,array_agg(DISTINCT source_id) source_ids,
        bool_or(missing_since IS NULL) has_live_source FROM source_items
        WHERE job_id IS NOT NULL GROUP BY job_id) s ON s.job_id=j.id
      WHERE j.status IN ('published','archived') AND left(j.id::text,2)=ANY($3::text[])`,
        [EMAIL_PG_RE, PHONE_PG_RE, changed],
      );
      for (const row of rows) parts[row.id.slice(0, 2)].rows.push(row);
      return { parts, changed };
    }),
    withCallClient(async (client) => {
      const analytics = keptAnalytics ?? (await client
        .query<JobAnalyticsRow>(
          `
      WITH target_jobs AS MATERIALIZED (
        SELECT id::text AS job_id FROM jobs WHERE status IN ('published','archived')
      ), cutoff AS MATERIALIZED (
        SELECT COALESCE(min(first_ts)::date,current_date) AS first_event_day
        FROM (SELECT (SELECT min(created_at) FROM analytics_events WHERE kind=k) AS first_ts
          FROM unnest(ARRAY['view','apply','call','email','outbound','search','blog']) AS k) t
      ),
      recent AS (
        SELECT
          value AS job_id,
          count(*) FILTER (WHERE kind = 'view')::int AS views_30d,
          count(*) FILTER (WHERE kind IN ('apply', 'call', 'email', 'outbound'))::int AS actions_30d
        FROM analytics_events e INNER JOIN target_jobs t ON t.job_id=e.value
        WHERE kind IN ('view', 'apply', 'call', 'email', 'outbound')
        GROUP BY value
      ),
      older AS (
        SELECT
          d.value AS job_id,
          COALESCE(sum(d.count) FILTER (WHERE d.kind = 'view'), 0)::int AS views_old,
          COALESCE(sum(d.count) FILTER (WHERE d.kind IN ('apply', 'call', 'email', 'outbound')), 0)::int AS actions_old
        FROM analytics_daily d INNER JOIN target_jobs t ON t.job_id=d.value CROSS JOIN cutoff c
        WHERE d.day < c.first_event_day
          AND d.kind IN ('view', 'apply', 'call', 'email', 'outbound')
        GROUP BY d.value
      )
      SELECT
        COALESCE(r.job_id, o.job_id) AS job_id,
        COALESCE(r.views_30d, 0)::int AS views_30d,
        COALESCE(r.actions_30d, 0)::int AS actions_30d,
        (COALESCE(r.views_30d, 0) + COALESCE(o.views_old, 0))::int AS views_total,
        (COALESCE(r.actions_30d, 0) + COALESCE(o.actions_old, 0))::int AS actions_total
      FROM recent r
      FULL OUTER JOIN older o ON o.job_id = r.job_id
    `,
        )
        .catch((error: { code?: string }) => {
          if (error.code === '42P01') return { rows: [] };
          throw error;
        }));
      const decisions = await client.query<{ a: string; b: string }>(
        "SELECT a,b FROM employer_decisions WHERE decision='merge'",
      );
      const suppressions = await client.query<{
        email: string | null;
        company_names: string[] | null;
        company_keys: string[] | null;
      }>(
        'SELECT email,company_names,company_keys FROM employer_suppressions WHERE active',
      );
      const removals = await client.query<{
        sender: string | null;
        company_names: string[] | null;
      }>(
        "SELECT sender,company_names FROM employer_removal_requests WHERE COALESCE(status,'')<>'rejected'",
      );
      const swipes = await client.query<{
        job_id: string;
        sent_cvs: number;
        recipients: string[];
      }>(
        "SELECT job_id::text,count(*)::int sent_cvs,array_agg(DISTINCT recipient) recipients FROM swipe_applications WHERE status='sent' GROUP BY job_id",
      );
      const submissions = await client.query<{
        job_id: string;
        notification_email: string | null;
      }>(
        'SELECT job_id::text,notification_email FROM job_submissions WHERE NOT is_test',
      );
      const accounts = await client
        .query<{
          company_key: string;
          email: string;
          phone: string;
          name: string;
          verified: boolean;
        }>(
          "SELECT a.company_key,a.email,a.phone,COALESCE(p.name,'') name,COALESCE((to_jsonb(a)->>'email_verified')::boolean,true) verified FROM company_accounts a LEFT JOIN company_profiles p ON p.company_key=a.company_key WHERE a.enabled",
        )
        .catch((error: { code?: string }) => {
          if (error.code === '42P01') return { rows: [] };
          throw error;
        });
      const invoices = await client
        .query<{
          job_id: string;
          paid_count: number;
          pending_tier: PaidPlacement | null;
        }>(
          "SELECT job_id::text, (count(*) FILTER (WHERE status='paid'))::int AS paid_count, max(placement_tier) FILTER (WHERE status='pending') AS pending_tier FROM job_invoices WHERE status IN ('paid','pending') GROUP BY job_id",
        )
        .catch((error: { code?: string }) => {
          if (error.code === '42P01') return { rows: [] };
          throw error;
        });
      return {
        analytics,
        decisions,
        suppressions,
        removals,
        swipes,
        submissions,
        accounts,
        invoices,
      };
    }),
  ]);
  const {
    analytics,
    decisions,
    suppressions,
    removals,
    swipes,
    submissions,
    accounts,
    invoices,
  } = metadata;
  if (jobParts.changed.length || !keptAnalytics || Object.keys(kept.parts).length !== Object.keys(jobParts.parts).length)
    await saveJobRowsCache({
      day: today,
      parts: jobParts.parts,
      analytics: keptAnalytics ?? { at: Date.now(), rows: analytics.rows },
    });
  // One fixed order: the first vacancy names the employer, whichever part was read last.
  const jobRows = Object.values(jobParts.parts)
    .flatMap((part) => part.rows)
    .map((row) => ({ row, at: new Date(row.created_at).getTime() }))
    .sort((a, b) => a.at - b.at || a.row.id.localeCompare(b.row.id))
    .map(({ row }) => row);
  const root = mergedIdentities(decisions.rows.map((d) => [d.a, d.b] as const));
  const suppressedKeys = new Set<string>(),
    suppressedEmails = new Set<string>();
  const suppressedNames = new Set<string>();
  for (const row of [...suppressions.rows, ...removals.rows])
    for (const name of row.company_names ?? [])
      suppressedNames.add(name.trim().toLowerCase());
  for (const s of suppressions.rows) {
    if (s.email) suppressedEmails.add(s.email.toLowerCase().trim());
    for (const key of s.company_keys ?? [])
      suppressedKeys.add(key.toLowerCase().trim());
    for (const name of s.company_names ?? [])
      for (const key of [
        employerKey(name),
        companyKey(name),
        name.toLowerCase().trim(),
      ])
        suppressedKeys.add(key);
  }
  for (const r of removals.rows) {
    for (const match of (r.sender ?? '').matchAll(
      /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
    ))
      suppressedEmails.add(match[0].toLowerCase());
    for (const name of r.company_names ?? [])
      for (const key of [
        employerKey(name),
        companyKey(name),
        name.toLowerCase().trim(),
      ])
        suppressedKeys.add(key);
  }
  const swipeByJob = new Map(swipes.rows.map((r) => [r.job_id, r])),
    subByJob = new Map(submissions.rows.map((r) => [r.job_id, r]));
  const analyticsByJob = new Map(analytics.rows.map((r) => [r.job_id, r]));
  const invoicesByJob = new Map(
    invoices.rows.map((r) => [r.job_id, r]),
  );
  const items = [];
  for (const job of jobRows) {
    const data = job,
      company = (data.company ?? '').trim();
    const sources = [...(job.source_ids ?? [])];
    const source = (data.source ?? '').toLowerCase();
    const known: Record<string, string> = {
      'jobs.ge': 'jobs',
      'hr.gov.ge': 'hrgov',
      'hr.ge': 'hr',
      'ss.ge': 'ss',
      'awork.ge': 'awork',
      'myjobs.ge': 'myjobs',
      'joob.ge': 'joob',
      gancxadebebi: 'gancxadebebi',
      'dk.ge': 'dk',
      infobatumi: 'infobatumi',
      libertybank: 'liberty',
      mushebi: 'mushebi',
      worknet: 'worknet',
      jobx: 'jobx',
    };
    const mapped = Object.entries(known)
      .sort(([a], [b]) => b.length - a.length)
      .find(([name]) => source.includes(name))?.[1];
    if (mapped) sources.push(mapped);
    else if (
      [
        'jobs',
        'hrgov',
        'hr',
        'ss',
        'awork',
        'myjobs',
        'joob',
        'gancxadebebi',
        'dk',
        'infobatumi',
        'worknet',
        'liberty',
        'mushebi',
        'jobx',
      ].includes(source)
    )
      sources.push(source);
    if (subByJob.has(job.id)) sources.push('jobx');
    const swipe = swipeByJob.get(job.id),
      sub = subByJob.get(job.id);
    const contacts = extractContactsFromJob({
      description: [
        ...(job.desc_emails ?? []),
        ...(job.desc_phones ?? []),
      ].join(' '),
      facts: job.contact_facts,
      applicationLinks: (job.contact_links ?? []).map((href) => ({ href })),
      extraEmails: [...(swipe?.recipients ?? []), sub?.notification_email],
    });
    const hasLogo = job.has_logo;
    const soleProprietor =
      /(?:^|[^\p{L}\p{N}])ი\s?[/.]\s?მ\.?(?=[^\p{L}\p{N}]|$)/iu.test(company);
    const explicitIndividual =
      soleProprietor ||
      personalName(company, sources, hasLogo) ||
      /^(კერძო პირი|ფიზიკური პირი|კერძო დამსაქმებელი|private person)$/iu.test(
        company,
      );
    const identity = company
      ? employerIdentity(company, sources, hasLogo)
      : null;
    if (!identity && !contacts.phones.length && !contacts.emails.length)
      continue;
    const key = identity
      ? root(identity)
      : contacts.phones.length
        ? 'indiv:phone:' + normalizePhoneKey(contacts.phones[0])
        : 'indiv:email:' + contacts.emails[0].toLowerCase();
    const entityType: CallLeadEntityType = identity
      ? soleProprietor
        ? 'individual'
        : 'company'
      : explicitIndividual
        ? 'individual'
        : 'unknown';
    items.push({
      ...job,
      company,
      sources,
      contacts,
      key,
      entityType,
      publishedAtIso: iso(job.published_at),
      publishedAtMs: new Date(job.published_at).getTime(),
      sentCvs: swipe?.sent_cvs ?? 0,
      isDirectSubmission: subByJob.has(job.id),
      analyticsMetrics: analyticsByJob.get(job.id),
      paidInvoices: invoicesByJob.get(job.id)?.paid_count ?? 0,
      pendingTier: invoicesByJob.get(job.id)?.pending_tier ?? null,
    });
  }
  type Account = (typeof accounts.rows)[number];
  const accountsByKey = new Map<string, Account[]>(),
    accountsByName = new Map<string, Account[]>();
  const accountOrder = new Map<Account, number>();
  accounts.rows.forEach((account, index) => {
    accountOrder.set(account, index);
    accountsByKey.set(account.company_key, [
      ...(accountsByKey.get(account.company_key) ?? []),
      account,
    ]);
    if (account.name) {
      const key = employerKey(account.name);
      accountsByName.set(key, [...(accountsByName.get(key) ?? []), account]);
    }
  });
  return {
    items,
    suppressedKeys,
    suppressedEmails,
    suppressedNames,
    accountsByKey,
    accountsByName,
    accountOrder,
  };
}

async function fetchVacanciesByJobIds(jobIds: string[], today: string, client?: PoolClient) {
  const vacancies = new Map<string, CallLeadVacancy>();
  if (!jobIds.length) return vacancies;
  const result = await (client ?? db()).query(
    `SELECT j.id,j.status,j.published IS NOT NULL AS has_published,
    p.title,p.city,p.source,p.deadline,CASE WHEN j.published IS NOT NULL THEN p."datePosted" ELSE '' END AS date_posted,
    COALESCE(j.published_at,j.created_at) AS published_at,
    (SELECT bool_or(missing_since IS NULL) FROM source_items WHERE job_id=j.id) AS has_live_source
    FROM jobs j CROSS JOIN LATERAL jsonb_to_record(CASE WHEN j.published IS NULL THEN j.draft
      WHEN j.draft IS NULL OR (j.published ? 'description' AND j.published ? 'company') THEN j.published
      ELSE j.draft || j.published END) AS p(title text,city text,source text,deadline text,"datePosted" text)
    WHERE j.id = ANY($1::uuid[])`,
    [[...new Set(jobIds)]],
  );
  for (const row of result.rows) {
    const deadline = row.deadline ?? '',
      title = row.title ?? '';
    vacancies.set(row.id, {
      id: row.id,
      title,
      city: row.city ?? '',
      source: row.source ?? '',
      deadline,
      datePosted: /^\d{4}-\d{2}-\d{2}$/.test(row.date_posted)
        ? row.date_posted
        : '',
      publishedAt: iso(row.published_at),
      url: vacancyUrl({ id: row.id, title }),
      active:
        row.status === 'published' &&
        row.has_published &&
        (!deadline || deadline >= today) &&
        (row.has_live_source === null || row.has_live_source),
    });
  }
  return vacancies;
}

async function catalogWatermark() {
  return withCallClient(async (client) => {
    try {
      const combined = await client.query(`SELECT
      (SELECT jsonb_build_array(count(*) FILTER (WHERE status='published'),count(*) FILTER (WHERE status='archived'),max(updated_at),max(published_at),sum(version)) FROM jobs) AS jobs,
      (SELECT jsonb_build_array(count(*),count(*) FILTER (WHERE missing_since IS NULL),max(missing_since)) FROM source_items WHERE job_id IS NOT NULL) AS sources,
      (SELECT jsonb_build_array(count(*),max(decided_at)) FROM employer_decisions WHERE decision='merge') AS decisions,
      (SELECT jsonb_build_array(count(*),max(updated_at)) FROM employer_suppressions WHERE active) AS suppressions,
      (SELECT jsonb_build_array(count(*),max(processed_at),max(created_at)) FROM employer_removal_requests WHERE COALESCE(status,'')<>'rejected') AS removals,
      (SELECT jsonb_build_array(count(*),max(sent_at),max(created_at)) FROM swipe_applications WHERE status='sent') AS swipes,
      (SELECT jsonb_build_array(count(*),max(created_at)) FROM job_submissions WHERE NOT is_test) AS submissions,
      (SELECT jsonb_build_array(count(*) FILTER (WHERE status='paid'),max(paid_at),count(*) FILTER (WHERE status='pending'),max(created_at)) FROM job_invoices) AS invoices,
      (SELECT jsonb_build_array(count(*),max(updated_at)) FROM company_accounts WHERE enabled) AS accounts,
      (SELECT jsonb_build_array(count(*),max(updated_at)) FROM company_profiles) AS profiles`);
      return JSON.stringify(combined.rows[0]);
    } catch (error) {
      if ((error as { code?: string }).code !== '42P01') throw error;
    }
    const result = await client.query(`SELECT
      (SELECT jsonb_build_array(count(*) FILTER (WHERE status='published'),count(*) FILTER (WHERE status='archived'),max(updated_at),max(published_at),sum(version)) FROM jobs) AS jobs,
      (SELECT jsonb_build_array(count(*),count(*) FILTER (WHERE missing_since IS NULL),max(missing_since)) FROM source_items WHERE job_id IS NOT NULL) AS sources,
      (SELECT jsonb_build_array(count(*),max(decided_at)) FROM employer_decisions WHERE decision='merge') AS decisions,
      (SELECT jsonb_build_array(count(*),max(updated_at)) FROM employer_suppressions WHERE active) AS suppressions,
      (SELECT jsonb_build_array(count(*),max(processed_at),max(created_at)) FROM employer_removal_requests WHERE COALESCE(status,'')<>'rejected') AS removals,
      (SELECT jsonb_build_array(count(*),max(sent_at),max(created_at)) FROM swipe_applications WHERE status='sent') AS swipes,
      (SELECT jsonb_build_array(count(*),max(created_at)) FROM job_submissions WHERE NOT is_test) AS submissions`);
    const parts: unknown[] = [result.rows[0]];
    for (const sql of [
      "SELECT count(*) FILTER (WHERE status='paid') paid,max(paid_at),count(*) FILTER (WHERE status='pending') pending,max(created_at) FROM job_invoices",
      'SELECT count(*),max(updated_at) FROM company_accounts WHERE enabled',
      'SELECT count(*),max(updated_at) FROM company_profiles',
    ]) {
      try {
        parts.push((await client.query(sql)).rows[0]);
      } catch (error) {
        if ((error as { code?: string }).code !== '42P01') throw error;
        parts.push(null);
      }
    }
    return JSON.stringify(parts);
  });
}
type Group = {
  entityType: CallLeadEntityType;
  categories: Set<string>;
  views30d: number;
  viewsTotal: number;
  actions30d: number;
  actionsTotal: number;
  paidInvoices: number;
  pendingTier?: PaidPlacement | null;
  jobsLast30d: number;
  company: string;
  names: Set<string>;
  phones: Set<string>;
  emails: Set<string>;
  sources: Set<string>;
  vacancies: CallLeadVacancy[];
  sentCvs: number;
  cities: Set<string>;
  directSubmissionsCount: number;
  hasCompanyAccount: boolean;
};

type RawCatalog = Awaited<ReturnType<typeof fetchBaseCatalog>>;
type PreGroupedEmployer = {
  lead: CallLeadItem;
  names: string[];
  jobIds: string[];
  scoreInput: Omit<Parameters<typeof scoreSalesLead>[0], 'latestJobAt'>;
};
function prepareEmployer(
  key: string,
  g: Group,
  raw: RawCatalog,
  today: string,
  now: Date,
): PreGroupedEmployer | null {
  const {
    accountsByKey,
    accountsByName,
    accountOrder,
    suppressedKeys,
    suppressedEmails,
  } = raw;
  const matchingAccounts = new Set<
    NonNullable<ReturnType<typeof accountsByKey.get>>[number]
  >();
  for (const name of g.names) {
    if (!name) continue;
    for (const account of [
      ...(accountsByKey.get(companyKey(name)) ?? []),
      ...(accountsByKey.get(employerKey(name)) ?? []),
      ...(accountsByName.get(employerKey(name)) ?? []),
    ])
      matchingAccounts.add(account);
  }
  let hasVerifiedAccount = false;
  // Preserve account contact insertion order from the original query.
  for (const account of [...matchingAccounts].sort(
    (a, b) => accountOrder.get(a)! - accountOrder.get(b)!,
  )) {
    g.hasCompanyAccount = true;
    if (account.verified) hasVerifiedAccount = true;
    const extra = extractContactsFromJob({
      extraEmails: [account.email],
      extraPhones: [account.phone],
    });
    extra.phones.forEach((p) => g.phones.add(p));
    extra.emails.forEach((e) => g.emails.add(e));
  }
  const activeJobsCount = g.vacancies.filter((v) => v.active).length;
  const contacts = extractContactsFromJob({
    extraEmails: [...g.emails],
    extraPhones: [...g.phones],
  });
  if (
    suppressedKeys.has(key) ||
    isSuppressedEmployer(
      [...g.names],
      contacts.emails,
      suppressedKeys,
      suppressedEmails,
    ) ||
    [...g.names].some(
      // Generic/empty classified poster names are allowed; actual test names are not.
      (n) =>
        (g.entityType === 'company'
          ? isTestEmployer(n)
          : /(^|\s)(jobx(\s|$)|სატესტო|ტესტი|test(\s|$)|testing|dummy|sample company|demo company)/iu.test(
              n,
            )) || isPublicSectorEmployer(n, [...g.sources]),
    )
  )
    return null;
  const latestDatePosted =
    g.vacancies
      .map((v) => v.datePosted)
      .filter(Boolean)
      .sort()
      .at(-1) ?? null;
  const latestPublishedAt =
    g.vacancies
      .map((v) => v.publishedAt)
      .filter((v): v is string => !!v)
      .sort()
      .at(-1) ?? null;
  const nearestDeadline =
    g.vacancies
      .filter((v) => v.active && v.deadline >= today)
      .map((v) => v.deadline)
      .sort()[0] ?? null;
  const scoreInput = {
    key,
    company: g.company,
    aliases: [...g.names],
    activeJobs: activeJobsCount,
    totalJobs: g.vacancies.length,
    jobsLast30d: g.jobsLast30d,
    latestJobAt: latestPublishedAt ? new Date(latestPublishedAt) : null,
    sources: [...g.sources],
    emails: contacts.emails,
    phones: contacts.phones,
    categories: [...g.categories],
    cities: [...g.cities],
    views30d: g.views30d,
    viewsTotal: g.viewsTotal,
    actions30d: g.actions30d,
    actionsTotal: g.actionsTotal,
    sentCvs: g.sentCvs,
    directSubmissions: g.directSubmissionsCount,
    paidInvoices: g.paidInvoices,
    hasCompanyAccount: g.hasCompanyAccount,
    sampleJobUrls: [],
    sampleSourceUrls: [],
    employerPageUrl: '',
  };
  const scored = scoreSalesLead(scoreInput, now);
  const lead: CallLeadItem = {
    entityType: g.entityType,
    contactChannel: contacts.phones.length
      ? contacts.emails.length
        ? 'phone_and_email'
        : 'phone_only'
      : contacts.emails.length
        ? 'email_only'
        : 'none',
    score: scored.score,
    tier: scored.tier,
    segment: scored.segment,
    views30d: g.views30d,
    actions30d: g.actions30d,
    paidInvoices: g.paidInvoices,
    categories: [...g.categories],
    sourceLabels: [
      ...new Set(
        [...g.sources].map((source) => SOURCE_LABELS[source] ?? source),
      ),
    ],
    duplicatePhoneContacted: false,
    employerKey: key,
    company: g.company,
    phones: contacts.phones,
    emails: contacts.emails,
    sources: [...g.sources],
    paidBoardNames: [
      ...new Set(
        [...g.sources]
          .filter(
            (source) =>
              TIER1_PAID_SOURCES.has(source) || TIER2_PAID_SOURCES.has(source),
          )
          .map((source) => SOURCE_LABELS[source] ?? source),
      ),
    ],
    cities: [...g.cities],
    hasCompanyAccount: g.hasCompanyAccount,
    accountUnverified: g.hasCompanyAccount && !hasVerifiedAccount,
    unpaidInvoice: g.pendingTier ?? null,
    mainVacancy:
      [...g.vacancies].sort(
        (a, b) =>
          Number(b.active) - Number(a.active) ||
          b.datePosted.localeCompare(a.datePosted),
      )[0]?.title ?? '',
    directSubmissionsCount: g.directSubmissionsCount,
    vacancies: [],
    vacanciesLoaded: false,
    vacancySearchText: [...new Set(g.vacancies.map((v) => v.title))].join(' '),
    activeJobsCount,
    totalJobsCount: g.vacancies.length,
    sentCvs: g.sentCvs,
    latestDatePosted,
    latestPublishedAt,
    nearestDeadline,
    isRecent: false,
    priorityKind: 'active',
    priorityLabel: '',
    isUrgent: false,
    duplicatePhoneCompanies: [],
    work: null,
    events: [],
  };
  const { latestJobAt: _latestJobAt, ...serializedScoreInput } = scoreInput;
  return {
    lead,
    names: [...g.names],
    jobIds: g.vacancies.map((v) => v.id),
    scoreInput: serializedScoreInput,
  };
}
const employerOrder = (a: CallLeadItem, b: CallLeadItem) =>
  (b.latestDatePosted ?? '').localeCompare(a.latestDatePosted ?? '') ||
  a.company.localeCompare(b.company, 'ka');
async function fetchAndBuildBaseCatalog(today: string, now: Date) {
  const raw = await fetchBaseCatalog(today);
  const { items } = raw;
  const groups = new Map<string, Group>();
  for (const job of items) {
    const data = job;
    const { company, sources, contacts, key, entityType } = job;
    let group = groups.get(key);
    if (!group) {
      group = {
        company:
          company ||
          (data.title
            ? 'დაუზუსტებელი — ' + data.title.slice(0, 60)
            : 'დაუზუსტებელი განმთავსებელი'),
        entityType,
        categories: new Set(),
        views30d: 0,
        viewsTotal: 0,
        actions30d: 0,
        actionsTotal: 0,
        paidInvoices: 0,
        jobsLast30d: 0,
        names: new Set(),
        phones: new Set(),
        emails: new Set(),
        sources: new Set(),
        vacancies: [],
        sentCvs: 0,
        cities: new Set(),
        directSubmissionsCount: 0,
        hasCompanyAccount: false,
      };
      groups.set(key, group);
    }
    group.names.add(company);
    if (data.city?.trim()) group.cities.add(data.city.trim());
    if (job.isDirectSubmission) group.directSubmissionsCount += 1;
    for (const s of sources) group.sources.add(s);
    if (entityType === 'individual') group.entityType = 'individual';
    if (job.category) group.categories.add(job.category);
    const metrics = job.analyticsMetrics;
    group.views30d += metrics?.views_30d ?? 0;
    group.viewsTotal += metrics?.views_total ?? 0;
    group.actions30d += metrics?.actions_30d ?? 0;
    group.actionsTotal += metrics?.actions_total ?? 0;
    group.paidInvoices += job.paidInvoices;
    group.pendingTier ??= job.pendingTier;
    if (job.publishedAtMs >= now.getTime() - 30 * 86400000) group.jobsLast30d++;
    for (const p of contacts.phones) group.phones.add(p);
    for (const e of contacts.emails) group.emails.add(e);
    group.sentCvs += job.sentCvs;
    const deadline = data.deadline ?? '';
    const active =
      job.status === 'published' &&
      job.has_published &&
      (!deadline || deadline >= today) &&
      (job.has_live_source === null || job.has_live_source);
    group.vacancies.push({
      id: job.id,
      title: data.title ?? '',
      city: data.city ?? '',
      source: data.source ?? '',
      datePosted: /^\d{4}-\d{2}-\d{2}$/.test(job.date_posted)
        ? job.date_posted
        : '',
      publishedAt: job.publishedAtIso,
      deadline,
      url: '',
      active,
    });
  }
  const activeEmployers: PreGroupedEmployer[] = [];
  const inactiveByKey: Record<string, PreGroupedEmployer> = Object.create(null);
  for (const [key, group] of groups) {
    const employer = prepareEmployer(key, group, raw, today, now);
    if (!employer) {
      raw.suppressedKeys.add(key);
      continue;
    }
    if (employer.lead.activeJobsCount) activeEmployers.push(employer);
    else inactiveByKey[key] = employer;
  }
  activeEmployers.sort((a, b) => employerOrder(a.lead, b.lead));
  return {
    activeEmployers,
    inactiveByKey,
    suppressedKeys: [...raw.suppressedKeys],
    suppressedEmails: [...raw.suppressedEmails],
    suppressedNames: [...raw.suppressedNames],
    // Account lookups also serve durable work whose original jobs have disappeared.
    accounts: [...raw.accountOrder.keys()],
  };
}

type BaseCatalog = Awaited<ReturnType<typeof fetchAndBuildBaseCatalog>>;
const catalogCache = new Map<
  string,
  { watermark: string; expiresAt: number; catalog: BaseCatalog }
>();
/* Any change to vacancies, employers or accounts changes the watermark at once; this only
   bounds the age of what it does not cover, such as views. */
const CATALOG_MAX_AGE = 10 * 60_000;
const catalogInFlight = new Map<string, Promise<BaseCatalog>>();
export function resetCallCenterCatalogCache() {
  catalogCache.clear();
  catalogInFlight.clear();
  jobRowsCache = null;
}
export async function clearCallCenterDbSnapshotCache() {
  resetCallCenterCatalogCache();
  try {
    await db().query(
      "DELETE FROM call_center_catalog_cache WHERE cache_key IN ('base_v1','jobs_v1')",
    );
  } catch (error) {
    if ((error as { code?: string }).code !== '42P01') throw error;
  }
}
async function loadBaseCatalog(today: string, now: Date): Promise<BaseCatalog> {
  const key = `${process.env.DATABASE_URL ?? ''}|${today}`;
  const watermark = await catalogWatermark();
  const cached = catalogCache.get(key);
  if (cached && cached.expiresAt > Date.now() && cached.watermark === watermark)
    return cached.catalog;
  const pending = catalogInFlight.get(key);
  if (pending) {
    const catalog = await pending;
    if (catalogCache.get(key)?.watermark === watermark) return catalog;
    return loadBaseCatalog(today, now);
  }
  const promise = (async () => {
    try {
      const snapshot = await db().query<{ payload: Buffer }>(
        "SELECT payload FROM call_center_catalog_cache WHERE cache_key='base_v1' AND watermark=$1 AND tbilisi_day=$2 AND built_at > now() - interval '10 minutes'",
        [watermark, today],
      );
      if (snapshot.rows[0]) {
        const catalog = JSON.parse(
          gunzipSync(snapshot.rows[0].payload).toString(),
        ) as BaseCatalog;
        if (!Array.isArray(catalog.activeEmployers) || !catalog.inactiveByKey)
          throw new Error('Invalid catalog snapshot');
        catalogCache.set(key, {
          watermark,
          expiresAt: Date.now() + CATALOG_MAX_AGE,
          catalog,
        });
        return catalog;
      }
    } catch {
      /* A missing table or damaged snapshot must not prevent live reads. */
    }
    const catalog = await fetchAndBuildBaseCatalog(today, now);
    await afterAnswer(async () => {
      try {
        await db().query(
          `INSERT INTO call_center_catalog_cache(cache_key,watermark,tbilisi_day,payload) VALUES('base_v1',$1,$2,$3)
          ON CONFLICT(cache_key) DO UPDATE SET watermark=excluded.watermark,tbilisi_day=excluded.tbilisi_day,payload=excluded.payload,built_at=now()`,
          [watermark, today, gzipSync(JSON.stringify(catalog), { level: 3 })],
        );
      } catch {
        /* Cache writes are best effort, including before migration 107. */
      }
    });
    catalogCache.set(key, {
      watermark,
      expiresAt: Date.now() + CATALOG_MAX_AGE,
      catalog,
    });
    return catalog;
  })().finally(() => {
    if (catalogInFlight.get(key) === promise) catalogInFlight.delete(key);
  });
  catalogInFlight.set(key, promise);
  return promise;
}
/** A correction is not another call, but the day's figures count the corrected result. */
const finalOutcome = `COALESCE((SELECT c.outcome FROM call_lead_events c
  WHERE c.employer_key=e.employer_key AND c.meta->>'correction'='true' AND c.created_at>=e.created_at
    AND NOT EXISTS (SELECT 1 FROM call_lead_events n WHERE n.employer_key=e.employer_key AND n.event_type='outcome_saved'
      AND n.created_at>e.created_at AND n.created_at<=c.created_at)
  ORDER BY c.created_at DESC,c.id DESC LIMIT 1),e.outcome)`;
/* A company taken but left without any result would stay hidden from everyone else when its
   operator closes the page. After two hours it returns to the queue. The version stays, so an
   operator who was only slow can still save if nobody took it meanwhile. */
const releaseAbandoned = `WITH stale AS (
    SELECT employer_key FROM call_leads
    WHERE (assigned_operator_id IS NOT NULL OR assigned_is_admin) AND claimed_at < now() - interval '2 hours'
      AND outcome IS NULL AND last_call_at IS NULL AND followup_at IS NULL AND note='' AND next_step=''
      AND NOT is_urgent AND NOT do_not_contact AND status<>'closed'
    FOR UPDATE SKIP LOCKED
  ), freed AS (
    UPDATE call_leads l SET assigned_operator_id=NULL,assigned_actor_label='',assigned_is_admin=false,claimed_at=NULL,updated_at=now()
    FROM stale WHERE l.employer_key=stale.employer_key RETURNING l.employer_key
  )
  INSERT INTO call_lead_events(employer_key,actor_type,actor_name,event_type,meta)
  SELECT employer_key,'system','JOBX','released','{"abandoned":true}'::jsonb FROM freed`;
async function loadCallQueueInternal(
  actor: CallActor,
  options?: { now?: Date; summaryOnly?: boolean; pastKey?: string },
) {
  checkActor(actor);
  const now = options?.now ?? new Date(),
    today = tbilisiDateString(now);
  const catalog = await loadBaseCatalog(today, now);
  const suppressedKeys = new Set(catalog.suppressedKeys),
    suppressedEmails = new Set(catalog.suppressedEmails),
    suppressedNames = new Set(catalog.suppressedNames);
  const { stored, events, operators, settingsRows, todayCalls } = await withCallClient(
    async (client) => {
      await client.query(releaseAbandoned);
      const result = await client.query<{
        stored: Record<string, unknown>[];
        events: Record<string, unknown>[];
        operators: Record<string, unknown>[];
        settings: Record<string, unknown>[];
        today_calls: CallQueueResponse['today'];
      }>(`SELECT
        (SELECT jsonb_build_object('calls',count(*),
          'answered',count(*) FILTER (WHERE outcome NOT IN ('არ უპასუხა','არასწორი ნომერი')),
          'interested',count(*) FILTER (WHERE outcome IN ('დაინტერესდა','პრეზენტაცია უნდა')),
          'won',count(*) FILTER (WHERE outcome='შეკვეთა / დათანხმდა'))
          FROM (SELECT ${finalOutcome} AS outcome FROM call_lead_events e WHERE e.event_type='outcome_saved'
            AND e.actor_type=$1 AND e.actor_operator_id IS NOT DISTINCT FROM $2::uuid
            AND e.created_at >= ($3::date)::timestamp AT TIME ZONE 'Asia/Tbilisi'
            AND e.created_at < ($3::date + 1)::timestamp AT TIME ZONE 'Asia/Tbilisi') mine) AS today_calls,
        (SELECT COALESCE(jsonb_agg(to_jsonb(l)), '[]'::jsonb) FROM call_leads l) AS stored,
        (SELECT COALESCE(jsonb_agg(to_jsonb(e) ORDER BY e.created_at DESC,e.id DESC), '[]'::jsonb)
          FROM call_leads l CROSS JOIN LATERAL
          (SELECT * FROM call_lead_events WHERE employer_key=l.employer_key ORDER BY created_at DESC,id DESC LIMIT 15) e) AS events,
        (SELECT COALESCE(jsonb_agg(to_jsonb(o) ORDER BY o.display_name), '[]'::jsonb)
          FROM (SELECT ${operatorColumns} FROM call_operators) o) AS operators,
        (SELECT COALESCE(jsonb_agg(to_jsonb(q)), '[]'::jsonb) FROM call_queue_settings q WHERE id=1) AS settings`,
        [actor.role === 'admin' ? 'admin' : 'operator', actor.id, today],
      );
      const row = result.rows[0];
      const stored = { rows: row.stored },
        events = { rows: row.events },
        operators = { rows: row.operators },
        settingsRows = { rows: row.settings };
      return {
        stored,
        events,
        operators,
        settingsRows,
        todayCalls: row.today_calls,
      };
    },
  );
  const settings = camel<CallQueueSettings>(settingsRows.rows[0]);
  const workByKey = new Map(
    stored.rows.map((row) => {
      const w = camel<StoredLead>(row);
      return [w.employerKey, w] as const;
    }),
  );
  const eventByKey = new Map<string, CallLeadEvent[]>();
  for (const row of events.rows) {
    const event = camel<CallLeadEvent>(row);
    const list = eventByKey.get(event.employerKey) ?? [];
    list.push(event);
    eventByKey.set(event.employerKey, list);
  }
  const employers = [...catalog.activeEmployers];
  const byKey = new Map(employers.map((e) => [e.lead.employerKey, e]));
  const snapshotVacancies = new Map<string, CallLeadVacancy[]>();
  /* Employers without an open vacancy: those somebody works on, and the one past employer
     whose card was opened. Their contacts come from the directory too, because the vacancies
     that carried them are deleted in time. */
  const closedKeys = [
    ...new Set([
      ...workByKey.keys(),
      ...(options?.pastKey ? [options.pastKey] : []),
    ]),
  ].filter((key) => !byKey.has(key));
  const directory = await directoryRows(closedKeys);
  for (const key of closedKeys) {
    const known = directory.get(key);
    const inactive = catalog.inactiveByKey[key];
    if (inactive) {
      const phones = [
          ...new Set([...inactive.lead.phones, ...(known?.phones ?? [])]),
        ],
        emails = [
          ...new Set([...inactive.lead.emails, ...(known?.emails ?? [])]),
        ];
      const employer = { ...inactive, lead: { ...inactive.lead, phones, emails } };
      if (
        isSuppressedEmployer(
          employer.names,
          emails,
          suppressedKeys,
          suppressedEmails,
        )
      )
        continue;
      employers.push(employer);
      byKey.set(key, employer);
      continue;
    }
    const stored = workByKey.get(key);
    if (!stored && !known) continue;
    const w = {
      companyNameSnapshot: stored?.companyNameSnapshot || known?.company || '',
      phoneSnapshot: stored?.phoneSnapshot ?? '',
      emailSnapshot: stored?.emailSnapshot ?? '',
      lastVacanciesSnapshot: stored?.lastVacanciesSnapshot?.length
        ? stored.lastVacanciesSnapshot
        : known?.vacancies,
    };
    const group: Group = {
      company: w.companyNameSnapshot,
      entityType: key.startsWith('indiv:') ? 'unknown' : 'company',
      categories: new Set(),
      views30d: 0,
      viewsTotal: 0,
      actions30d: 0,
      actionsTotal: 0,
      paidInvoices: 0,
      jobsLast30d: 0,
      names: new Set([w.companyNameSnapshot]),
      phones: new Set(
        [w.phoneSnapshot, ...(known?.phones ?? [])].filter(Boolean),
      ),
      emails: new Set(
        [w.emailSnapshot, ...(known?.emails ?? [])].filter(Boolean),
      ),
      sources: new Set(known?.sources),
      vacancies: (w.lastVacanciesSnapshot ?? []).map((v) => ({
        ...v,
        active: false,
      })),
      sentCvs: 0,
      cities: new Set(),
      directSubmissionsCount: 0,
      hasCompanyAccount: false,
    };
    const accountsByKey: RawCatalog['accountsByKey'] = new Map(),
      accountsByName: RawCatalog['accountsByName'] = new Map();
    const accountOrder: RawCatalog['accountOrder'] = new Map();
    catalog.accounts.forEach((a, index) => {
      accountOrder.set(a, index);
      accountsByKey.set(a.company_key, [
        ...(accountsByKey.get(a.company_key) ?? []),
        a,
      ]);
      if (a.name)
        accountsByName.set(employerKey(a.name), [
          ...(accountsByName.get(employerKey(a.name)) ?? []),
          a,
        ]);
    });
    const prepared = prepareEmployer(
      key,
      group,
      {
        items: [],
        accountsByKey,
        accountsByName,
        accountOrder,
        suppressedKeys,
        suppressedEmails,
        suppressedNames,
      },
      today,
      now,
    );
    if (prepared) {
      employers.push(prepared);
      byKey.set(key, prepared);
      snapshotVacancies.set(key, group.vacancies);
    }
  }
  const leads: CallLeadItem[] = [];
  for (const employer of employers) {
    const base = employer.lead,
      key = base.employerKey,
      work = workByKey.get(key) ?? null;
    let phones = base.phones,
      emails = base.emails;
    if (work?.contactEmail?.trim()) {
      const email =
        isUsableLeadEmail(work.contactEmail) ??
        work.contactEmail.trim().toLowerCase();
      if (emails[0] !== email)
        emails = [email, ...emails.filter((e) => e.toLowerCase() !== email)];
      if (
        isSuppressedEmployer(
          employer.names,
          emails,
          suppressedKeys,
          suppressedEmails,
        )
      )
        continue;
    }
    if (work?.extraPhone?.trim()) {
      const phone =
        normalizeGeorgianPhone(work.extraPhone) ?? work.extraPhone.trim();
      if (!phones.includes(phone)) phones = [...phones, phone];
    }
    const changedContacts = phones !== base.phones || emails !== base.emails;
    const scored = changedContacts
      ? scoreSalesLead(
          {
            ...employer.scoreInput,
            latestJobAt: base.latestPublishedAt
              ? new Date(base.latestPublishedAt)
              : null,
            emails,
            phones,
          },
          now,
        )
      : base;
    const recentDate =
      base.latestDatePosted ??
      (base.latestPublishedAt
        ? tbilisiDateString(new Date(base.latestPublishedAt))
        : null);
    const isRecent =
      !!recentDate &&
      recentDate >= offsetTbilisiDate(-(settings.defaultRecentDays - 1), now) &&
      recentDate <= today;
    const priority = computeLeadPriority({
      work,
      activeJobsCount: base.activeJobsCount,
      nearestDeadline: base.nearestDeadline,
      sentCvs: base.sentCvs,
      isRecent,
      recentDays: settings.defaultRecentDays,
      now,
    });
    const publicWork = work
      ? (Object.fromEntries(
          workColumns.split(',').map((k) => {
            const c = k.replace(/_([a-z])/g, (_, v: string) =>
              v.toUpperCase(),
            ) as keyof CallLeadWork;
            return [c, work[c]];
          }),
        ) as CallLeadWork)
      : null;
    leads.push({
      ...base,
      phones,
      emails,
      score: scored.score,
      tier: scored.tier,
      segment: scored.segment,
      contactChannel: phones.length
        ? emails.length
          ? 'phone_and_email'
          : 'phone_only'
        : emails.length
          ? 'email_only'
          : 'none',
      isRecent,
      priorityKind: priority.kind,
      priorityLabel: priority.label,
      isUrgent: priority.isUrgent,
      work: publicWork,
      events: eventByKey.get(key) ?? [],
    });
  }
  const hydrate = async (targets: CallLeadItem[], client?: PoolClient) => {
    const vacancies = await fetchVacanciesByJobIds(
      targets.flatMap((l) => byKey.get(l.employerKey)?.jobIds ?? []),
      today,
      client,
    );
    for (const lead of targets) {
      lead.vacancies = (
        snapshotVacancies.get(lead.employerKey) ??
        (byKey.get(lead.employerKey)?.jobIds ?? []).flatMap(
          (id) => vacancies.get(id) ?? [],
        )
      )
        .slice()
        .sort(
          (a, b) =>
            Number(b.active) - Number(a.active) ||
            b.datePosted.localeCompare(a.datePosted),
        );
      lead.vacanciesLoaded = true;
    }
  };
  if (!options?.summaryOnly) await hydrate(leads);
  const duplicates = computePhoneDuplicates(leads);
  for (const lead of leads) {
    lead.duplicatePhoneCompanies = duplicates.get(lead.employerKey) ?? [];
    lead.duplicatePhoneContacted = lead.duplicatePhoneCompanies.some(
      (d) => !!d.outcome || !!d.lastCallAt || d.doNotContact,
    );
  }
  const order = [
    'overdue',
    'due_today',
    'urgent_marked',
    'deadline_soon',
    'cv_traction',
    'recent',
    'active',
    'closed_vacancies',
  ];
  const activeKeys = new Set(
    catalog.activeEmployers.map((e) => e.lead.employerKey),
  );
  const buckets = order.map(() => ({
    regular: [] as CallLeadItem[],
    special: [] as CallLeadItem[],
  }));
  for (const lead of leads) {
    const bucket = buckets[order.indexOf(lead.priorityKind)];
    (lead.work?.followupAt || !activeKeys.has(lead.employerKey)
      ? bucket.special
      : bucket.regular
    ).push(lead);
  }
  const compare = (a: CallLeadItem, b: CallLeadItem) =>
    (a.work?.followupAt ?? 'z').localeCompare(b.work?.followupAt ?? 'z') ||
    employerOrder(a, b);
  leads.length = 0;
  for (const { regular, special } of buckets) {
    special.sort(compare);
    let i = 0,
      j = 0;
    while (i < regular.length || j < special.length) {
      if (
        j >= special.length ||
        (i < regular.length && compare(regular[i], special[j]) <= 0)
      )
        leads.push(regular[i++]);
      else leads.push(special[j++]);
    }
  }
  const queue: CallQueueResponse = {
    actor,
    leads,
    counts: {
      new: leads.filter(isLeadNewCallable).length,
      tomorrow: leads.filter((l) => isFollowupDueTomorrow(l.work, now)).length,
      callbacks: leads.filter(
        (l) => isLeadWorkPending(l.work) && !!l.work?.followupAt,
      ).length,
      withPhone: leads.filter((l) => l.phones.length > 0).length,
      emailOnly: leads.filter((l) => l.contactChannel === 'email_only').length,
      noContact: leads.filter((l) => l.contactChannel === 'none').length,
      emailsEligible: buildCallEmailSegments(leads).counts.all_eligible,
      emailsUnsent: buildCallEmailSegments(leads, { emailStatus: 'unsent' })
        .counts.all_eligible,
      companies: leads.filter((l) => l.entityType === 'company').length,
      individuals: leads.filter((l) => l.entityType === 'individual').length,
      unknownEntity: leads.filter((l) => l.entityType === 'unknown').length,
      working: leads.filter((l) => isLeadWorkPending(l.work)).length,
      today: leads.filter((l) => isFollowupDueToday(l.work, now)).length,
      all: leads.length,
      mine: leads.filter((l) => l.work && ownedBy(l.work, actor)).length,
      overdue: leads.filter((l) => isFollowupOverdue(l.work, now)).length,
    },
    operators: operators.rows.map((r) => {
      const o = camel<CallOperatorPublic>(r);
      return {
        id: o.id,
        displayName: o.displayName,
        role: o.role,
        enabled: o.enabled,
      };
    }),
    settings,
    today: todayCalls,
    generatedAt: now.toISOString(),
  };
  return {
    queue,
    hydrate,
    fullOperators: operators.rows.map((r) => camel<CallOperatorPublic>(r)),
    suppressedKeys,
    suppressedEmails,
    suppressedNames,
  };
}
export async function loadCallQueue(
  actor: CallActor,
  options?: { now?: Date; summaryOnly?: boolean },
): Promise<CallQueueResponse> {
  return (await loadCallQueueInternal(actor, options)).queue;
}
export async function getCallLeadDetail(
  actor: CallActor,
  employerKey: string,
): Promise<CallLeadItem> {
  const { queue, hydrate } = await loadCallQueueInternal(actor, {
    summaryOnly: true,
    pastKey: employerKey,
  });
  const lead = queue.leads.find((l) => l.employerKey === employerKey);
  if (!lead) throw new ApiError('კომპანია ვერ მოიძებნა.', 404);
  await hydrate([lead]);
  lead.events = (
    await db().query(
      'SELECT * FROM call_lead_events WHERE employer_key=$1 ORDER BY created_at DESC,id DESC LIMIT 50',
      [employerKey],
    )
  ).rows.map((r) => camel<CallLeadEvent>(r));
  return lead;
}
const pastPageSize = 100;
const likeText = (value: string) =>
  '%' + value.replace(/[\\%_]/g, (char) => '\\' + char) + '%';
/** Employers with no open vacancy that nobody has worked on yet, newest first. */
export async function loadPastEmployers(
  actor: CallActor,
  input: { q?: string; channel?: string; source?: string; page?: number },
): Promise<PastEmployersResponse> {
  checkActor(actor);
  const now = new Date();
  const catalog = await loadBaseCatalog(tbilisiDateString(now), now);
  const active = catalog.activeEmployers;
  const q = (input.q ?? '').trim().slice(0, 120);
  const digits = phoneQuery(q);
  const page = Math.max(0, Math.min(1000, Math.trunc(input.page || 0)));
  const where = `employer_key<>ALL($1::text[]) AND NOT name_keys && $2::text[] AND NOT emails && $3::text[]
    AND NOT EXISTS (SELECT 1 FROM call_leads l WHERE l.employer_key=d.employer_key)`;
  const filters = `($4='' OR company ILIKE $4 OR array_to_string(names||emails,' ') ILIKE $4 OR vacancies::text ILIKE $4
      OR ($5<>'' AND regexp_replace(array_to_string(phones,' '),'[^0-9 ]| (?=[0-9]{2}( |$))','','g') LIKE $5))
    AND ($6<>'withPhone' OR cardinality(phones)>0) AND ($6<>'email_only' OR cardinality(phones)=0)
    AND (cardinality($7::text[])=0 OR sources && $7::text[])`;
  // The page names a site as people read it (hr.ge); the directory keeps short ids (hr).
  const source = (input.source ?? '').trim();
  const sourceIds = Object.keys(SOURCE_LABELS).filter(
    (id) => id === source || SOURCE_LABELS[id] === source,
  );
  const args = [
    [...active.map((e) => e.lead.employerKey), ...catalog.suppressedKeys],
    [
      ...new Set([
        ...active.flatMap((e) => e.names.map(employerKey)),
        ...catalog.suppressedKeys,
      ]),
    ].filter(Boolean),
    catalog.suppressedEmails,
    q ? likeText(q) : '',
    digits.length >= 3 ? likeText(digits) : '',
    input.channel ?? 'all',
    sourceIds.length ? sourceIds : source ? [source] : [],
  ];
  try {
    const rows = (
      await db().query<DirectoryEmployer & { total: number }>(
        `SELECT d.*,count(*) OVER()::int total FROM employer_directory d WHERE ${where} AND ${filters}
         ORDER BY last_posted DESC,employer_key LIMIT ${pastPageSize} OFFSET ${page * pastPageSize}`,
        args,
      )
    ).rows;
    const sources = (
      await db().query<{ source: string | null; count: number }>(
        `WITH past AS (SELECT sources FROM employer_directory d WHERE ${where})
         SELECT NULL source,count(*)::int count FROM past
         UNION ALL SELECT s,count(*)::int FROM past,unnest(sources) s GROUP BY s ORDER BY count DESC,source`,
        args.slice(0, 3),
      )
    ).rows;
    return {
      total: rows[0]?.total ?? 0,
      page,
      all: sources.find((row) => row.source === null)?.count ?? 0,
      sources: sources.flatMap(({ source, count }) =>
        source === null
          ? []
          : [{ id: source, label: SOURCE_LABELS[source] ?? source, count }],
      ),
      rows: rows.map((row) => ({
        employerKey: row.employer_key,
        company: row.company,
        phones: row.phones,
        emails: row.emails,
        cities: row.cities,
        sourceLabels: [
          ...new Set(row.sources.map((s) => SOURCE_LABELS[s] ?? s)),
        ],
        lastTitle: row.vacancies[0]?.title ?? '',
        lastPosted: row.last_posted,
      })),
    };
  } catch (error) {
    if ((error as { code?: string }).code !== '42P01') throw error;
    return { total: 0, page, all: 0, sources: [], rows: [] };
  }
}
async function locked(c: PoolClient, key: string) {
  await c.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('call-lead:'||$1,0))",
    [key],
  );
  const row = (
    await c.query(
      `SELECT ${workColumns} FROM call_leads WHERE employer_key=$1 FOR UPDATE`,
      [key],
    )
  ).rows[0];
  return row ? camel<CallLeadWork>(row) : null;
}
async function audit(
  c: PoolClient,
  action: string,
  actor: CallActor,
  data: unknown,
) {
  await c.query(
    'INSERT INTO audit_log(action,actor,after_data) VALUES($1,$2,$3)',
    [action, actor.role === 'admin' ? 'admin' : 'call:' + actor.id, data],
  );
}
async function event(
  c: PoolClient,
  key: string,
  actor: CallActor,
  type: CallLeadEvent['eventType'],
  work?: Partial<CallLeadWork>,
  meta: Record<string, unknown> = {},
) {
  await c.query(
    'INSERT INTO call_lead_events(employer_key,actor_type,actor_operator_id,actor_name,event_type,outcome,followup_at,next_step,note,meta,rejection_reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [
      key,
      actor.role === 'admin' ? 'admin' : 'operator',
      actor.id,
      actor.displayName,
      type,
      work?.outcome ?? null,
      work?.followupAt ?? null,
      work?.nextStep ?? '',
      work?.note ?? '',
      meta,
      work?.rejectionReason ?? '',
    ],
  );
}
async function insertLead(c: PoolClient, lead: CallLeadItem, actor: CallActor) {
  await c.query(
    'INSERT INTO call_leads(employer_key,company_name_snapshot,phone_snapshot,email_snapshot,last_vacancies_snapshot,assigned_operator_id,assigned_actor_label,assigned_is_admin,claimed_at,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,now(),$7)',
    [
      lead.employerKey,
      lead.company,
      lead.phones[0] ?? '',
      lead.emails[0] ?? '',
      JSON.stringify(lead.vacancies),
      actor.id,
      actor.displayName,
      actor.role === 'admin',
    ],
  );
}
export async function claimCallLead(
  actor: CallActor,
  key: string,
  input: unknown,
) {
  checkActor(actor);
  const data = claimCallLeadSchema.parse(input),
    lead = await getCallLeadDetail(actor, key);
  await transaction(async (c) => {
    const work = await locked(c, key);
    checkVersion(work?.version ?? 0, data.expectedVersion);
    if (!work) {
      await insertLead(c, lead, actor);
      await event(c, key, actor, 'claimed');
      return;
    }
    if (ownedBy(work, actor)) return;
    if (assigned(work) && (actor.role === 'operator' || !data.force))
      throw new ApiError(
        `ამ კომპანიაზე უკვე მუშაობს ${work.assignedActorLabel || 'სხვა ოპერატორი'}.`,
        409,
      );
    await c.query(
      'UPDATE call_leads SET assigned_operator_id=$2,assigned_actor_label=$3,assigned_is_admin=$4,claimed_at=now(),version=version+1,updated_by=$3,updated_at=now() WHERE employer_key=$1',
      [key, actor.id, actor.displayName, actor.role === 'admin'],
    );
    await event(
      c,
      key,
      actor,
      assigned(work) ? 'reassigned' : 'claimed',
      undefined,
      { previousOperatorId: work.assignedOperatorId },
    );
    if (assigned(work))
      await audit(c, 'call_lead.reassigned', actor, {
        employerKey: key,
        operatorId: actor.id,
      });
  });
  return getCallLeadDetail(actor, key);
}
export async function claimNextCallLead(
  actor: CallActor,
  input?: unknown,
): Promise<CallLeadItem | null> {
  checkActor(actor);
  const opts = claimNextLeadSchema.parse(input ?? {});
  const { queue, hydrate } = await loadCallQueueInternal(actor, {
    summaryOnly: true,
  });
  const claimedKey = await transaction(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(917489)');
    const liveRows = await c.query(`SELECT ${workColumns} FROM call_leads`);
    const live = new Map(
      liveRows.rows.map((row) => [
        row.employer_key as string,
        camel<CallLeadWork>(row),
      ]),
    );
    const available = (work: CallLeadWork | null | undefined) =>
      !work ||
      (!hasCallActivity(work) &&
        !assigned(work) &&
        work.status !== 'closed' &&
        !work.doNotContact);
    // Important companies are offered first, whatever day is chosen for the rest.
    for (const candidate of callFirst(queue.leads)) {
      if (
        !isLeadNewCallable(candidate) ||
        opts.skip.includes(candidate.employerKey) ||
        !candidate.phones.length ||
        (!leadImportance(candidate) &&
          !leadMatchesDateFilter(candidate, opts.dateFilter)) ||
        !leadMatchesPreset(candidate, opts.preset) ||
        !leadMatchesTier(candidate, opts.tier) ||
        (opts.source !== 'all' &&
          !candidate.sources.includes(opts.source) &&
          !candidate.sourceLabels.includes(opts.source)) ||
        (opts.entityType !== 'all' &&
          candidate.entityType !== opts.entityType) ||
        candidate.phones.every((phone) =>
          candidate.duplicatePhoneCompanies.some(
            (d) =>
              d.phone === normalizePhoneKey(phone) &&
              (live.get(d.employerKey)?.doNotContact ?? d.doNotContact),
          ),
        ) ||
        (opts.recentOnly && !candidate.isRecent) ||
        (opts.phoneOnly && !candidate.phones.length) ||
        !available(live.get(candidate.employerKey))
      )
        continue;
      const key = candidate.employerKey;
      const work = await locked(c, key);
      if (!available(work)) continue;
      if (!work) {
        await hydrate([candidate], c);
        await insertLead(c, candidate, actor);
      } else
        await c.query(
          'UPDATE call_leads SET assigned_operator_id=$2,assigned_actor_label=$3,assigned_is_admin=$4,claimed_at=now(),version=version+1,updated_by=$3,updated_at=now() WHERE employer_key=$1',
          [key, actor.id, actor.displayName, actor.role === 'admin'],
        );
      await event(c, key, actor, 'claimed');
      return key;
    }
    return null;
  });
  return claimedKey === null
    ? null
    : await getCallLeadDetail(actor, claimedKey);
}
export async function releaseCallLead(
  actor: CallActor,
  key: string,
  expectedVersion: number,
) {
  checkActor(actor);
  claimCallLeadSchema.parse({ expectedVersion });
  await transaction(async (c) => {
    const work = await locked(c, key);
    if (!work) throw new ApiError('ჩანაწერი ვერ მოიძებნა.', 404);
    checkVersion(work.version, expectedVersion);
    if (actor.role === 'operator' && !ownedBy(work, actor))
      throw new ApiError(
        'მხოლოდ საკუთარი კომპანიის გათავისუფლება შეგიძლიათ.',
        403,
      );
    await c.query(
      "UPDATE call_leads SET assigned_operator_id=NULL,assigned_actor_label='',assigned_is_admin=false,claimed_at=NULL,version=version+1,updated_by=$2,updated_at=now() WHERE employer_key=$1",
      [key, actor.displayName],
    );
    await event(c, key, actor, 'released');
  });
  return getCallLeadDetail(actor, key);
}
export async function saveCallLeadWork(
  actor: CallActor,
  key: string,
  input: unknown,
) {
  checkActor(actor);
  const data = saveCallWorkSchema.parse(input),
    lead = await getCallLeadDetail(actor, key);
  await transaction(async (c) => {
    let work = await locked(c, key);
    checkVersion(work?.version ?? 0, data.expectedVersion);
    if (
      work &&
      actor.role === 'operator' &&
      assigned(work) &&
      !ownedBy(work, actor)
    )
      throw new ApiError('ამ კომპანიაზე სხვა ოპერატორი მუშაობს.', 403);
    if (!work) {
      await insertLead(c, lead, actor);
      await event(c, key, actor, 'claimed');
      work = await locked(c, key);
    } else if (!assigned(work)) {
      await c.query(
        'UPDATE call_leads SET assigned_operator_id=$2,assigned_actor_label=$3,assigned_is_admin=$4,claimed_at=now() WHERE employer_key=$1',
        [key, actor.id, actor.displayName, actor.role === 'admin'],
      );
      await event(c, key, actor, 'claimed');
    }
    const outcome = data.outcome === undefined ? work!.outcome : data.outcome;
    let followupAt =
      data.followupAt === undefined ? work!.followupAt : data.followupAt;
    const doNotContact =
      outcome === 'აღარ დავუკავშირდეთ' ||
      (data.doNotContact ??
        (data.outcome !== undefined ? false : work!.doNotContact));
    const closed = doNotContact || (!!outcome && CLOSED_OUTCOMES.has(outcome));
    if (closed) followupAt = null;
    else if (outcome === 'გადასარეკია' && !followupAt)
      throw new ApiError('მიუთითეთ გადარეკვის დრო.');
    const nextStep = data.nextStep ?? work!.nextStep,
      note = data.note ?? work!.note,
      isUrgent = data.isUrgent ?? work!.isUrgent;
    const rejectionReason =
      outcome === 'უარი' ? (data.rejectionReason ?? work!.rejectionReason) : '';
    const contactName = data.contactName ?? work!.contactName;
    const contactRole = data.contactRole ?? work!.contactRole;
    let contactEmail = work!.contactEmail;
    if (data.contactEmail !== undefined) {
      const trimmed = data.contactEmail.trim();
      if (trimmed === '') contactEmail = '';
      else {
        const usable = isUsableLeadEmail(trimmed);
        if (!usable)
          throw new ApiError('მიუთითეთ ვალიდური საკონტაქტო ელფოსტა.', 400);
        contactEmail = usable;
      }
    }
    const trimmedPhone = data.extraPhone?.trim();
    const extraPhone =
      trimmedPhone === undefined
        ? work!.extraPhone
        : trimmedPhone === ''
          ? ''
          : (normalizeGeorgianPhone(trimmedPhone) ?? trimmedPhone);
    const hasOutcome =
      data.outcome !== undefined && data.outcome !== null && !data.correction;
    const attemptCount = work!.attemptCount + (hasOutcome ? 1 : 0);
    const noAnswerCount =
      data.outcome === 'არ უპასუხა' && hasOutcome
        ? work!.noAnswerCount + 1
        : hasOutcome
          ? 0
          : work!.noAnswerCount;
    await c.query(
      `UPDATE call_leads SET outcome=$2,status=$3,followup_at=$4,next_step=$5,note=$6,is_urgent=$7,do_not_contact=$8,last_call_at=CASE WHEN $9 THEN now() ELSE last_call_at END,version=version+1,updated_by=$10,updated_at=now(),last_vacancies_snapshot=CASE WHEN $11::jsonb<>'[]'::jsonb AND EXISTS (SELECT 1 FROM jobs WHERE id=ANY($12::uuid[]) AND status IN ('published','archived')) THEN $11::jsonb ELSE last_vacancies_snapshot END,rejection_reason=$13,contact_name=$14,contact_role=$15,extra_phone=$16,attempt_count=$17,no_answer_count=$18,contact_email=$19 WHERE employer_key=$1`,
      [
        key,
        outcome,
        closed ? 'closed' : 'in_progress',
        followupAt,
        nextStep,
        note,
        isUrgent,
        doNotContact,
        data.outcome !== undefined && !data.correction,
        actor.displayName,
        JSON.stringify(lead.vacancies),
        lead.vacancies.map((v) => v.id),
        rejectionReason,
        contactName,
        contactRole,
        extraPhone,
        attemptCount,
        noAnswerCount,
        contactEmail,
      ],
    );
    await event(
      c,
      key,
      actor,
      data.outcome === undefined || data.correction
        ? 'note_updated'
        : 'outcome_saved',
      // An untouched note is not written into the history a second time.
      { outcome, followupAt, nextStep, note: data.note ?? '', rejectionReason },
      data.correction
        ? { correction: true, previous: work!.outcome }
        : data.done && work!.nextStep
          ? { done: work!.nextStep }
          : {},
    );
    if (isUrgent !== work!.isUrgent)
      await event(c, key, actor, 'urgent_toggled', undefined, { isUrgent });
    if (doNotContact !== work!.doNotContact)
      await event(c, key, actor, 'dnc_toggled', undefined, { doNotContact });
  });
  return getCallLeadDetail(actor, key);
}

export async function loadAdminCallsOverview(options?: {
  now?: Date;
  summaryOnly?: boolean;
}): Promise<AdminCallsOverviewResponse> {
  const now = options?.now ?? new Date();
  const { queue, fullOperators: operators } = await loadCallQueueInternal(
    adminCallActor,
    { now, summaryOnly: options?.summaryOnly },
  );
  const { activity } = await withCallClient(async (client) => {
    const result = await client.query<{
      activity: {
        actor_operator_id: string | null;
        calls_today: number;
        answered_today: number;
        interested_today: number;
        won_today: number;
        last_activity_at: string | null;
      }[];
    }>(
      `SELECT
      (SELECT COALESCE(jsonb_agg(to_jsonb(a)), '[]'::jsonb) FROM (SELECT actor_operator_id,
        count(*) FILTER (WHERE called)::int calls_today,
        count(*) FILTER (WHERE called AND result NOT IN ('არ უპასუხა','არასწორი ნომერი'))::int answered_today,
        count(*) FILTER (WHERE called AND result IN ('დაინტერესდა','პრეზენტაცია უნდა'))::int interested_today,
        count(*) FILTER (WHERE called AND result='შეკვეთა / დათანხმდა')::int won_today,
        max(created_at) last_activity_at
        FROM (SELECT x.*,CASE WHEN x.called THEN (SELECT ${finalOutcome} FROM call_lead_events e WHERE e.id=x.id) END AS result
          FROM (SELECT id,actor_operator_id,created_at,event_type='outcome_saved' AND (created_at AT TIME ZONE 'Asia/Tbilisi')::date=$1::date AS called
            FROM call_lead_events WHERE actor_type<>'system') x) y
        GROUP BY actor_operator_id) a) AS activity`,
      [tbilisiDateString(now)],
    );
    return { activity: { rows: result.rows[0].activity } };
  });
  return {
    stats: {
      ...queue.counts,
      callsToday: activity.rows.reduce((n, r) => n + r.calls_today, 0),
      answeredToday: activity.rows.reduce((n, r) => n + r.answered_today, 0),
      interestedToday: activity.rows.reduce(
        (n, r) => n + r.interested_today,
        0,
      ),
      won: queue.leads.filter((l) => l.work?.outcome === 'შეკვეთა / დათანხმდა')
        .length,
      closed: queue.leads.filter((l) => l.work?.status === 'closed').length,
      operators: operators.filter((o) => o.enabled).length,
    },
    operatorStats: operators.map((o) => {
      const a = activity.rows.find((r) => r.actor_operator_id === o.id);
      return {
        id: o.id,
        displayName: o.displayName,
        role: o.role,
        enabled: o.enabled,
        assigned: queue.leads.filter((l) => l.work?.assignedOperatorId === o.id)
          .length,
        callsToday: a?.calls_today ?? 0,
        answeredToday: a?.answered_today ?? 0,
        interestedToday: a?.interested_today ?? 0,
        wonToday: a?.won_today ?? 0,
        callbacksDue: queue.leads.filter(
          (l) =>
            l.work?.assignedOperatorId === o.id &&
            isFollowupDueToday(l.work, now),
        ).length,
        lastActivityAt: iso(a?.last_activity_at ?? null),
      };
    }),
    operators,
    leads: queue.leads,
    sourceLabels: [
      ...new Set(queue.leads.flatMap((lead) => lead.sourceLabels)),
    ],
    settings: queue.settings,
    generatedAt: queue.generatedAt,
  };
}
const activityEvents: Record<CallActivityKind, string> = {
  all: "e.actor_type<>'system'",
  calls: "e.actor_type<>'system' AND e.event_type='outcome_saved'",
  taken: "e.actor_type<>'system' AND e.event_type IN ('claimed','reassigned','released')",
  emails: "e.actor_type<>'system' AND e.event_type='email_outreach_marked'",
  notes: "e.actor_type<>'system' AND e.event_type IN ('note_updated','urgent_toggled','dnc_toggled')",
};
const activityDays = `e.created_at >= ($1::date)::timestamp AT TIME ZONE 'Asia/Tbilisi'
  AND e.created_at < ($2::date + 1)::timestamp AT TIME ZONE 'Asia/Tbilisi'`;
/** Who called how many times and what they did, for any days. Reads the call history only, so
    it does not wait for the list of companies. */
export async function loadCallActivity(
  input: unknown,
): Promise<CallActivityResponse> {
  const filters = callActivityFiltersSchema.parse(input);
  const { from, to, operator, outcome, page } = filters;
  // A result belongs to a call, so choosing one leaves only calls.
  const kind = outcome === 'all' ? filters.kind : 'calls';
  const who = `($3='all' OR ($3='admin' AND e.actor_type='admin') OR e.actor_operator_id::text=$3)`;
  const [people, list] = await Promise.all([
    db().query<{
      id: string;
      name: string;
      outcomes: Partial<Record<CallOutcome, number>>;
      companies: number;
      actions: number;
      last_at: Date;
    }>(
      `WITH acts AS (
        SELECT CASE WHEN e.actor_type='admin' THEN 'admin' ELSE COALESCE(e.actor_operator_id::text,e.actor_name) END AS id,
          e.actor_name,e.employer_key,e.created_at,
          CASE WHEN e.event_type='outcome_saved' THEN ${finalOutcome} END AS result
        FROM call_lead_events e WHERE ${activityEvents.all} AND ${activityDays}
      )
      SELECT a.id,(array_agg(a.actor_name ORDER BY a.created_at DESC))[1] AS name,
        (SELECT COALESCE(jsonb_object_agg(o.result,o.n),'{}'::jsonb) FROM (SELECT b.result,count(*)::int AS n
          FROM acts b WHERE b.id=a.id AND b.result IS NOT NULL GROUP BY b.result) o) AS outcomes,
        count(DISTINCT a.employer_key) FILTER (WHERE a.result IS NOT NULL)::int AS companies,
        count(*)::int AS actions,max(a.created_at) AS last_at
      FROM acts a GROUP BY a.id`,
      [from, to],
    ),
    db().query<Record<string, unknown> & { total: number }>(
      `SELECT x.*,l.company_name_snapshot AS company,count(*) OVER ()::int AS total FROM (
        SELECT e.id,e.employer_key,e.actor_type,e.actor_operator_id,e.actor_name,e.event_type,
          CASE WHEN e.event_type='outcome_saved' THEN ${finalOutcome} ELSE e.outcome END AS outcome,
          e.outcome AS first_outcome,e.rejection_reason,e.followup_at,e.next_step,e.note,e.meta,e.created_at
        FROM call_lead_events e WHERE ${activityEvents[kind]} AND ${activityDays} AND ${who}
      ) x JOIN call_leads l ON l.employer_key=x.employer_key
      WHERE $4::text[] IS NULL OR x.outcome=ANY($4)
      ORDER BY x.created_at DESC,x.id DESC LIMIT ${CALL_ACTIVITY_PAGE} OFFSET $5`,
      [
        from,
        to,
        operator,
        outcome === 'all' ? null : activityOutcomes(outcome),
        page * CALL_ACTIVITY_PAGE,
      ],
    ),
  ]);
  return {
    filters: { ...filters, kind },
    people: people.rows.map((row) => ({
      id: row.id,
      name: row.name,
      outcomes: row.outcomes,
      companies: row.companies,
      actions: row.actions,
      lastAt: row.last_at.toISOString(),
    })),
    total: list.rows[0]?.total ?? 0,
    events: list.rows.map(({ total: _total, ...row }) =>
      camel<CallActivityEvent>(row),
    ),
  };
}
export async function createCallOperator(input: unknown) {
  const data = adminCreateOperatorSchema.parse(input),
    temporaryPassword = newOperatorTempPassword(),
    hash = await hashCallPassword(temporaryPassword);
  try {
    const operator = await transaction(async (c) => {
      const row = (
        await c.query(
          `INSERT INTO call_operators(username,display_name,role,password_hash) VALUES($1,$2,$3,$4) RETURNING ${operatorColumns}`,
          [data.username, data.displayName, data.role, hash],
        )
      ).rows[0];
      const operator = camel<CallOperatorPublic>(row);
      await audit(c, 'call_operator.created', adminCallActor, operator);
      return operator;
    });
    return { operator, temporaryPassword };
  } catch (error) {
    if ((error as { code?: string }).code === '23505')
      throw new ApiError('მომხმარებლის სახელი უკვე დაკავებულია.', 409);
    throw error;
  }
}
export async function updateCallOperator(
  input: unknown,
): Promise<CallOperatorPublic> {
  const data = adminUpdateOperatorSchema.parse(input);
  return transaction(async (c) => {
    const current = (
      await c.query(
        `SELECT ${operatorColumns} FROM call_operators WHERE id=$1 FOR UPDATE`,
        [data.id],
      )
    ).rows[0];
    if (!current) throw new ApiError('ოპერატორი ვერ მოიძებნა.', 404);
    checkVersion(current.version, data.expectedVersion);
    const row = (
      await c.query(
        `UPDATE call_operators SET display_name=$2,role=$3,enabled=$4,version=version+1,updated_at=now() WHERE id=$1 RETURNING ${operatorColumns}`,
        [data.id, data.displayName, data.role, data.enabled],
      )
    ).rows[0];
    if (!data.enabled)
      await c.query('DELETE FROM call_operator_sessions WHERE operator_id=$1', [
        data.id,
      ]);
    const operator = camel<CallOperatorPublic>(row);
    await audit(c, 'call_operator.updated', adminCallActor, operator);
    return operator;
  });
}
export async function resetCallOperatorPassword(input: unknown) {
  const data = adminResetPasswordSchema.parse(input),
    temporaryPassword = newOperatorTempPassword(),
    hash = await hashCallPassword(temporaryPassword);
  const operator = await transaction(async (c) => {
    const current = (
      await c.query(
        'SELECT version FROM call_operators WHERE id=$1 FOR UPDATE',
        [data.id],
      )
    ).rows[0];
    if (!current) throw new ApiError('ოპერატორი ვერ მოიძებნა.', 404);
    checkVersion(current.version, data.expectedVersion);
    const row = (
      await c.query(
        `UPDATE call_operators SET password_hash=$2,must_change_password=true,version=version+1,updated_at=now() WHERE id=$1 RETURNING ${operatorColumns}`,
        [data.id, hash],
      )
    ).rows[0];
    await c.query('DELETE FROM call_operator_sessions WHERE operator_id=$1', [
      data.id,
    ]);
    await audit(c, 'call_operator.password_reset', adminCallActor, {
      operatorId: data.id,
    });
    return camel<CallOperatorPublic>(row);
  });
  return { operator, temporaryPassword };
}
export async function adminReassignLead(input: unknown) {
  const data = adminReassignLeadSchema.parse(input),
    lead = await getCallLeadDetail(adminCallActor, data.employerKey);
  await transaction(async (c) => {
    const work = await locked(c, data.employerKey);
    checkVersion(work?.version ?? 0, data.expectedVersion);
    const target = data.operatorId
      ? (
          await c.query(
            'SELECT id,display_name FROM call_operators WHERE id=$1 AND enabled FOR SHARE',
            [data.operatorId],
          )
        ).rows[0]
      : null;
    if (data.operatorId && !target)
      throw new ApiError('აქტიური ოპერატორი ვერ მოიძებნა.', 404);
    if (!work && data.operatorId === null)
      throw new ApiError('ეს კომპანია ჯერ არავისზეა გადანაწილებული.', 400);
    if (!work) await insertLead(c, lead, adminCallActor);
    await c.query(
      'UPDATE call_leads SET assigned_operator_id=$2,assigned_actor_label=$3,assigned_is_admin=false,claimed_at=CASE WHEN $2::uuid IS NULL THEN NULL ELSE now() END,version=version+1,updated_by=$4,updated_at=now() WHERE employer_key=$1',
      [
        data.employerKey,
        data.operatorId,
        target?.display_name ?? '',
        adminCallActor.displayName,
      ],
    );
    await event(
      c,
      data.employerKey,
      adminCallActor,
      data.operatorId ? 'reassigned' : 'released',
      { note: data.note ?? '' },
      {
        operatorId: data.operatorId,
        previousOperatorId: work?.assignedOperatorId ?? null,
      },
    );
    await audit(c, 'call_lead.reassigned', adminCallActor, data);
  });
  return getCallLeadDetail(adminCallActor, data.employerKey);
}
export async function updateCallQueueSettings(
  input: unknown,
): Promise<CallQueueSettings> {
  const data = adminUpdateSettingsSchema.parse(input);
  return transaction(async (c) => {
    const current = (
      await c.query(
        'SELECT version FROM call_queue_settings WHERE id=1 FOR UPDATE',
      )
    ).rows[0];
    checkVersion(current.version, data.expectedVersion);
    const row = (
      await c.query(
        'UPDATE call_queue_settings SET default_recent_days=$1,require_phone_for_new=$2,call_script_hint=$3,version=version+1,updated_at=now() WHERE id=1 RETURNING *',
        [data.defaultRecentDays, data.requirePhoneForNew, data.callScriptHint],
      )
    ).rows[0];
    const settings = camel<CallQueueSettings>(row);
    await audit(c, 'call_settings.updated', adminCallActor, settings);
    return settings;
  });
}

export async function loadCallEmails(
  actor: CallActor,
  options?: Partial<CallEmailFilters> & { now?: Date },
): Promise<AdminCallEmailsResponse> {
  const { segment, ...filters } = callEmailFiltersSchema.parse(options ?? {});
  const { queue, suppressedKeys, suppressedEmails, suppressedNames } =
    await loadCallQueueInternal(actor, { ...options, summaryOnly: true });
  const result = buildCallEmailSegments(queue.leads, {
    ...filters,
    now: options?.now,
    suppressedKeys,
    suppressedEmails,
    suppressedNames,
  });
  return {
    segment: segment as CallEmailSegment,
    filters,
    counts: result.counts,
    excludedDncOrRejected: result.excludedDncOrRejected,
    excludedSuppressed: result.excludedSuppressed,
    rows: result.bySegment[segment as CallEmailSegment],
    generatedAt: queue.generatedAt,
  };
}

export async function loadAdminCallEmails(
  segmentInput?: string | null,
  options?: Partial<CallEmailFilters> & { now?: Date },
): Promise<AdminCallEmailsResponse> {
  return loadCallEmails(adminCallActor, {
    ...options,
    segment: (segmentInput ||
      options?.segment ||
      'all_eligible') as CallEmailSegment,
  });
}

export async function markCallEmailOutreach(actor: CallActor, input: unknown) {
  checkActor(actor);
  const data = markEmailOutreachSchema.parse(input);
  const { queue, hydrate } = await loadCallQueueInternal(actor, { summaryOnly: true });
  const leads = new Map(queue.leads.map((lead) => [lead.employerKey, lead]));
  const keys = [...new Set(data.employerKeys)].sort();
  for (const key of keys) {
    const lead = leads.get(key);
    if (!lead) throw new ApiError('განმთავსებელი ვერ მოიძებნა.', 404);
    if (data.sent && !buildCallEmailSegments([lead]).counts.all_eligible)
      throw new ApiError(
        'განმთავსებლის ელფოსტა გაგზავნისთვის დაშვებული არ არის.',
        400,
      );
  }
  await transaction(async (c) => {
    for (const key of keys) {
      const lead = leads.get(key)!;
      const work = await locked(c, key);
      if (!work) {
        if (!data.sent) continue;
        await hydrate([lead], c);
        await c.query(
          `INSERT INTO call_leads(employer_key,company_name_snapshot,phone_snapshot,email_snapshot,last_vacancies_snapshot,assigned_operator_id,assigned_is_admin,status,email_outreach_sent_at,email_outreach_sent_by,email_outreach_count,updated_by)
          VALUES($1,$2,$3,$4,$5,NULL,false,'in_progress',now(),$6,1,$6)`,
          [
            key,
            lead.company,
            lead.phones[0] ?? '',
            lead.emails[0] ?? '',
            JSON.stringify(lead.vacancies),
            actor.displayName,
          ],
        );
      } else {
        if (
          data.sent &&
          (work.doNotContact ||
            work.outcome === 'უარი' ||
            work.outcome === 'აღარ დავუკავშირდეთ')
        )
          throw new ApiError('განმთავსებელთან დაკავშირება შეზღუდულია.', 409);
        await c.query(
          `UPDATE call_leads SET email_outreach_sent_at=CASE WHEN $2 THEN now() ELSE NULL END,
          email_outreach_sent_by=CASE WHEN $2 THEN $3 ELSE '' END,
          email_outreach_count=email_outreach_count+CASE WHEN $2 THEN 1 ELSE 0 END,
          version=version+1,updated_at=now(),updated_by=$3 WHERE employer_key=$1`,
          [key, data.sent, actor.displayName],
        );
      }
      await event(
        c,
        key,
        actor,
        'email_outreach_marked',
        { note: data.note ?? '' },
        { sent: data.sent },
      );
    }
  });
  return { employerKeys: keys, sent: data.sent };
}
