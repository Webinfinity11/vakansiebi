import { randomUUID } from 'node:crypto';
import { telephoneNumber } from '../vacancy-details';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import {
  removalCompanyKeys,
  removalTerms,
  type RemovalMatch,
  type RemovalPreview,
} from '../employer-removal-input';
import { db, transaction } from './db';
import { ApiError } from './auth';
import { clearPublicJobsCache } from './jobs';
import { enqueueIndexingNotifications } from './indexing-queue';
import { vacancyUrl } from '../seo';

export const removalInput = z.object({
  email: z
    .email()
    .max(254)
    .transform((v) => v.toLowerCase())
    .optional(),
  companyNames: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
  sourceUrls: z.array(z.url().max(2000)).max(200).default([]),
  phones: z
    .array(
      z.string().trim().max(40)
        .refine(
          (value) => telephoneNumber(value) !== null,
          'მიუთითე სწორი ქართული ნომერი',
        )
        .transform((value) => telephoneNumber(value)!),
    )
    .max(20)
    .default([])
    .transform((values) => [...new Set(values)]),
  reason: z.string().trim().min(3).max(1000),
  evidence: z.string().max(4000).default(''),
});

// Match the target rule first; avoid evaluating every active suppression for every job.
// CASE skips the costly email regexp entirely for name-only blocks.
const matchesRemoval = (value: 'draft' | 'published') => `(
  employer_removal_key(${value}->>'company')=ANY($1::text[])
  OR ${value}->>'url'=ANY($3::text[])
  OR CASE WHEN $2::text IS NOT NULL THEN $2 IN (
    SELECT lower(m[1]) FROM regexp_matches(${value}::text,
      '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+[.][A-Za-z]{2,}', 'g') m
  ) ELSE false END
  OR CASE WHEN cardinality($4::text[])>0 THEN employer_vacancy_phones(${value}) && $4::text[] ELSE false END
)`;
const matchingJobs = `(${matchesRemoval('draft')} OR ${matchesRemoval('published')})`;

export async function previewEmployerRemoval(
  input: unknown,
): Promise<RemovalPreview> {
  const data = removalInput.omit({ reason: true, evidence: true })
    .extend({ ruleId: z.uuid().optional() }).parse(input);
  const keys = removalCompanyKeys(data.companyNames);
  // An email block merges into the existing rule, including when reactivating it.
  const prior = data.ruleId
    ? (await db().query(
        'SELECT email,company_keys,source_urls,phones,allowed_source_hosts FROM employer_suppressions WHERE id=$1 AND active',
        [data.ruleId],
      )).rows[0]
    : data.email
    ? (
        await db().query(
          'SELECT email,company_keys,source_urls,phones,allowed_source_hosts FROM employer_suppressions WHERE email=$1',
          [data.email],
        )
      ).rows[0]
    : undefined;
  if (data.ruleId && !prior) throw new ApiError('აქტიური ბლოკი ვერ მოიძებნა', 404);
  const rows = (
    await db().query(
      `
    SELECT coalesce(published->>'company',draft->>'company','') name,
      count(*)::int total,
      count(*) FILTER (WHERE status='published' AND published IS NOT NULL)::int published
    FROM jobs WHERE (
      (${matchesRemoval('draft')} AND NOT employer_source_allowed(draft,$5::text[]))
      OR (${matchesRemoval('published')} AND NOT employer_source_allowed(published,$5::text[]))
    )
    GROUP BY 1 ORDER BY 1`,
      [
        [...keys, ...(prior?.company_keys || [])],
        prior?.email || data.email || null,
        [...data.sourceUrls, ...(prior?.source_urls || [])],
        [...data.phones, ...(prior?.phones || [])],
        prior?.allowed_source_hosts || [],
      ],
    )
  ).rows as RemovalPreview['companies'];
  return {
    allowedSourceHosts: prior?.allowed_source_hosts || [],
    companies: rows,
    total: rows.reduce((n, r) => n + r.total, 0),
    published: rows.reduce((n, r) => n + r.published, 0),
  };
}

export async function suppressEmployer(
  input: unknown,
  actor = 'admin',
  connection?: PoolClient,
) {
  const data = removalInput.parse(input);
  const companyKeys = removalCompanyKeys(data.companyNames);
  if (
    !data.email && !companyKeys.length &&
    !data.sourceUrls.length && !data.phones.length
  )
    throw new ApiError(
      'მიუთითე ტელეფონი, კომპანიის მეილი, ზუსტი სახელი ან ვაკანსიის წყაროს ბმული',
    );
  const apply = async (c: PoolClient) => {
    // Serialise repeat requests from the same contact; reactivating a rule is explicit consent withdrawal.
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      `employer-removal:${data.email || companyKeys.join(',') || data.sourceUrls.join(',') || data.phones.join(',')}`,
    ]);
    const rule = (
      await c.query(
        `INSERT INTO employer_suppressions(id,email,company_names,company_keys,source_urls,reason,evidence,actor,phones)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT(email) DO UPDATE SET active=true,reason=excluded.reason,evidence=excluded.evidence,
         company_names=ARRAY(SELECT DISTINCT unnest(employer_suppressions.company_names||excluded.company_names)),
         company_keys=ARRAY(SELECT DISTINCT unnest(employer_suppressions.company_keys||excluded.company_keys)),
         phones=ARRAY(SELECT DISTINCT unnest(employer_suppressions.phones||excluded.phones)),
         source_urls=ARRAY(SELECT DISTINCT unnest(employer_suppressions.source_urls||excluded.source_urls)),updated_at=now()
       RETURNING id,email,company_keys,source_urls,phones`,
        [
          randomUUID(),
          data.email || null,
          data.companyNames,
          companyKeys,
          data.sourceUrls,
          data.reason,
          data.evidence,
          actor,
          data.phones,
        ],
      )
    ).rows[0];
    const jobs = await applySuppressionRule(c, rule);
    await c.query(
      `INSERT INTO audit_log(action,actor,after_data) VALUES('employer.suppressed',$1,$2)`,
      [
        actor,
        {
          id: rule.id,
          email: data.email,
          companyNames: data.companyNames,
          phones: data.phones,
          removed: jobs.length,
          reason: data.reason,
        },
      ],
    );
    return { id: rule.id as string, removed: jobs.length };
  };
  const result = connection
    ? await apply(connection)
    : await transaction(apply);
  if (!connection) clearPublicJobsCache();
  return result;
}

type SuppressionRule = {
  id: string; email: string | null; company_keys: string[];
  source_urls: string[]; phones: string[];
};
async function applySuppressionRule(c: PoolClient, rule: SuppressionRule) {
    const jobs = (
      await c.query(
        `WITH candidates AS MATERIALIZED (
          SELECT id,draft,published,employer_suppression_id FROM jobs
          WHERE employer_suppression_id=$5 OR ${matchingJobs}
        ), matched AS MATERIALIZED (
          SELECT id FROM candidates
          WHERE employer_suppression_id=$5 OR employer_suppression_for(draft)=$5 OR employer_suppression_for(published)=$5
        )
        SELECT j.id,j.draft,j.status,j.published FROM jobs j JOIN matched m ON m.id=j.id
        ORDER BY j.id FOR UPDATE OF j`,
        [rule.company_keys, rule.email, rule.source_urls, rule.phones, rule.id],
      )
    ).rows;
    if (jobs.length)
      await c.query(
        `UPDATE jobs SET employer_suppression_id=$1,version=version+1,updated_at=now()
       WHERE id=ANY($2::uuid[])`,
        [rule.id, jobs.map((j) => j.id)],
      );
    await enqueueIndexingNotifications(
      jobs.map((j) => ({
        url: vacancyUrl(
          j.published ? { ...j.published, id: j.id } : { ...j.draft, id: j.id },
        ),
        type: 'URL_DELETED' as const,
      })),
      c,
    );
  return jobs;
}

/** Replace what a block matches; its identity, evidence and source exemptions stay. */
export async function updateEmployerRule(input: unknown, actor = 'admin') {
  const data = removalInput
    .pick({ email: true, companyNames: true, phones: true, sourceUrls: true })
    .extend({ id: z.uuid() })
    .parse(input);
  const companyKeys = removalCompanyKeys(data.companyNames);
  if (
    !data.email &&
    !companyKeys.length &&
    !data.phones.length &&
    !data.sourceUrls.length
  )
    throw new ApiError('ბლოკში ერთი პირობა მაინც უნდა დარჩეს. სხვა შემთხვევაში მოხსენი ბლოკი.');
  const result = await transaction(async (c) => {
    const prior = (
      await c.query(
        'SELECT id,email,company_names,phones,source_urls FROM employer_suppressions WHERE id=$1 AND active FOR UPDATE',
        [data.id],
      )
    ).rows[0];
    if (!prior) throw new ApiError('აქტიური ბლოკი ვერ მოიძებნა', 404);
    if (
      data.email &&
      (
        await c.query(
          'SELECT 1 FROM employer_suppressions WHERE email=$1 AND id<>$2',
          [data.email, data.id],
        )
      ).rowCount
    )
      throw new ApiError('ეს მეილი სხვა ბლოკშია');
    const rule = (
      await c.query(
        `UPDATE employer_suppressions SET email=$2,company_names=$3,company_keys=$4,phones=$5,source_urls=$6,updated_at=now()
        WHERE id=$1 RETURNING id,email,company_keys,source_urls,phones`,
        [
          data.id,
          data.email ?? null,
          data.companyNames,
          companyKeys,
          data.phones,
          data.sourceUrls,
        ],
      )
    ).rows[0] as SuppressionRule;
    const jobs = await applySuppressionRule(c, rule);
    const { id, ...after } = data;
    await c.query(
      "INSERT INTO audit_log(action,actor,before_data,after_data) VALUES('employer.rule_updated',$1,$2,$3)",
      [actor, prior, { id, ...after }],
    );
    return {
      id: data.id,
      removed: jobs.filter((job) => job.status !== 'rejected').length,
    };
  });
  clearPublicJobsCache();
  return result;
}

/** Turn a lifted block on again with the conditions it had. */
export async function reactivateEmployerRule(input: string, actor = 'admin') {
  const id = z.uuid().parse(input);
  const result = await transaction(async (c) => {
    const rule = (
      await c.query(
        `UPDATE employer_suppressions SET active=true,updated_at=now() WHERE id=$1
        RETURNING id,email,company_keys,source_urls,phones`,
        [id],
      )
    ).rows[0] as SuppressionRule | undefined;
    if (!rule) throw new ApiError('ბლოკი ვერ მოიძებნა', 404);
    const jobs = await applySuppressionRule(c, rule);
    await c.query(
      "INSERT INTO audit_log(action,actor,after_data) VALUES('employer.suppressed',$1,$2)",
      [actor, { id, removed: jobs.length, reactivated: true }],
    );
    return { id, removed: jobs.length };
  });
  clearPublicJobsCache();
  return result;
}

/** Lift a block; with `restore`, vacancies it took down that are still open go back live. */
export async function releaseEmployer(input: string, restore = false) {
  const id = z.uuid().parse(input);
  const restored = await transaction(async (c) => {
    const result = await c.query(
      'UPDATE employer_suppressions SET active=false,updated_at=now() WHERE id=$1 RETURNING id',
      [id],
    );
    if (!result.rowCount)
      throw new ApiError('ბლოკირების წესი ვერ მოიძებნა', 404);
    await c.query(
      'UPDATE jobs SET employer_suppression_id=NULL,version=version+1,updated_at=now() WHERE employer_suppression_id=$1',
      [id],
    );
    // Vacancies the importer turned away during the block may be read again.
    await c.query(
      `UPDATE source_items SET raw=NULL,content_hash=NULL,error=NULL,next_check_at=now()
      WHERE error='Employer opt-out' AND job_id IS NULL AND employer_suppression_for(raw) IS NULL`,
    );
    let live: { id: string; published: { title: string } }[] = [];
    if (restore) {
      // Rows from before the status was recorded count as live if they were ever published.
      // Another active block still wins: the table trigger rejects such a row again.
      live = (
        await c.query(
          `UPDATE jobs j SET status='published',published=j.draft,automation_paused=false,automation_reason=NULL,
            version=version+1,updated_at=now()
          FROM removed_vacancies r
          WHERE r.suppression_id=$1 AND r.job_id=j.id AND j.status='rejected' AND j.automation_reason='employer_opt_out'
            AND employer_suppression_for(j.draft) IS NULL
            AND CASE WHEN r.previous_status IS NULL THEN j.published_at IS NOT NULL ELSE r.previous_status='published' END
            AND (coalesce(j.draft->>'deadline','')='' OR j.draft->>'deadline'>=to_char((now() AT TIME ZONE 'Asia/Tbilisi')::date,'YYYY-MM-DD'))
            AND NOT EXISTS(SELECT 1 FROM company_job_ownership o JOIN company_profiles p USING(company_key)
              WHERE o.job_id=j.id AND (p.approval_status<>'approved' OR NOT EXISTS(
                SELECT 1 FROM company_accounts a WHERE a.company_key=p.company_key AND a.email_verified AND a.enabled)))
          RETURNING j.id,j.published`,
          [id],
        )
      ).rows;
      // The next removal has to be recorded afresh.
      await c.query(
        'DELETE FROM removed_vacancies WHERE job_id=ANY($1::uuid[])',
        [live.map((job) => job.id)],
      );
      await enqueueIndexingNotifications(
        live.map((job) => ({
          url: vacancyUrl({ ...job.published, id: job.id }),
          type: 'URL_UPDATED' as const,
        })),
        c,
      );
    }
    await c.query(
      "INSERT INTO audit_log(action,actor,after_data) VALUES('employer.unsuppressed','admin',$1)",
      [{ id, restored: live.length }],
    );
    return live.length;
  });
  clearPublicJobsCache();
  return { ok: true, restored };
}

const searchLimit = 300;
const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Live and waiting vacancies that belong to, name or share a contact with the employer. */
export async function searchRemovalVacancies(query: string) {
  const terms = removalTerms(query);
  const kinds = Object.values(terms);
  if (!kinds.some((list) => list.length))
    return { vacancies: [] as RemovalMatch[], blocked: 0, more: false };
  // Whole words from the left: "Evolution" finds "Evolution Georgia", never "Revolution".
  const words = terms.names.length
    ? `(^|[^[:alnum:]])(${terms.names
        .map((name) => name.split(/\s+/).map(escapeRegex).join('[[:space:]]+'))
        .join('|')})`
    : null;
  const ids = terms.urls.flatMap(
    (url) =>
      (/^https?:\/\/(?:www\.)?jobx\.ge\//i.test(url) &&
        url.match(
          /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
        )) ||
      [],
  );
  const rows = (
    await db().query(
      `WITH live AS MATERIALIZED (
        SELECT id,status,employer_suppression_id,coalesce(published,draft) v FROM jobs
        WHERE status IN ('published','pending') OR employer_suppression_id IS NOT NULL
      ), found AS (
        SELECT id,status,employer_suppression_id,v,CASE
          WHEN $1::text IS NOT NULL AND v->>'company' ~* $1 THEN 'company'
          WHEN EXISTS(SELECT 1 FROM unnest($2::text[]) mail WHERE strpos(lower(v::text),mail)>0
            AND mail IN (SELECT lower(m[1]) FROM regexp_matches(v::text,'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+[.][A-Za-z]{2,}','g') m))
            OR CASE WHEN cardinality($3::text[])>0 THEN employer_vacancy_phones(v) && $3::text[] ELSE false END THEN 'contact'
          WHEN v->>'url'=ANY($4::text[]) OR id=ANY($5::uuid[])
            OR EXISTS(SELECT 1 FROM source_items i WHERE i.job_id=live.id AND i.url=ANY($4::text[])) THEN 'link'
          WHEN $1::text IS NOT NULL AND concat_ws(' ',v->>'title',v->>'description') ~* $1 THEN 'mention'
        END AS match FROM live
      )
      SELECT id,v->>'title' title,coalesce(v->>'company','') company,coalesce(v->>'source','') source,
        coalesce(v->>'url','') url,status='published' published,match,employer_suppression_id IS NOT NULL blocked
      FROM found WHERE match IS NOT NULL
      ORDER BY array_position(ARRAY['company','contact','link','mention'],match),lower(v->>'company'),v->>'title',id`,
      [words, terms.emails, terms.phones, terms.urls, ids],
    )
  ).rows as (RemovalMatch & { blocked: boolean })[];
  const open = rows.filter((row) => !row.blocked);
  return {
    vacancies: open
      .slice(0, searchLimit)
      .map(({ blocked: _blocked, ...row }) => row) as RemovalMatch[],
    blocked: rows.length - open.length,
    more: open.length > searchLimit,
  };
}

/** One row per block, with the request behind it; requests still waiting come separately. */
export async function removalOverview() {
  const [rules, requests] = await Promise.all([
    db().query(
      `SELECT s.id,s.email,s.company_names "companyNames",s.source_urls "sourceUrls",s.phones,
        s.allowed_source_hosts "allowedSourceHosts",s.reason,s.evidence,s.active,s.created_at "createdAt",
        (SELECT count(*)::int FROM removed_vacancies v WHERE v.suppression_id=s.id) removed,
        (SELECT jsonb_build_object('sender',r.sender,'source',r.source,'excerpt',r.excerpt,'confirmationStatus',r.confirmation_status)
          FROM employer_removal_requests r WHERE r.suppression_id=s.id ORDER BY r.created_at DESC LIMIT 1) request
      FROM employer_suppressions s ORDER BY s.active DESC,s.updated_at DESC LIMIT 500`,
    ),
    db().query(
      `SELECT id,sender,excerpt,company_names "companyNames",note,created_at "createdAt"
      FROM employer_removal_requests WHERE status='review' ORDER BY created_at LIMIT 100`,
    ),
  ]);
  return { rules: rules.rows, requests: requests.rows };
}

export async function removedVacancies(ruleId: string) {
  return (
    await db().query(
      `SELECT id::text,snapshot->>'title' title,snapshot->>'company' company,snapshot->>'source' source,
        snapshot->>'url' url,removed_at "removedAt"
      FROM removed_vacancies WHERE suppression_id=$1 ORDER BY removed_at DESC,id DESC LIMIT 200`,
      [z.uuid().parse(ruleId)],
    )
  ).rows;
}

// Company names an admin can pick for a request whose sender matched none.
export async function searchRemovalCompanies(query: string) {
  const q = query.trim().slice(0, 100);
  if (q.length < 2) return [];
  return (
    await db().query(
      `SELECT draft->>'company' name, count(*)::int total,
        count(*) FILTER (WHERE status='published' AND published IS NOT NULL)::int published
      FROM jobs WHERE draft->>'company' ILIKE '%'||$1||'%' ESCAPE '\\'
      GROUP BY 1 ORDER BY 3 DESC,2 DESC,1 LIMIT 10`,
      [q.replace(/[\\%_]/g, (c) => `\\${c}`)],
    )
  ).rows as { name: string; total: number; published: number }[];
}
