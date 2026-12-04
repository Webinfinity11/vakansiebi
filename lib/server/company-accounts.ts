import { del } from '@vercel/blob';
import { companyTrusted } from './trusted-companies';
import { invoiceContact } from '../billing';
import { randomBytes } from 'node:crypto';
import { registrationSchema, invitationSchema, companyDetailsSchema } from '../company-registration';
import { companyPassword, type CompanyIdentity } from '../company-portal';
import { forgetCompanyTalent } from './company-candidates';
import {
  requireCompanyPortal,
  recordAttempt,
  digest,
  createCompanySession,
} from './company-auth';
import { z } from 'zod';
import type { PoolClient } from 'pg';
import { db, transaction } from './db';
import { ApiError } from './auth';
import { companyKey } from '../company-key';
import { companyUsername } from '../company-portal';
import { safeEmail } from '../application-contact';
import { isGenericCompanyName } from '../company-logo-identity';
import { hashCompanyPassword, newCompanyPassword } from './company-auth';
import { companySetupLink } from './company-setup';

export async function companyAccounts() {
  const rows = (
    await db().query(
      `WITH owned AS (
         SELECT o.company_key, j.id, j.status,
           (j.status='published' AND COALESCE(NULLIF(j.published->>'deadline',''),'9999') >= to_char(now() AT TIME ZONE 'Asia/Tbilisi','YYYY-MM-DD')) AS live
         FROM company_job_ownership o JOIN jobs j ON j.id=o.job_id
       ), applied AS (
         SELECT o.company_key, COALESCE(a.sent_at,a.created_at) AS at FROM swipe_applications a JOIN owned o ON o.id=a.job_id WHERE a.status='sent'
         UNION ALL SELECT o.company_key, c.first_at FROM resume_contacts c JOIN owned o ON o.id=c.job_id WHERE c.kind='cv'
       )
       SELECT a.id,a.company_key,p.name,a.username,a.email,a.enabled,a.must_change_password,a.version,
         p.approval_status,p.trusted_mode AS "trustedMode",p.registration_code,a.representative_name,a.position,a.phone,
         a.email_verified,p.cv_base_enabled AS "cvBaseEnabled",p.auto_sync_jobs AS "autoSyncJobs",a.role,a.created_at AS "createdAt",a.last_login_at AS "lastLoginAt",a.password_changed_at AS "passwordChangedAt",
         (SELECT count(DISTINCT v.entry)::int FROM company_cv_base_views v WHERE v.company_key=a.company_key AND v.created_at>now()-interval '30 days') AS "baseViews",
         (SELECT count(*)::int FROM owned o WHERE o.company_key=a.company_key) AS "jobs",
         (SELECT count(*)::int FROM owned o WHERE o.company_key=a.company_key AND o.live) AS "liveJobs",
         (SELECT count(*)::int FROM applied x WHERE x.company_key=a.company_key) AS "applications",
         (SELECT count(*)::int FROM applied x WHERE x.company_key=a.company_key AND x.at>now()-interval '30 days') AS "recentApplications",
         (SELECT count(*)::int FROM company_accounts t WHERE t.company_key=a.company_key) AS "team"
       FROM company_accounts a JOIN company_profiles p USING(company_key) ORDER BY a.created_at DESC LIMIT 500`,
    )
  ).rows;
  const trust = new Map<string, boolean>();
  for (const row of rows) {
    if (!trust.has(row.company_key)) trust.set(row.company_key, await companyTrusted(db(), row.company_key));
  }
  const aliases = new Map<string, string[]>();
  for (const a of (await db().query<{ company_key: string; alias_name: string }>(
    'SELECT company_key,alias_name FROM company_name_aliases ORDER BY created_at')).rows)
    aliases.set(a.company_key, [...(aliases.get(a.company_key) ?? []), a.alias_name]);
  return rows.map(row => ({ ...row, trusted: trust.get(row.company_key) ?? false, aliases: aliases.get(row.company_key) ?? [] }));
}
/** The vacancies an account owns, newest first, for the admin to see what attached. */
export async function companyAccountJobs(key: string) {
  const { rows } = await db().query(
    `SELECT j.id, COALESCE(j.published->>'title', j.draft->>'title', 'ვაკანსია') AS title,
       ${jobCompany} AS company, j.status, NULLIF(j.published->>'deadline','') AS deadline,
       j.published_at AS "publishedAt",
       (SELECT string_agg(DISTINCT s.name, ', ') FROM source_items si JOIN sources s ON s.id=si.source_id WHERE si.job_id=j.id) AS sources
     FROM company_job_ownership o JOIN jobs j ON j.id=o.job_id
     WHERE o.company_key=$1 ORDER BY j.published_at DESC NULLS LAST LIMIT 200`,
    [key],
  );
  return rows;
}
/* The longest run of letters or digits in a name: a cheap ILIKE pre-filter
   before the exact companyKey comparison, which SQL cannot reproduce. */
export function companyNameProbe(name: string) {
  return (name.normalize('NFKC').match(/[\p{L}\p{N}]+/gu) || []).reduce(
    (a, b) => (b.length > a.length ? b : a),
    '',
  );
}
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => '\\' + m);
const jobCompany = `COALESCE(NULLIF(btrim(j.published->>'company'),''),btrim(j.draft->>'company'))`;

/** Employer names already on the site, for linking a new account to one. */
export async function companySuggestions(query: string) {
  const probe = companyNameProbe(query);
  if (probe.length < 2) return [];
  const { rows } = await db().query(
    `SELECT ${jobCompany} AS name, count(*)::int AS jobs
       FROM jobs j
      WHERE j.status IN ('published','pending') AND ${jobCompany} ILIKE $1
      GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 40`,
    ['%' + likeEscape(probe) + '%'],
  );
  const merged = new Map<string, { name: string; jobs: number }>();
  for (const r of rows as { name: string; jobs: number }[]) {
    const key = companyKey(r.name);
    if (!key) continue;
    const hit = merged.get(key);
    if (hit) hit.jobs += r.jobs;
    else merged.set(key, { name: r.name, jobs: r.jobs });
  }
  const keys = [...merged.keys()];
  const taken = new Set(
    (
      await db().query(
        'SELECT DISTINCT company_key FROM company_accounts WHERE company_key=ANY($1::text[])',
        [keys],
      )
    ).rows.map((r) => r.company_key as string),
  );
  return keys
    .map((key) => ({ ...merged.get(key)!, hasAccount: taken.has(key) }))
    .sort((a, b) => b.jobs - a.jobs)
    .slice(0, 12);
}

/* Every live or waiting vacancy carrying one of the company's names (its own and any
   alias) that no other account owns. Returns how many were newly attached. */
async function assignCompanyJobs(c: PoolClient, key: string, names: string[]) {
  const keys = new Set(names.map(companyKey).filter(Boolean));
  keys.add(key);
  const probes = [...new Set(names.map(companyNameProbe).filter((p) => p.length >= 2))];
  if (!probes.length) return 0;
  const { rows } = await c.query(
    `SELECT j.id, ${jobCompany} AS name, o.company_key AS owner
       FROM jobs j LEFT JOIN company_job_ownership o ON o.job_id=j.id
      WHERE j.status IN ('published','pending') AND o.job_id IS NULL
        AND ${jobCompany} ILIKE ANY($1::text[])`,
    [probes.map((p) => '%' + likeEscape(p) + '%')],
  );
  const ids = (rows as { id: string; name: string }[])
    .filter((r) => keys.has(companyKey(r.name || '')))
    .map((r) => r.id);
  if (!ids.length) return 0;
  const result = await c.query(
    'INSERT INTO company_job_ownership(job_id,company_key) SELECT unnest($1::uuid[]),$2 ON CONFLICT DO NOTHING',
    [ids, key],
  );
  return result.rowCount || 0;
}
async function companyNames(c: PoolClient, key: string) {
  const { rows } = await c.query<{ name: string; alias: boolean }>(
    `SELECT name, false AS alias FROM company_profiles WHERE company_key=$1
     UNION ALL SELECT alias_name, true FROM company_name_aliases WHERE company_key=$1`,
    [key],
  );
  // A second company with the same name (key "name-2") does not take the
  // first one's vacancies by that name; only its own aliases attach jobs.
  return rows.filter((r) => r.alias || companyKey(r.name) === key).map((r) => r.name);
}
/* Vacancies that reach the site later under any of the company's names join its
   account the next time it opens the workspace. */
export async function syncCompanyJobs(key: string) {
  const client = await db().connect();
  try {
    return await assignCompanyJobs(client, key, await companyNames(client, key));
  } finally {
    client.release();
  }
}
/* Another spelling of a company joins it only if no other company already uses it. */
async function addAlias(c: PoolClient, key: string, name: string) {
  const alias = companyKey(name);
  if (!alias || isGenericCompanyName(name))
    throw new ApiError('მიუთითე კომპანიის სრული სახელი.');
  if (alias === key) return;
  const taken = await c.query(
    `SELECT 1 FROM company_accounts WHERE company_key=$1
     UNION ALL SELECT 1 FROM company_name_aliases WHERE alias_key=$1 AND company_key<>$2`,
    [alias, key],
  );
  if (taken.rowCount)
    throw new ApiError(`სახელი „${name}“ სხვა კომპანიის ანგარიშს ეკუთვნის.`, 409);
  await c.query(
    `INSERT INTO company_name_aliases(alias_key,company_key,alias_name) VALUES($1,$2,$3)
     ON CONFLICT (alias_key) DO NOTHING`,
    [alias, key, name.trim().slice(0, 160)],
  );
}

const createSchema = z.object({
  name: z.string().trim().min(2).max(160),
  username: companyUsername,
  email: z
    .string()
    .trim()
    .max(254)
    .refine((s) => !!safeEmail(s)),
  confirmed: z.literal(true),
  attachJobs: z.boolean().optional(),
  // Empty: a password is generated. Given: the admin hands it over themselves.
  password: z.preprocess((v) => (v === '' ? undefined : v), companyPassword.optional()),
  mustChangePassword: z.boolean().default(true),
  aliases: z.array(z.string().trim().min(2).max(160)).max(10).default([]),
  // The admin confirmed a second, different company with an existing name.
  sameName: z.boolean().optional(),
});
/* Exact reasons a new login cannot be created, checked before any write. */
async function loginTaken(c: PoolClient, email: string, username: string) {
  const { rows } = await c.query<{ field: string; name: string }>(
    `SELECT 'email' AS field, p.name FROM company_accounts a JOIN company_profiles p USING(company_key) WHERE lower(a.email)=lower($1)
     UNION ALL SELECT 'username', p.name FROM company_accounts a JOIN company_profiles p USING(company_key) WHERE a.username=$2
     LIMIT 2`,
    [email, username],
  );
  const email_ = rows.find((r) => r.field === 'email');
  if (email_)
    throw new ApiError(`ელფოსტა ${email} უკვე გამოყენებულია („${email_.name}“).`, 409);
  const user = rows.find((r) => r.field === 'username');
  if (user)
    throw new ApiError(`მომხმარებლის სახელი „${username}“ დაკავებულია („${user.name}“). შეცვალეთ „დამატებით“ ველში.`, 409);
}
export async function createCompanyAccount(input: unknown) {
  const data = createSchema.parse(input);
  let key = companyKey(data.name);
  if (!key || isGenericCompanyName(data.name))
    throw new ApiError('მიუთითე კომპანიის სრული სახელი.');
  const password = data.password ?? newCompanyPassword(),
    hash = await hashCompanyPassword(password),
    mustChange = data.password ? data.mustChangePassword : true;
  try {
    const account = await transaction(async (c) => {
      await loginTaken(c, data.email, data.username);
      const owned = await c.query(
        "SELECT 1 FROM company_accounts WHERE company_key=$1 AND role='owner'",
        [key],
      );
      if (owned.rowCount) {
        if (!data.sameName)
          throw new ApiError(
            `კომპანია „${data.name}“ უკვე არსებობს. ეს სხვა კომპანიაა იგივე სახელით?`,
            409,
            'same-name',
          );
        const base = key;
        for (let n = 2; ; n++) {
          key = `${base}-${n}`;
          const used = await c.query('SELECT 1 FROM company_profiles WHERE company_key=$1', [key]);
          if (!used.rowCount) break;
        }
      }
      await c.query(
        `INSERT INTO company_profiles(company_key,name,auto_sync_jobs,profile_verified) VALUES($1,$2,$3,true)
         ON CONFLICT(company_key) DO UPDATE SET auto_sync_jobs=company_profiles.auto_sync_jobs OR excluded.auto_sync_jobs,profile_verified=true,updated_at=now()`,
        [key, data.name, !!data.attachJobs],
      );
      const { rows } = await c.query(
        'INSERT INTO company_accounts(company_key,username,email,password_hash,must_change_password) VALUES($1,$2,$3,$4,$5) RETURNING id,username,email,company_key',
        [key, data.username, data.email, hash, mustChange],
      );
      for (const alias of data.aliases) await addAlias(c, key, alias);
      await c.query(
        "INSERT INTO audit_log(action,actor,after_data) VALUES('company.account_created','admin',$1)",
        [{ id: rows[0].id, companyKey: key, username: data.username }],
      );
      const attached = data.attachJobs
        ? await assignCompanyJobs(c, key, await companyNames(c, key))
        : 0;
      return { ...rows[0], attached };
    });
    return { account, password, mustChangePassword: mustChange, attached: account.attached, setupLink: await companySetupLink(account.id) };
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === '23505'
    )
      throw new ApiError(
        'ელფოსტა ან მომხმარებლის სახელი ახლახან დაიკავა სხვა ანგარიშმა. სცადეთ თავიდან.',
        409,
      );
    throw error;
  }
}
export async function changeCompanyAccount(input: unknown) {
  const data = z
    .object({
      id: z.uuid(),
      version: z.number().int().positive(),
      action: z.enum([
        'trusted-mode',
        'cv-base',
        'reset-password',
        'disable',
        'enable',
        'assign-job',
        'assign-company-jobs',
        'approve',
        'reject',
        'add-alias',
        'remove-alias',
        'set-login',
      ]),
      jobId: z.uuid().optional(),
      mode: z.enum(['auto', 'on', 'off']).optional(),
      enabled: z.boolean().optional(),
      name: z.string().trim().min(2).max(160).optional(),
      email: z.string().trim().max(254).refine((s) => !!safeEmail(s)).optional(),
      password: z.preprocess((v) => (v === '' ? undefined : v), companyPassword.optional()),
      mustChangePassword: z.boolean().optional(),
    })
    .parse(input);
  const password =
    data.action === 'reset-password'
      ? newCompanyPassword()
      : data.action === 'set-login'
        ? (data.password ?? null)
        : null;
  const hash = password ? await hashCompanyPassword(password) : null;
  let attached: number | undefined;
  return transaction(async (c) => {
    const account = (
      await c.query('SELECT * FROM company_accounts WHERE id=$1 FOR UPDATE', [
        data.id,
      ])
    ).rows[0];
    if (!account) throw new ApiError('ანგარიში ვერ მოიძებნა.', 404);
    if (account.version !== data.version)
      throw new ApiError('ანგარიში უკვე შეიცვალა. განაახლე სია.', 409);
    let clearTalentKey = '';
    if (data.action === 'trusted-mode') {
      if (!data.mode) throw new ApiError('აირჩიე ავტომატური გამოქვეყნების წესი.');
      await c.query('UPDATE company_profiles SET trusted_mode=$2 WHERE company_key=$1', [account.company_key, data.mode]);
    } else if (data.action === 'cv-base') {
      if (typeof data.enabled !== 'boolean')
        throw new ApiError('მიუთითე CV ბაზის წვდომის სტატუსი.');
      await c.query(
        'UPDATE company_profiles SET cv_base_enabled=$2,updated_at=now() WHERE company_key=$1',
        [account.company_key, data.enabled],
      );
      clearTalentKey = account.company_key;
    } else if (data.action === 'approve' || data.action === 'reject') {
      if (account.role !== 'owner')
        throw new ApiError(
          'მხოლოდ კომპანიის მფლობელის დამტკიცებაა შესაძლებელი.',
        );
      if (data.action === 'approve' && !account.email_verified)
        throw new ApiError('ჯერ ელფოსტა უნდა დადასტურდეს.');
      await c.query(
        'UPDATE company_profiles SET approval_status=$2,profile_verified=CASE WHEN $2=\'approved\' THEN true ELSE profile_verified END,updated_at=now() WHERE company_key=$1',
        [
          account.company_key,
          data.action === 'approve' ? 'approved' : 'rejected',
        ],
      );
    } else if (data.action === 'assign-job') {
      if (!data.jobId) throw new ApiError('მიუთითე ვაკანსიის ID.');
      const job = (
        await c.query('SELECT draft,status FROM jobs WHERE id=$1 FOR UPDATE', [
          data.jobId,
        ])
      ).rows[0];
      if (
        !job ||
        job.status === 'merged' ||
        !new Set([account.company_key, ...(await companyNames(c, account.company_key)).map(companyKey)])
          .has(companyKey(job.draft.company))
      )
        throw new ApiError(
          'ვაკანსიის კომპანიის სახელი ანგარიშს არ ემთხვევა. შეამოწმე ვაკანსია და კომპანიის მონაცემები.',
          409,
        );
      const existing = (
        await c.query(
          'SELECT company_key FROM company_job_ownership WHERE job_id=$1',
          [data.jobId],
        )
      ).rows[0];
      if (existing && existing.company_key !== account.company_key)
        throw new ApiError('ვაკანსია სხვა ანგარიშს ეკუთვნის.', 409);
      await c.query(
        'INSERT INTO company_job_ownership(job_id,company_key) VALUES($1,$2) ON CONFLICT DO NOTHING',
        [data.jobId, account.company_key],
      );
    } else if (data.action === 'assign-company-jobs') {
      await c.query(
        'UPDATE company_profiles SET auto_sync_jobs=true,profile_verified=true,updated_at=now() WHERE company_key=$1',
        [account.company_key],
      );
      attached = await assignCompanyJobs(c, account.company_key, await companyNames(c, account.company_key));
    } else if (data.action === 'add-alias') {
      if (!data.name) throw new ApiError('მიუთითე კომპანიის სახელი.');
      await addAlias(c, account.company_key, data.name);
      await c.query(
        'UPDATE company_profiles SET auto_sync_jobs=true,profile_verified=true,updated_at=now() WHERE company_key=$1',
        [account.company_key],
      );
      attached = await assignCompanyJobs(c, account.company_key, await companyNames(c, account.company_key));
    } else if (data.action === 'remove-alias') {
      // Vacancies already attached stay; only future ones stop joining.
      await c.query('DELETE FROM company_name_aliases WHERE company_key=$1 AND alias_key=$2', [
        account.company_key,
        companyKey(data.name ?? ''),
      ]);
    } else if (data.action === 'set-login') {
      if (!data.email && !hash) throw new ApiError('მიუთითე ახალი ელფოსტა ან პაროლი.');
      const emailChanged = Boolean(
        data.email && data.email.toLowerCase() !== String(account.email ?? '').toLowerCase(),
      );
      try {
        await c.query(
          `UPDATE company_accounts SET email=coalesce($2,email), email_verified=true,
             google_sub=CASE WHEN $5 THEN NULL ELSE google_sub END,
             password_hash=coalesce($3,password_hash),
             must_change_password=CASE WHEN $3::text IS NULL THEN must_change_password ELSE $4 END
           WHERE id=$1`,
          [data.id, data.email ?? null, hash, data.mustChangePassword ?? true, emailChanged],
        );
      } catch (error) {
        if (error && typeof error === 'object' && 'code' in error && error.code === '23505')
          throw new ApiError('ეს ელფოსტა სხვა ანგარიშს აქვს.', 409);
        throw error;
      }
      await c.query('DELETE FROM company_sessions WHERE account_id=$1', [data.id]);
    } else {
      await c.query(
        `UPDATE company_accounts SET password_hash=coalesce($2,password_hash),must_change_password=CASE WHEN $2 IS NOT NULL THEN true ELSE must_change_password END,enabled=CASE WHEN $3='disable' THEN false WHEN $3='enable' THEN true ELSE enabled END WHERE id=$1`,
        [data.id, hash, data.action],
      );
      await c.query('DELETE FROM company_sessions WHERE account_id=$1', [
        data.id,
      ]);
    }
    await c.query(
      'UPDATE company_accounts SET version=version+1,updated_at=now() WHERE id=$1',
      [data.id],
    );
    await c.query(
      "INSERT INTO audit_log(action,actor,after_data) VALUES($1,'admin',$2)",
      [
        data.action === 'trusted-mode'
          ? 'company.trusted_mode'
          : data.action === 'cv-base'
            ? 'company.cv_base'
            : 'company.account_' + data.action,
        data.action === 'trusted-mode'
          ? { id: data.id, companyKey: account.company_key, mode: data.mode }
          : data.action === 'cv-base'
            ? { id: data.id, companyKey: account.company_key, enabled: data.enabled }
            : { id: data.id, jobId: data.jobId, attached, name: data.name, email: data.email, passwordChanged: !!hash },
      ],
    );
    if (clearTalentKey) forgetCompanyTalent(clearTalentKey);
    return {
      ok: true,
      ...(attached !== undefined ? { attached } : {}),
      ...(password
        ? { password, username: account.username, email: data.email ?? account.email,
            mustChangePassword: data.action === 'reset-password' || (data.mustChangePassword ?? true) }
        : {}),
    };
  });
}

/* Removing a company: its logins, team and workspace data go; the vacancies
   stay on the site and are simply no longer tied to an account. */
export async function deleteCompany(input: unknown) {
  const data = z.object({ id: z.uuid(), version: z.number().int().positive() }).parse(input);
  let blobPaths: string[] = [];
  const result = await transaction(async (c) => {
    const account = (
      await c.query('SELECT id,company_key,version FROM company_accounts WHERE id=$1 FOR UPDATE', [data.id])
    ).rows[0];
    if (!account) throw new ApiError('ანგარიში ვერ მოიძებნა.', 404);
    if (account.version !== data.version)
      throw new ApiError('ანგარიში უკვე შეიცვალა. განაახლე სია.', 409);
    const key: string = account.company_key;
    const profile = (await c.query('SELECT name FROM company_profiles WHERE company_key=$1', [key])).rows[0];
    blobPaths = (
      await c.query<{ blob_path: string }>(
        'SELECT blob_path FROM company_cv_uploads WHERE company_key=$1 AND blob_path IS NOT NULL',
        [key],
      )
    ).rows.map((r) => r.blob_path);
    const released = await c.query('DELETE FROM company_job_ownership WHERE company_key=$1', [key]);
    for (const table of ['company_team_invitations', 'company_job_drafts', 'company_cv_profiles'])
      await c.query(`DELETE FROM ${table} WHERE company_key=$1`, [key]);
    const accounts = await c.query('DELETE FROM company_accounts WHERE company_key=$1', [key]);
    // The rest of the workspace (candidates, notes, uploads, aliases…) cascades.
    await c.query('DELETE FROM company_profiles WHERE company_key=$1', [key]);
    await c.query(
      "INSERT INTO audit_log(action,actor,after_data) VALUES('company.deleted','admin',$1)",
      [{ companyKey: key, name: profile?.name, accounts: accounts.rowCount, releasedJobs: released.rowCount }],
    );
    return { ok: true, releasedJobs: released.rowCount || 0 };
  });
  if (blobPaths.length && process.env.BLOB_READ_WRITE_TOKEN) {
    try { await del(blobPaths); } catch { /* Best-effort blob cleanup after DB removal. */ }
  }
  return result;
}

/* The details a company review needs, given at registration or later from the
   account page. They live on the owner's account and on the company profile. */
export async function updateCompanyDetails(company: CompanyIdentity, input: unknown) {
  if (company.role !== 'owner')
    throw new ApiError('მონაცემების შეცვლა მხოლოდ ანგარიშის მფლობელს შეუძლია.', 403);
  const data = companyDetailsSchema.parse(input);
  try {
    return await transaction(async (c) => {
      const profile = (
        await c.query(
          'SELECT registration_code FROM company_profiles WHERE company_key=$1 FOR UPDATE',
          [company.companyKey],
        )
      ).rows[0];
      // Nobody checks the code before approval any more, so the owner keeps it correctable;
      // an empty field leaves a stored code in place.
      const code = data.code || profile?.registration_code || null;
      await c.query('UPDATE company_profiles SET registration_code=$2 WHERE company_key=$1', [
        company.companyKey,
        code,
      ]);
      await c.query(
        `UPDATE company_accounts SET representative_name=$2,position=$3,phone=$4,version=version+1,updated_at=now()
         WHERE company_key=$1 AND role='owner'`,
        [company.companyKey, data.representativeName, data.position, data.phone],
      );
      return { code: code ?? '', representativeName: data.representativeName, position: data.position, phone: data.phone };
    });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505')
      throw new ApiError(
        'ეს საიდენტიფიკაციო კოდი სხვა კომპანიაზეა რეგისტრირებული. დაგვიკავშირდით.',
        409,
      );
    throw error;
  }
}

// Tokens are stored as hashes; links are logged only in development without Resend.
export async function sendCompanyLink(
  email: string,
  link: string,
  invitation = false,
) {
  if (!process.env.RESEND_API_KEY) {
    if (process.env.NODE_ENV === 'production')
      throw new ApiError('ელფოსტის გაგზავნა დროებით მიუწვდომელია.', 503);
    console.info('[company development link]', link);
    return;
  }
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: `JOBX <${invoiceContact.email}>`,
      to: [email],
      subject: invitation ? 'მოწვევა კომპანიის გუნდში' : 'ელფოსტის დადასტურება',
      text: `${invitation ? 'გუნდში შესაერთებლად' : 'ელფოსტის დასადასტურებლად'} გახსენით ბმული: ${link}`,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok)
    throw new ApiError('ელფოსტა ვერ გაიგზავნა. სცადეთ ხელახლა.', 503);
}
export async function registerCompany(
  input: unknown,
  network: string,
  google?: { sub: string; email: string } | null,
) {
  requireCompanyPortal();
  // With Google the address is already verified and there is no password to choose.
  const data = google
    ? {
        ...registrationSchema
          .omit({ password: true, email: true })
          .parse(input),
        email: google.email,
        password: newCompanyPassword() + newCompanyPassword(),
      }
    : registrationSchema.parse(input);
  await recordAttempt(network, 'registration:' + data.email, 'registration');
  if (
    !google &&
    process.env.NODE_ENV === 'production' &&
    !process.env.RESEND_API_KEY
  )
    throw new ApiError('რეგისტრაცია დროებით მიუწვდომელია.', 503);
  const key = companyKey(data.name);
  if (!key || isGenericCompanyName(data.name))
    throw new ApiError('მიუთითეთ კომპანიის სრული სახელი.');
  const hash = await hashCompanyPassword(data.password);
  const token = randomBytes(32).toString('hex');
  try {
    const account = await transaction(async (c) => {
      // An existing company profile can only be claimed after a separate manual review.
      const existing = await c.query(
        'SELECT 1 FROM company_profiles WHERE company_key=$1',
        [key],
      );
      if (existing.rowCount)
        throw new ApiError(
          'კომპანია უკვე არსებობს. ანგარიშის დასაკავშირებლად დაგვიკავშირდით.',
          409,
        );
      await c.query(
        // A self-registered company starts with an empty workspace and empty CV base:
        // it can post its own vacancies and upload its own CVs immediately, while
        // existing scraped vacancies, shared JOBX CV base access and scraped-page
        // branding remain admin-controlled.
        "INSERT INTO company_profiles(company_key,name,registration_code,approval_status,cv_base_enabled,auto_sync_jobs,profile_verified,description,website) VALUES($1,$2,$3,'approved',false,false,false,'','')",
        [
          key,
          data.name,
          data.code || null,
        ],
      );
      const { rows } = await c.query(
        'INSERT INTO company_accounts(company_key,username,email,password_hash,must_change_password,email_verified,representative_name,position,phone,google_sub) VALUES($1,$2,$3,$4,false,$8,$5,$6,$7,$9) RETURNING id',
        [
          key,
          'u' + randomBytes(16).toString('hex'),
          data.email,
          hash,
          data.representativeName,
          data.position,
          data.phone,
          !!google,
          google?.sub ?? null,
        ],
      );
      if (!google)
        await c.query(
          'INSERT INTO company_email_tokens(token_hash,account_id) VALUES($1,$2)',
          [digest(token), rows[0].id],
        );
      return rows[0];
    });
    const link = `${process.env.APP_URL || 'https://jobx.ge'}/company/verify?token=${token}`;
    let deliveryPending = false;
    if (!google)
      try {
        await sendCompanyLink(data.email, link);
      } catch {
        deliveryPending = true;
      }
    return { token: await createCompanySession(account.id), deliveryPending };
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === '23505'
    )
      throw new ApiError('ამ კოდით ან ელფოსტით ანგარიში უკვე არსებობს.', 409);
    throw error;
  }
}
/* Registration approves a company at once. An owner who signed up while approval was
   still manual is approved the moment their e-mail is confirmed; a refused company stays
   refused. */
export async function approvePendingOwner(c: PoolClient, accountId: string) {
  await c.query(
    `UPDATE company_profiles p SET approval_status='approved' FROM company_accounts a
     WHERE a.id=$1 AND a.role='owner' AND p.company_key=a.company_key AND p.approval_status='pending'`,
    [accountId],
  );
}
export async function verifyCompanyEmail(token: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new ApiError('ბმული არასწორია.');
  await transaction(async (c) => {
    const { rows } = await c.query(
      'DELETE FROM company_email_tokens WHERE token_hash=$1 AND expires_at>now() RETURNING account_id',
      [digest(token)],
    );
    if (!rows[0])
      throw new ApiError('ბმულს ვადა გაუვიდა ან უკვე გამოყენებულია.');
    await c.query(
      'UPDATE company_accounts SET email_verified=true,version=version+1 WHERE id=$1',
      [rows[0].account_id],
    );
    await approvePendingOwner(c, rows[0].account_id);
  });
}
export async function resendCompanyVerification(
  company: CompanyIdentity,
  network: string,
) {
  await recordAttempt(network, 'verify:' + company.id, 'verification');
  if (company.emailVerified) return;
  const token = randomBytes(32).toString('hex');
  await db().query(
    'INSERT INTO company_email_tokens(token_hash,account_id) VALUES($1,$2)',
    [digest(token), company.id],
  );
  await sendCompanyLink(
    company.email,
    `${process.env.APP_URL || 'https://jobx.ge'}/company/verify?token=${token}`,
  );
}
export async function companyTeam(company: CompanyIdentity) {
  return {
    members: (
      await db().query(
        'SELECT id,email,representative_name AS name,role,enabled FROM company_accounts WHERE company_key=$1 ORDER BY created_at',
        [company.companyKey],
      )
    ).rows,
    invitations: (
      await db().query(
        // Every send (including a repeated invite) sets a fresh 72-hour expiry.
        "SELECT id,email,role,expires_at,expires_at-interval '72 hours' AS sent_at FROM company_team_invitations WHERE company_key=$1 AND expires_at>now() ORDER BY expires_at DESC,id",
        [company.companyKey],
      )
    ).rows,
  };
}
export async function inviteCompanyMember(
  company: CompanyIdentity,
  input: unknown,
  network: string,
) {
  await recordAttempt(network, 'invite:' + company.id, 'invitation');
  const data = invitationSchema.parse(input),
    token = randomBytes(32).toString('hex');
  await transaction(async (c) => {
    if (
      (
        await c.query('SELECT 1 FROM company_accounts WHERE lower(email)=$1', [
          data.email,
        ])
      ).rowCount
    )
      throw new ApiError('ამ ელფოსტით ანგარიში უკვე არსებობს.', 409);
    await c.query(
      "INSERT INTO company_team_invitations(company_key,email,role,token_hash) VALUES($1,$2,$3,$4) ON CONFLICT(company_key,email) DO UPDATE SET role=excluded.role,token_hash=excluded.token_hash,expires_at=now()+interval '72 hours'",
      [company.companyKey, data.email, data.role, digest(token)],
    );
  });
  await sendCompanyLink(
    data.email,
    `${process.env.APP_URL || 'https://jobx.ge'}/company?invite=${token}`,
    true,
  );
}
export async function acceptCompanyInvitation(input: unknown, network: string) {
  requireCompanyPortal();
  const data = z
    .object({
      token: z.string().regex(/^[a-f0-9]{64}$/),
      name: z.string().trim().min(2).max(120),
      password: companyPassword,
    })
    .parse(input);
  await recordAttempt(
    network,
    'accept-invite:' + digest(data.token),
    'acceptance',
  );
  const hash = await hashCompanyPassword(data.password);
  try {
    const account = await transaction(async (c) => {
      const { rows } = await c.query(
        'DELETE FROM company_team_invitations WHERE token_hash=$1 AND expires_at>now() RETURNING *',
        [digest(data.token)],
      );
      const invite = rows[0];
      if (!invite)
        throw new ApiError('მოწვევას ვადა გაუვიდა ან უკვე გამოყენებულია.');
      if (
        !(
          await c.query(
            "SELECT 1 FROM company_accounts WHERE company_key=$1 AND role='owner' AND enabled",
            [invite.company_key],
          )
        ).rowCount
      )
        throw new ApiError('კომპანიის ანგარიშზე წვდომა შეზღუდულია.', 403);
      return (
        await c.query(
          'INSERT INTO company_accounts(company_key,username,email,password_hash,representative_name,role,must_change_password) VALUES($1,$2,$3,$4,$5,$6,false) RETURNING id',
          [
            invite.company_key,
            'u' + randomBytes(16).toString('hex'),
            invite.email,
            hash,
            data.name,
            invite.role,
          ],
        )
      ).rows[0];
    });
    return createCompanySession(account.id);
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === '23505'
    )
      throw new ApiError('ამ ელფოსტით ანგარიში უკვე არსებობს.', 409);
    throw error;
  }
}
export async function changeCompanyMember(
  company: CompanyIdentity,
  input: unknown,
) {
  const data = z
    .object({
      id: z.uuid(),
      action: z.enum(['remove', 'enable', 'recruiter', 'viewer', 'cancel']),
    })
    .parse(input);
  if (data.action === 'cancel') {
    await db().query(
      'DELETE FROM company_team_invitations WHERE id=$1 AND company_key=$2',
      [data.id, company.companyKey],
    );
    return;
  }
  await transaction(async (c) => {
    const result = await c.query(
      "UPDATE company_accounts SET enabled=CASE WHEN $3='remove' THEN false WHEN $3='enable' THEN true ELSE enabled END,role=CASE WHEN $3 IN ('remove','enable') THEN role ELSE $3 END,version=version+1 WHERE id=$1 AND company_key=$2 AND role<>'owner' RETURNING id",
      [data.id, company.companyKey, data.action],
    );
    if (!result.rowCount) throw new ApiError('გუნდის წევრი ვერ მოიძებნა.', 404);
    await c.query('DELETE FROM company_sessions WHERE account_id=$1', [
      data.id,
    ]);
  });
}
