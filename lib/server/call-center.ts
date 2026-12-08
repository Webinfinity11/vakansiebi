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
  type RawJobLeadLink,
} from '../sales-leads';
import { vacancyUrl } from '../seo';
import {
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
} from '../call-center';

// Explicit public projections keep password hashes and contact snapshots off responses.
const operatorColumns =
  'id,username,display_name,role,enabled,must_change_password,last_login_at,version,created_at';
const workColumns =
  'employer_key,assigned_operator_id,assigned_actor_label,assigned_is_admin,claimed_at,status,outcome,rejection_reason,attempt_count,no_answer_count,contact_name,contact_role,contact_email,extra_phone,next_step,followup_at,note,is_urgent,do_not_contact,last_call_at,email_outreach_sent_at,email_outreach_sent_by,email_outreach_count,version,updated_by,created_at,updated_at';
function camel<T>(row: Record<string, unknown>): T {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()),
      value instanceof Date ? value.toISOString() : value,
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

type JobData = {
  company?: string;
  title?: string;
  city?: string;
  source?: string;
  logoUrl?: string;
  deadline?: string;
  datePosted?: string;
  description?: string;
  facts?: RawJobLeadFact[];
  applicationLinks?: RawJobLeadLink[];
};
type JobRow = {
  id: string;
  status: string;
  published: JobData | null;
  draft: JobData;
  published_at: Date | null;
  source_ids: string[] | null;
  has_live_source: boolean | null;
  category: string;
  created_at: Date;
};
type StoredLead = CallLeadWork & {
  companyNameSnapshot: string;
  phoneSnapshot: string;
  emailSnapshot: string;
  lastVacanciesSnapshot: CallLeadVacancy[];
};
export async function loadCallQueue(
  actor: CallActor,
  options?: { now?: Date },
): Promise<CallQueueResponse> {
  checkActor(actor);
  const now = options?.now ?? new Date(),
    today = tbilisiDateString(now);
  const [
    jobs,
    decisions,
    suppressions,
    removals,
    swipes,
    submissions,
    accounts,
    stored,
    events,
    operators,
    settingsRows,
    analytics,
    invoices,
  ] = await Promise.all([
    db().query<JobRow>(
      `SELECT j.id,j.status,j.published,j.draft,COALESCE(j.published->>'category',j.draft->>'category','') AS category,j.created_at,COALESCE(j.published_at,j.created_at) AS published_at,s.source_ids,s.has_live_source FROM jobs j LEFT JOIN (SELECT job_id,array_agg(DISTINCT source_id) source_ids,bool_or(missing_since IS NULL) has_live_source FROM source_items WHERE job_id IS NOT NULL GROUP BY job_id) s ON s.job_id=j.id WHERE j.status IN ('published','archived')`,
    ),
    db().query<{ a: string; b: string }>(
      "SELECT a,b FROM employer_decisions WHERE decision='merge'",
    ),
    db().query<{
      email: string | null;
      company_names: string[] | null;
      company_keys: string[] | null;
    }>(
      'SELECT email,company_names,company_keys FROM employer_suppressions WHERE active',
    ),
    db().query<{ sender: string | null; company_names: string[] | null }>(
      "SELECT sender,company_names FROM employer_removal_requests WHERE COALESCE(status,'')<>'rejected'",
    ),
    db().query<{ job_id: string; sent_cvs: number; recipients: string[] }>(
      "SELECT job_id::text,count(*)::int sent_cvs,array_agg(DISTINCT recipient) recipients FROM swipe_applications WHERE status='sent' GROUP BY job_id",
    ),
    db().query<{ job_id: string; notification_email: string | null }>(
      'SELECT job_id::text,notification_email FROM job_submissions WHERE NOT is_test',
    ),
    db()
      .query<{
        company_key: string;
        email: string;
        phone: string;
        name: string;
      }>(
        "SELECT a.company_key,a.email,a.phone,COALESCE(p.name,'') name FROM company_accounts a LEFT JOIN company_profiles p ON p.company_key=a.company_key WHERE a.enabled",
      )
      .catch((error: { code?: string }) => {
        if (error.code === '42P01') return { rows: [] };
        throw error;
      }),
    db().query('SELECT * FROM call_leads'),
    db().query(
      `SELECT e.* FROM call_leads l CROSS JOIN LATERAL (SELECT * FROM call_lead_events WHERE employer_key=l.employer_key ORDER BY created_at DESC,id DESC LIMIT 15) e`,
    ),
    db().query(
      `SELECT ${operatorColumns} FROM call_operators ORDER BY display_name`,
    ),
    db().query('SELECT * FROM call_queue_settings WHERE id=1'),
    db()
      .query<{
        job_id: string;
        views_30d: number;
        actions_30d: number;
        views_total: number;
        actions_total: number;
      }>(`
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
    `)
      .catch((error: { code?: string }) => {
        if (error.code === '42P01') return { rows: [] };
        throw error;
      }),
    db()
      .query<{ job_id: string; paid_count: number }>(
        "SELECT job_id::text, count(*)::int AS paid_count FROM job_invoices WHERE status='paid' GROUP BY job_id",
      )
      .catch((error: { code?: string }) => {
        if (error.code === '42P01') return { rows: [] };
        throw error;
      }),
  ]);
  const settings = camel<CallQueueSettings>(settingsRows.rows[0]);
  const root = mergedIdentities(decisions.rows.map((d) => [d.a, d.b] as const));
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
  const suppressedKeys = new Set<string>(),
    suppressedEmails = new Set<string>();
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
    invoices.rows.map((r) => [r.job_id, r.paid_count]),
  );
  type Group = {
    entityType: CallLeadEntityType;
    categories: Set<string>;
    views30d: number;
    viewsTotal: number;
    actions30d: number;
    actionsTotal: number;
    paidInvoices: number;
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
  const groups = new Map<string, Group>();
  for (const job of jobs.rows) {
    const data = { ...job.draft, ...job.published },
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
      description: data.description,
      facts: data.facts,
      applicationLinks: data.applicationLinks,
      extraEmails: [...(swipe?.recipients ?? []), sub?.notification_email],
    });
    const hasLogo = !!data.logoUrl?.trim();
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
    if (subByJob.has(job.id)) group.directSubmissionsCount += 1;
    for (const s of sources) group.sources.add(s);
    if (entityType === 'individual') group.entityType = 'individual';
    if (job.category) group.categories.add(job.category);
    const metrics = analyticsByJob.get(job.id);
    group.views30d += metrics?.views_30d ?? 0;
    group.viewsTotal += metrics?.views_total ?? 0;
    group.actions30d += metrics?.actions_30d ?? 0;
    group.actionsTotal += metrics?.actions_total ?? 0;
    group.paidInvoices += invoicesByJob.get(job.id) ?? 0;
    if (
      new Date(job.published_at ?? job.created_at).getTime() >=
      now.getTime() - 30 * 86400000
    )
      group.jobsLast30d++;
    for (const p of contacts.phones) group.phones.add(p);
    for (const e of contacts.emails) group.emails.add(e);
    group.sentCvs += swipe?.sent_cvs ?? 0;
    const deadline = data.deadline ?? '';
    const active =
      job.status === 'published' &&
      job.published !== null &&
      (!deadline || deadline >= today) &&
      (job.has_live_source === null || job.has_live_source);
    group.vacancies.push({
      id: job.id,
      title: data.title ?? '',
      city: data.city ?? '',
      source: data.source ?? '',
      datePosted: /^\d{4}-\d{2}-\d{2}$/.test(job.published?.datePosted ?? '')
        ? job.published!.datePosted!
        : '',
      publishedAt: iso(job.published_at),
      deadline,
      url: vacancyUrl({ id: job.id, title: data.title ?? '' }),
      active,
    });
  }
  // Existing work keys are never rewritten by a merge or a refresh. History survives.
  for (const [key, w] of workByKey)
    if (!groups.has(key))
      groups.set(key, {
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
        phones: new Set(w.phoneSnapshot ? [w.phoneSnapshot] : []),
        emails: new Set(w.emailSnapshot ? [w.emailSnapshot] : []),
        sources: new Set(),
        vacancies: (w.lastVacanciesSnapshot ?? []).map((v) => ({
          ...v,
          active: false,
        })),
        sentCvs: 0,
        cities: new Set(),
        directSubmissionsCount: 0,
        hasCompanyAccount: false,
      });
  const leads: CallLeadItem[] = [];
  for (const [key, g] of groups) {
    for (const account of accounts.rows)
      if (
        [...g.names].some(
          (name) =>
            !!name &&
            ([companyKey(name), employerKey(name)].includes(
              account.company_key,
            ) ||
              (!!account.name &&
                employerKey(account.name) === employerKey(name))),
        )
      ) {
        g.hasCompanyAccount = true;
        const extra = extractContactsFromJob({
          extraEmails: [account.email],
          extraPhones: [account.phone],
        });
        extra.phones.forEach((p) => g.phones.add(p));
        extra.emails.forEach((e) => g.emails.add(e));
      }
    const work = workByKey.get(key) ?? null,
      activeJobsCount = g.vacancies.filter((v) => v.active).length;
    const contacts = extractContactsFromJob({
      extraEmails: [...g.emails],
      extraPhones: [...g.phones],
    });
    if (work?.contactEmail?.trim()) {
      const email =
        isUsableLeadEmail(work.contactEmail) ??
        work.contactEmail.trim().toLowerCase();
      contacts.emails = [
        email,
        ...contacts.emails.filter(
          (existing) => existing.toLowerCase() !== email,
        ),
      ];
    }
    if (work?.extraPhone.trim()) {
      const extraPhone =
        normalizeGeorgianPhone(work.extraPhone) ?? work.extraPhone.trim();
      g.phones.add(extraPhone);
      if (!contacts.phones.includes(extraPhone))
        contacts.phones.push(extraPhone);
    }
    if (
      (!work && !activeJobsCount) ||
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
      continue;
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
    const recentDate =
      latestDatePosted ??
      (latestPublishedAt
        ? tbilisiDateString(new Date(latestPublishedAt))
        : null);
    const isRecent =
      !!recentDate &&
      recentDate >= offsetTbilisiDate(-(settings.defaultRecentDays - 1), now) &&
      recentDate <= today;
    const priority = computeLeadPriority({
      work,
      activeJobsCount,
      nearestDeadline,
      sentCvs: g.sentCvs,
      isRecent,
      recentDays: settings.defaultRecentDays,
      now,
    });
    // Select only the public work fields, omitting stored snapshot internals.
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
    const scored = scoreSalesLead(
      {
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
      },
      now,
    );
    leads.push({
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
                TIER1_PAID_SOURCES.has(source) ||
                TIER2_PAID_SOURCES.has(source),
            )
            .map((source) => SOURCE_LABELS[source] ?? source),
        ),
      ],
      cities: [...g.cities],
      hasCompanyAccount: g.hasCompanyAccount,
      directSubmissionsCount: g.directSubmissionsCount,
      vacancies: g.vacancies.sort(
        (a, b) =>
          Number(b.active) - Number(a.active) ||
          b.datePosted.localeCompare(a.datePosted),
      ),
      activeJobsCount,
      totalJobsCount: g.vacancies.length,
      sentCvs: g.sentCvs,
      latestDatePosted,
      latestPublishedAt,
      nearestDeadline,
      isRecent,
      priorityKind: priority.kind,
      priorityLabel: priority.label,
      isUrgent: priority.isUrgent,
      duplicatePhoneCompanies: [],
      work: publicWork,
      events: eventByKey.get(key) ?? [],
    });
  }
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
  leads.sort(
    (a, b) =>
      order.indexOf(a.priorityKind) - order.indexOf(b.priorityKind) ||
      (a.work?.followupAt ?? 'z').localeCompare(b.work?.followupAt ?? 'z') ||
      (b.latestDatePosted ?? '').localeCompare(a.latestDatePosted ?? '') ||
      a.company.localeCompare(b.company, 'ka'),
  );
  return {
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
    generatedAt: now.toISOString(),
  };
}
export async function getCallLeadDetail(
  actor: CallActor,
  employerKey: string,
): Promise<CallLeadItem> {
  const lead = (await loadCallQueue(actor)).leads.find(
    (l) => l.employerKey === employerKey,
  );
  if (!lead) throw new ApiError('კომპანია ვერ მოიძებნა.', 404);
  lead.events = (
    await db().query(
      'SELECT * FROM call_lead_events WHERE employer_key=$1 ORDER BY created_at DESC,id DESC LIMIT 50',
      [employerKey],
    )
  ).rows.map((r) => camel<CallLeadEvent>(r));
  return lead;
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
  const queue = await loadCallQueue(actor);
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
    for (const candidate of queue.leads) {
      if (
        !isLeadNewCallable(candidate) ||
        !candidate.phones.length ||
        !leadMatchesDateFilter(candidate, opts.dateFilter) ||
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
      if (!work) await insertLead(c, candidate, actor);
      else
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
    const hasOutcome = data.outcome !== undefined && data.outcome !== null;
    const attemptCount = work!.attemptCount + (hasOutcome ? 1 : 0);
    const noAnswerCount =
      data.outcome === 'არ უპასუხა'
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
        data.outcome !== undefined,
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
      data.outcome === undefined ? 'note_updated' : 'outcome_saved',
      { outcome, followupAt, nextStep, note, rejectionReason },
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
}): Promise<AdminCallsOverviewResponse> {
  const now = options?.now ?? new Date();
  const queue = await loadCallQueue(adminCallActor, { now });
  const [operatorRows, eventRows, activity] = await Promise.all([
    db().query(
      `SELECT ${operatorColumns} FROM call_operators ORDER BY display_name`,
    ),
    db().query(
      'SELECT * FROM call_lead_events ORDER BY created_at DESC,id DESC LIMIT 50',
    ),
    db().query<{
      actor_operator_id: string | null;
      calls_today: number;
      answered_today: number;
      interested_today: number;
      won_today: number;
      last_activity_at: Date | null;
    }>(
      "SELECT actor_operator_id,count(*) FILTER (WHERE event_type='outcome_saved' AND (created_at AT TIME ZONE 'Asia/Tbilisi')::date=$1::date)::int calls_today,count(*) FILTER (WHERE event_type='outcome_saved' AND (created_at AT TIME ZONE 'Asia/Tbilisi')::date=$1::date AND outcome NOT IN ('არ უპასუხა','არასწორი ნომერი'))::int answered_today,count(*) FILTER (WHERE event_type='outcome_saved' AND (created_at AT TIME ZONE 'Asia/Tbilisi')::date=$1::date AND outcome IN ('დაინტერესდა','პრეზენტაცია უნდა'))::int interested_today,count(*) FILTER (WHERE event_type='outcome_saved' AND (created_at AT TIME ZONE 'Asia/Tbilisi')::date=$1::date AND outcome='შეკვეთა / დათანხმდა')::int won_today,max(created_at) last_activity_at FROM call_lead_events GROUP BY actor_operator_id",
      [tbilisiDateString(now)],
    ),
  ]);
  const operators = operatorRows.rows.map((r) => camel<CallOperatorPublic>(r));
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
    recentEvents: eventRows.rows.map((r) => camel<CallLeadEvent>(r)),
    settings: queue.settings,
    generatedAt: queue.generatedAt,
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
  const [queue, suppressions, removals] = await Promise.all([
    loadCallQueue(actor, options),
    db().query<{
      email: string | null;
      company_names: string[] | null;
      company_keys: string[] | null;
    }>(
      'SELECT email,company_names,company_keys FROM employer_suppressions WHERE active',
    ),
    db().query<{ sender: string | null; company_names: string[] | null }>(
      "SELECT sender,company_names FROM employer_removal_requests WHERE COALESCE(status,'')<>'rejected'",
    ),
  ]);
  const suppressedKeys = new Set<string>();
  const suppressedEmails = new Set<string>();
  const suppressedNames = new Set<string>();
  const addNames = (names: string[] | null) => {
    for (const name of names ?? []) {
      suppressedNames.add(name.trim().toLowerCase());
      suppressedKeys.add(employerKey(name));
      suppressedKeys.add(companyKey(name));
    }
  };
  for (const suppression of suppressions.rows) {
    if (suppression.email)
      suppressedEmails.add(suppression.email.trim().toLowerCase());
    for (const key of suppression.company_keys ?? [])
      suppressedKeys.add(key.trim().toLowerCase());
    addNames(suppression.company_names);
  }
  for (const removal of removals.rows) {
    for (const match of (removal.sender ?? '').matchAll(
      /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
    ))
      suppressedEmails.add(match[0].toLowerCase());
    addNames(removal.company_names);
  }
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
  const queue = await loadCallQueue(actor);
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
