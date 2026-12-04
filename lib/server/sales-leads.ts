import type { Client, Pool, PoolClient } from 'pg';
import { companyKey } from '../company-key';
import {
  employerIdentity,
  employerKey,
  employerSlug,
  mergedIdentities,
} from '../employer-identity';
import {
  extractContactsFromJob,
  isPublicSectorEmployer,
  isSuppressedEmployer,
  isTestEmployer,
  scoreSalesLead,
  type RawJobLeadFact,
  type RawJobLeadLink,
  type SalesLead,
} from '../sales-leads';
import { siteUrl, vacancyUrl } from '../seo';
import { db } from './db';

type Queryable = Pick<Client | Pool | PoolClient, 'query'>;

export type SalesLeadsReport = {
  generatedAt: string;
  leads: SalesLead[];
  stats: {
    totalCandidatesSeen: number;
    excludedSuppressed: number;
    excludedPublicSector: number;
    excludedTestOrInvalid: number;
    commercialTotal: number;
    withPhone: number;
    withEmail: number;
    withBothContacts: number;
    withAnyContact: number;
    byTier: Record<string, number>;
    bySegment: Record<string, number>;
  };
};

type JobRow = {
  id: string;
  status: string;
  active: boolean;
  company: string;
  title: string;
  city: string;
  category: string;
  logo_url: string;
  source_url: string;
  source_name: string;
  desc_emails: string[] | null;
  desc_phones: string[] | null;
  facts: RawJobLeadFact[] | null;
  application_links: RawJobLeadLink[] | null;
  created_at: Date;
  published_at: Date | null;
  source_ids: string[] | null;
};

type AnalyticsRow = {
  job_id: string;
  views_30d: number;
  actions_30d: number;
  views_total: number;
  actions_total: number;
};

type SwipeRow = {
  job_id: string;
  sent_cvs: number;
  recipients: string[] | null;
};

type SubmissionRow = {
  job_id: string;
  company: string;
  notification_email: string | null;
  billing_email: string | null;
  paid_count: number;
};

type AccountRow = {
  company_key: string;
  email: string;
  phone: string;
  profile_name: string | null;
};

type EmployerAccumulator = {
  canonicalId: string;
  nameCounts: Map<string, number>;
  activeJobs: number;
  totalJobs: number;
  jobsLast30d: number;
  latestJobAt: Date | null;
  sources: Set<string>;
  emails: Set<string>;
  phones: Set<string>;
  categories: Map<string, number>;
  cities: Map<string, number>;
  views30d: number;
  viewsTotal: number;
  actions30d: number;
  actionsTotal: number;
  sentCvs: number;
  directSubmissions: number;
  paidInvoices: number;
  hasCompanyAccount: boolean;
  sampleJobUrls: { url: string; at: number; active: boolean }[];
  sampleSourceUrls: Set<string>;
  hasLogo: boolean;
};

function mapSourceNameToId(sourceName: string): string | null {
  const s = sourceName.trim().toLowerCase();
  if (!s) return null;
  if (s.includes('jobs.ge')) return 'jobs';
  if (s.includes('hr.gov.ge')) return 'hrgov';
  if (s.includes('hr.ge')) return 'hr';
  if (s.includes('ss.ge')) return 'ss';
  if (s.includes('awork.ge')) return 'awork';
  if (s.includes('myjobs.ge')) return 'myjobs';
  if (s.includes('joob.ge')) return 'joob';
  if (s.includes('worknet')) return 'worknet';
  if (s.includes('gancxadebebi')) return 'gancxadebebi';
  if (s.includes('dk.ge')) return 'dk';
  if (s.includes('infobatumi')) return 'infobatumi';
  if (s.includes('libertybank')) return 'liberty';
  if (s.includes('mushebi')) return 'mushebi';
  if (s.includes('jobx')) return 'jobx';
  return null;
}

export async function generateSalesLeads(
  executor?: Queryable,
  options?: { now?: Date },
): Promise<SalesLeadsReport> {
  const q = executor ?? db();
  const now = options?.now ?? new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const jobsRes = await q.query<JobRow>(`
      WITH job_sources AS (
        SELECT job_id, array_agg(DISTINCT source_id) AS source_ids
        FROM source_items
        WHERE job_id IS NOT NULL
        GROUP BY job_id
      )
      SELECT
        j.id,
        j.status,
        (
          j.status = 'published'
          AND j.published IS NOT NULL
          AND (
            COALESCE(j.published->>'deadline', '') = ''
            OR j.published->>'deadline' >= (now() AT TIME ZONE 'Asia/Tbilisi')::date::text
          )
        ) AS active,
        btrim(COALESCE(j.published->>'company', j.draft->>'company', '')) AS company,
        btrim(COALESCE(j.published->>'title', j.draft->>'title', '')) AS title,
        btrim(COALESCE(j.published->>'city', j.draft->>'city', '')) AS city,
        btrim(COALESCE(j.published->>'category', j.draft->>'category', '')) AS category,
        COALESCE(j.published->>'logoUrl', j.draft->>'logoUrl', '') AS logo_url,
        COALESCE(j.published->>'url', j.draft->>'url', '') AS source_url,
        COALESCE(j.published->>'source', j.draft->>'source', '') AS source_name,
        ARRAY(
          SELECT m[1]
          FROM regexp_matches(
            COALESCE(j.published->>'description', j.draft->>'description', ''),
            '[A-Za-z0-9.!#$%&''*+/=?^_\`{|}~-]+@[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)+',
            'g'
          ) m
        ) AS desc_emails,
        ARRAY(
          SELECT m[1]
          FROM regexp_matches(
            COALESCE(j.published->>'description', j.draft->>'description', ''),
            '(?:\\+?995[\\s.-]?)?(?:\\(?5[0-9]{2}\\)?[\\s.-]?[0-9]{2}[\\s.-]?[0-9]{2}[\\s.-]?[0-9]{2}|\\(?5[0-9]{2}\\)?[\\s.-]?[0-9]{3}[\\s.-]?[0-9]{3}|\\(?0?32\\)?[\\s.-]?2[0-9]{2}[\\s.-]?[0-9]{2}[\\s.-]?[0-9]{2})',
            'g'
          ) m
        ) AS desc_phones,
        COALESCE(
          (
            SELECT jsonb_agg(f)
            FROM jsonb_array_elements(COALESCE(j.published->'facts', j.draft->'facts', '[]'::jsonb)) f
            WHERE COALESCE(f->>'label', '') ~* 'ელფოსტ|email|მეილ|ტელეფონ|phone|ნომერ'
          ),
          '[]'::jsonb
        ) AS facts,
        COALESCE(j.published->'applicationLinks', j.draft->'applicationLinks', '[]'::jsonb) AS application_links,
        j.created_at,
        j.published_at,
        js.source_ids
      FROM jobs j
      LEFT JOIN job_sources js ON js.job_id = j.id
      WHERE j.status IN ('published', 'archived')
        AND COALESCE(j.published->>'company', j.draft->>'company', '') <> ''
    `);

  const decisionsRes = await q.query<{ a: string; b: string }>(
    `SELECT a, b FROM employer_decisions WHERE decision = 'merge'`,
  );

  const suppressionsRes = await q.query<{
    email: string | null;
    company_names: string[] | null;
    company_keys: string[] | null;
  }>(
    `SELECT email, company_names, company_keys FROM employer_suppressions WHERE active`,
  );

  const removalReqsRes = await q.query<{
    sender: string | null;
    company_names: string[] | null;
  }>(
    `SELECT sender, company_names FROM employer_removal_requests WHERE COALESCE(status, '') <> 'rejected'`,
  );

  const analyticsRes = await q.query<AnalyticsRow>(`
      WITH cutoff AS (
        SELECT COALESCE(min(created_at)::date, current_date) AS first_event_day
        FROM analytics_events
      ),
      recent AS (
        SELECT
          value AS job_id,
          count(*) FILTER (WHERE kind = 'view')::int AS views_30d,
          count(*) FILTER (WHERE kind IN ('apply', 'call', 'email', 'outbound'))::int AS actions_30d
        FROM analytics_events
        WHERE kind IN ('view', 'apply', 'call', 'email', 'outbound')
          AND value ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        GROUP BY value
      ),
      older AS (
        SELECT
          d.value AS job_id,
          COALESCE(sum(d.count) FILTER (WHERE d.kind = 'view'), 0)::int AS views_old,
          COALESCE(sum(d.count) FILTER (WHERE d.kind IN ('apply', 'call', 'email', 'outbound')), 0)::int AS actions_old
        FROM analytics_daily d, cutoff c
        WHERE d.day < c.first_event_day
          AND d.kind IN ('view', 'apply', 'call', 'email', 'outbound')
          AND d.value ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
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
    `);

  const swipeRes = await q.query<SwipeRow>(`
      SELECT
        job_id::text AS job_id,
        count(*)::int AS sent_cvs,
        array_agg(DISTINCT lower(recipient)) AS recipients
      FROM swipe_applications
      WHERE status = 'sent'
      GROUP BY job_id
    `);

  const submissionsRes = await q.query<SubmissionRow>(`
      SELECT
        s.job_id::text AS job_id,
        btrim(COALESCE(j.draft->>'company', j.published->>'company', '')) AS company,
        s.notification_email,
        (
          SELECT ie.payload->'to'->>0
          FROM job_invoices ji
          JOIN invoice_email_delivery ie ON ie.invoice_id = ji.id
          WHERE ji.job_id = s.job_id
          ORDER BY ji.created_at DESC
          LIMIT 1
        ) AS billing_email,
        (
          SELECT count(*)::int
          FROM job_invoices ji
          WHERE ji.job_id = s.job_id AND ji.status = 'paid'
        ) AS paid_count
      FROM job_submissions s
      JOIN jobs j ON j.id = s.job_id
      WHERE NOT s.is_test
    `);

  const accountsRes = await q
    .query<AccountRow>(`
      SELECT
        a.company_key,
        a.email,
        a.phone,
        NULLIF(btrim(COALESCE(p.name, '')), '') AS profile_name
      FROM company_accounts a
      LEFT JOIN company_profiles p ON p.company_key = a.company_key
      WHERE a.enabled
    `)
    .catch(() => ({ rows: [] as AccountRow[] }));

  // Build suppression sets (active suppressions + non-rejected removal requests)
  const suppressedKeys = new Set<string>();
  const suppressedEmails = new Set<string>();

  for (const s of suppressionsRes.rows) {
    if (s.email) suppressedEmails.add(s.email.trim().toLowerCase());
    for (const k of s.company_keys || []) {
      if (k) suppressedKeys.add(k.trim().toLowerCase());
    }
    for (const n of s.company_names || []) {
      const ek = employerKey(n);
      if (ek) suppressedKeys.add(ek);
      const ck = companyKey(n);
      if (ck) suppressedKeys.add(ck);
      suppressedKeys.add(n.trim().toLowerCase());
    }
  }
  for (const r of removalReqsRes.rows) {
    if (r.sender) {
      const emailMatch = r.sender.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
      if (emailMatch) suppressedEmails.add(emailMatch[0].toLowerCase());
    }
    for (const n of r.company_names || []) {
      const ek = employerKey(n);
      if (ek) suppressedKeys.add(ek);
      const ck = companyKey(n);
      if (ck) suppressedKeys.add(ck);
      suppressedKeys.add(n.trim().toLowerCase());
    }
  }

  // Merge graph from employer_decisions
  const rootOf = mergedIdentities(
    decisionsRes.rows.map((d) => [d.a, d.b] as const),
  );

  // Index auxiliary maps by job_id
  const analyticsByJob = new Map<string, AnalyticsRow>();
  for (const a of analyticsRes.rows) analyticsByJob.set(a.job_id, a);

  const swipeByJob = new Map<string, SwipeRow>();
  for (const sw of swipeRes.rows) swipeByJob.set(sw.job_id, sw);

  const submissionByJob = new Map<string, SubmissionRow>();
  for (const sub of submissionsRes.rows) submissionByJob.set(sub.job_id, sub);

  const accountsByKey = new Map<string, AccountRow[]>();
  for (const acc of accountsRes.rows) {
    const keys = [acc.company_key, employerKey(acc.company_key)];
    if (acc.profile_name) keys.push(employerKey(acc.profile_name));
    for (const k of keys) {
      if (!k) continue;
      const list = accountsByKey.get(k) || [];
      list.push(acc);
      accountsByKey.set(k, list);
    }
  }

  // Group jobs by canonical employer identity
  const employers = new Map<string, EmployerAccumulator>();
  let skippedNoIdentity = 0;

  for (const job of jobsRes.rows) {
    const sources = new Set<string>(job.source_ids || []);
    const mapped = mapSourceNameToId(job.source_name);
    if (mapped) sources.add(mapped);
    const sub = submissionByJob.get(job.id);
    if (sub) sources.add('jobx');

    const sourceList = [...sources];
    const hasLogo = job.logo_url.trim().length > 0;
    const rawIdentity = employerIdentity(job.company, sourceList, hasLogo);
    if (!rawIdentity) {
      skippedNoIdentity++;
      continue;
    }

    const canonicalId = rootOf(rawIdentity);
    let acc = employers.get(canonicalId);
    if (!acc) {
      acc = {
        canonicalId,
        nameCounts: new Map(),
        activeJobs: 0,
        totalJobs: 0,
        jobsLast30d: 0,
        latestJobAt: null,
        sources: new Set(),
        emails: new Set(),
        phones: new Set(),
        categories: new Map(),
        cities: new Map(),
        views30d: 0,
        viewsTotal: 0,
        actions30d: 0,
        actionsTotal: 0,
        sentCvs: 0,
        directSubmissions: 0,
        paidInvoices: 0,
        hasCompanyAccount: false,
        sampleJobUrls: [],
        sampleSourceUrls: new Set(),
        hasLogo: false,
      };
      employers.set(canonicalId, acc);
    }

    acc.nameCounts.set(job.company, (acc.nameCounts.get(job.company) || 0) + 1);
    acc.totalJobs += 1;
    if (job.active) acc.activeJobs += 1;
    if (hasLogo) acc.hasLogo = true;

    const jobTime = job.published_at || job.created_at;
    if (jobTime) {
      if (jobTime >= thirtyDaysAgo) acc.jobsLast30d += 1;
      if (!acc.latestJobAt || jobTime > acc.latestJobAt) acc.latestJobAt = jobTime;
    }

    for (const s of sourceList) acc.sources.add(s);

    if (job.category) {
      acc.categories.set(job.category, (acc.categories.get(job.category) || 0) + 1);
    }
    if (job.city) {
      acc.cities.set(job.city, (acc.cities.get(job.city) || 0) + 1);
    }

    const swipe = swipeByJob.get(job.id);
    const contacts = extractContactsFromJob({
      facts: job.facts,
      applicationLinks: job.application_links,
      extraEmails: [
        ...(job.desc_emails || []),
        sub?.notification_email,
        sub?.billing_email,
        ...(swipe?.recipients || []),
      ],
      extraPhones: job.desc_phones || [],
    });
    for (const e of contacts.emails) acc.emails.add(e);
    for (const p of contacts.phones) acc.phones.add(p);

    const analytics = analyticsByJob.get(job.id);
    if (analytics) {
      acc.views30d += analytics.views_30d;
      acc.viewsTotal += analytics.views_total;
      acc.actions30d += analytics.actions_30d;
      acc.actionsTotal += analytics.actions_total;
    }

    if (swipe) {
      acc.sentCvs += swipe.sent_cvs;
    }

    if (sub) {
      acc.directSubmissions += 1;
      acc.paidInvoices += sub.paid_count;
    }

    if (job.status === 'published' && job.title) {
      acc.sampleJobUrls.push({
        url: vacancyUrl({ id: job.id, title: job.title }),
        at: jobTime ? jobTime.getTime() : 0,
        active: job.active,
      });
    }
    if (job.source_url) acc.sampleSourceUrls.add(job.source_url);
  }

  // Match registered company accounts & score every eligible commercial employer
  const leads: SalesLead[] = [];
  let excludedSuppressed = 0;
  let excludedPublicSector = 0;
  let excludedTestOrInvalid = 0;

  for (const acc of employers.values()) {
    const sortedNames = [...acc.nameCounts.entries()].sort((a, b) => b[1] - a[1]);
    const canonicalName = sortedNames[0]?.[0] || acc.canonicalId;
    const aliases = sortedNames.slice(1).map(([name]) => name);
    const allNames = sortedNames.map(([name]) => name);
    const sourceList = [...acc.sources];

    // Attach registered account details if present
    for (const name of allNames) {
      const matched =
        accountsByKey.get(companyKey(name)) ||
        accountsByKey.get(employerKey(name)) ||
        accountsByKey.get(acc.canonicalId);
      if (matched) {
        acc.hasCompanyAccount = true;
        for (const m of matched) {
          const extra = extractContactsFromJob({
            extraEmails: [m.email],
            extraPhones: [m.phone],
          });
          for (const e of extra.emails) acc.emails.add(e);
          for (const p of extra.phones) acc.phones.add(p);
        }
      }
    }

    const emailList = [...acc.emails];
    const phoneList = [...acc.phones];

    // Re-sort contacts using extractContactsFromJob priority
    const prioritizedContacts = extractContactsFromJob({
      extraEmails: emailList,
      extraPhones: phoneList,
    });

    if (isSuppressedEmployer(allNames, prioritizedContacts.emails, suppressedKeys, suppressedEmails)) {
      excludedSuppressed++;
      continue;
    }

    if (isTestEmployer(canonicalName)) {
      excludedTestOrInvalid++;
      continue;
    }

    if (isPublicSectorEmployer(canonicalName, sourceList)) {
      excludedPublicSector++;
      continue;
    }

    const topCategories = [...acc.categories.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([c]) => c);
    const topCities = [...acc.cities.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([c]) => c);

    const sampleJobUrls = acc.sampleJobUrls
      .sort((a, b) => Number(b.active) - Number(a.active) || b.at - a.at)
      .slice(0, 3)
      .map((x) => x.url);

    const slug = employerSlug(canonicalName);
    const employerPageUrl = slug ? `${siteUrl}/companies/${slug}` : '';

    const scored = scoreSalesLead(
      {
        key: acc.canonicalId,
        company: canonicalName,
        aliases,
        activeJobs: acc.activeJobs,
        totalJobs: acc.totalJobs,
        jobsLast30d: acc.jobsLast30d,
        latestJobAt: acc.latestJobAt,
        sources: sourceList,
        emails: prioritizedContacts.emails,
        phones: prioritizedContacts.phones,
        categories: topCategories,
        cities: topCities,
        views30d: acc.views30d,
        viewsTotal: acc.viewsTotal,
        actions30d: acc.actions30d,
        actionsTotal: acc.actionsTotal,
        sentCvs: acc.sentCvs,
        directSubmissions: acc.directSubmissions,
        paidInvoices: acc.paidInvoices,
        hasCompanyAccount: acc.hasCompanyAccount,
        sampleJobUrls,
        sampleSourceUrls: [...acc.sampleSourceUrls].slice(0, 3),
        employerPageUrl,
      },
      now,
    );

    leads.push(scored);
  }

  // Sort highest probability first
  leads.sort(
    (a, b) =>
      b.score - a.score ||
      b.sentCvs - a.sentCvs ||
      b.actions30d - a.actions30d ||
      b.activeJobs - a.activeJobs ||
      b.views30d - a.views30d ||
      a.company.localeCompare(b.company, 'ka'),
  );

  const byTier: Record<string, number> = {};
  const bySegment: Record<string, number> = {};
  let withPhone = 0;
  let withEmail = 0;
  let withBothContacts = 0;
  let withAnyContact = 0;

  for (const lead of leads) {
    byTier[lead.tier] = (byTier[lead.tier] || 0) + 1;
    bySegment[lead.segment] = (bySegment[lead.segment] || 0) + 1;
    const p = lead.phones.length > 0;
    const e = lead.emails.length > 0;
    if (p) withPhone++;
    if (e) withEmail++;
    if (p && e) withBothContacts++;
    if (p || e) withAnyContact++;
  }

  return {
    generatedAt: now.toISOString(),
    leads,
    stats: {
      totalCandidatesSeen: employers.size + skippedNoIdentity,
      excludedSuppressed,
      excludedPublicSector,
      excludedTestOrInvalid: excludedTestOrInvalid + skippedNoIdentity,
      commercialTotal: leads.length,
      withPhone,
      withEmail,
      withBothContacts,
      withAnyContact,
      byTier,
      bySegment,
    },
  };
}
