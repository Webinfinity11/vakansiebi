import { randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { companyKey } from '../company-key';
import { companyPassword } from '../company-portal';
import { companyPhone } from '../company-registration';
import { isGenericCompanyName } from '../company-logo-identity';
import { readVacancyClaim } from '../vacancy-claim';
import { ApiError } from './auth';
import { createCompanySession, hashCompanyPassword, recordAttempt, requireCompanyPortal } from './company-auth';
import { approvePendingOwner } from './company-approval';
import { db, transaction } from './db';

/* An employer who received a CV from JOBX opens an account for that vacancy without an
   administrator: the signed link went only to that mailbox, so it proves the address. They
   choose a password on the page and are signed in at once. Only this vacancy is attached,
   and once the account has been used the link only leads to the ordinary sign-in. */

const contact = 'hr@jobx.ge';
const invalidLink = 'ბმული აღარ მოქმედებს';
const otherAccount = `ამ კომპანიას ან ვაკანსიას JOBX-ზე უკვე აქვს ანგარიში. თუ წვდომა არ გაქვთ, მოგვწერეთ ${contact}-ზე.`;

type Claim = NonNullable<ReturnType<typeof readVacancyClaim>>;
export type VacancyClaimState = {
  email: string;
  title: string;
  /** Empty when the vacancy names no company: the employer types it. */
  company: string;
  /** new: no account yet; waiting: made by JOBX, never signed in; unverified: registered, but the
      address was never confirmed; ready: sign in; taken: someone else's. */
  state: 'new' | 'waiting' | 'unverified' | 'attach' | 'ready' | 'taken';
  /** The same phone every registration asks for, unless the account has one. */
  needsPhone: boolean;
};
type Inspected = VacancyClaimState & { owned: boolean; account: { id: string; company_key: string; name: string } | null };

async function inspect(claim: Claim, c: Pick<PoolClient, 'query'>, lock = false): Promise<Inspected> {
  const job = (
    await c.query(
      `SELECT published,draft FROM jobs WHERE id=$1 AND status='published'
       AND employer_suppression_id IS NULL ${lock ? 'FOR UPDATE' : ''}`,
      [claim.job],
    )
  ).rows[0];
  if (!job) throw new ApiError('ეს ვაკანსია საიტზე აღარ არის.', 410);
  const account = (
    await c.query(
      `SELECT a.id,a.company_key,a.enabled,a.must_change_password,a.last_login_at,a.email_verified,a.phone,p.name
       FROM company_accounts a JOIN company_profiles p USING(company_key) WHERE lower(a.email)=$1`,
      [claim.email],
    )
  ).rows[0];
  const owner = (
    await c.query('SELECT company_key FROM company_job_ownership WHERE job_id=$1', [claim.job])
  ).rows[0];
  const named = String(job.published.company || '').trim();
  const company = companyKey(named) && !isGenericCompanyName(named) ? named : '';
  let state: VacancyClaimState['state'];
  if (owner && owner.company_key !== account?.company_key) state = 'taken';
  else if (account && !account.enabled) state = 'taken';
  else if (account && !owner && company && companyKey(company) !== companyKey(account.name))
    state = 'taken';
  else if (account?.must_change_password && !account.last_login_at) state = 'waiting';
  else if (account && !account.email_verified) state = 'unverified';
  else if (account) state = owner ? 'ready' : 'attach';
  else if (
    company &&
    (await c.query(
      `SELECT 1 FROM company_profiles WHERE company_key=$1
       UNION ALL SELECT 1 FROM company_name_aliases WHERE alias_key=$1`,
      [companyKey(company)],
    )).rowCount
  )
    state = 'taken';
  else state = 'new';
  const needsPhone = state === 'new' || ((state === 'waiting' || state === 'unverified') && !account.phone?.trim());
  return { email: claim.email, title: String(job.published.title || ''), company, state, needsPhone, owned: !!owner, account: account ?? null };
}

/** What the page shows. Reading never creates anything: mail scanners open links too. */
export async function readClaim(token: string): Promise<VacancyClaimState | null> {
  requireCompanyPortal();
  const claim = readVacancyClaim(token);
  if (!claim) return null;
  const { email, title, company, state, needsPhone } = await inspect(claim, db());
  return { email, title, company, state, needsPhone };
}

/* Owner edits are accepted only under the account's company name, so a vacancy without a
   company takes it in the draft. The public text changes after the usual review. */
async function attach(c: PoolClient, job: string, key: string, name: string, unnamed: boolean) {
  await c.query(
    'INSERT INTO company_job_ownership(job_id,company_key) VALUES($1,$2) ON CONFLICT DO NOTHING',
    [job, key],
  );
  if (unnamed)
    await c.query(
      `UPDATE jobs SET draft=jsonb_set(draft,'{company}',to_jsonb($2::text)),automation_paused=true,
       needs_review=true,version=version+1,updated_at=now() WHERE id=$1`,
      [job, name],
    );
}

const input = z.object({
  token: z.string().max(2000),
  company: z.string().trim().max(160).optional(),
  password: z.string().max(128).optional(),
  phone: z.string().max(40).optional(),
});

export async function claimVacancy(body: unknown, network: string) {
  requireCompanyPortal();
  const data = input.parse(body);
  const claim = readVacancyClaim(data.token);
  if (!claim) throw new ApiError(invalidLink, 410);
  await recordAttempt(network, 'vacancy-claim:' + claim.email, 'vacancy-claim');
  const password = companyPassword.safeParse(data.password ?? '');
  const hash = password.success ? await hashCompanyPassword(password.data) : null;
  const chosen = () => {
    if (!hash) throw new ApiError('პაროლი უნდა იყოს სულ მცირე 8 სიმბოლო.');
    return hash;
  };
  const givenPhone = () => {
    const phone = companyPhone.safeParse(data.phone ?? '');
    if (!phone.success) throw new ApiError('მიუთითეთ სწორი ტელეფონის ნომერი.');
    return phone.data;
  };
  // Null when the person already has a password and signs in with it.
  let opened: string | null;
  try {
    opened = await transaction(async (c) => {
      const found = await inspect(claim, c, true);
      if (found.state === 'taken') throw new ApiError(otherAccount, 409);
      if (found.state === 'ready') return null;
      if (found.state === 'attach') {
        const account = found.account!;
        await attach(c, claim.job, account.company_key, account.name, !found.company);
        await audit(c, 'company.vacancy_claimed', account.id, claim.job);
        return null;
      }
      // The link reached this mailbox, so whoever registered the address without confirming it
      // loses the old password and every open session.
      if (found.state === 'waiting' || found.state === 'unverified') {
        await c.query(
          `UPDATE company_accounts SET password_hash=$2,must_change_password=false,email_verified=true,
           password_changed_at=now(),last_login_at=now(),phone=COALESCE($3,phone),version=version+1,updated_at=now() WHERE id=$1`,
          [found.account!.id, chosen(), found.needsPhone ? givenPhone() : null],
        );
        await c.query('DELETE FROM company_sessions WHERE account_id=$1', [found.account!.id]);
        await c.query('DELETE FROM company_email_tokens WHERE account_id=$1', [found.account!.id]);
        await approvePendingOwner(c, found.account!.id);
        await audit(c, 'company.password_changed', found.account!.id, claim.job);
        if (!found.owned) {
          await attach(c, claim.job, found.account!.company_key, found.account!.name, !found.company);
          await audit(c, 'company.vacancy_claimed', found.account!.id, claim.job);
        }
        return found.account!.id;
      }
      const name = found.company || data.company || '';
      const key = companyKey(name);
      if (name.length < 2 || !key || isGenericCompanyName(name))
        throw new ApiError('მიუთითეთ კომპანიის სახელი.');
      const passwordHash = chosen(), phone = givenPhone();
      const taken = await c.query(
        `SELECT 1 FROM company_profiles WHERE company_key=$1
         UNION ALL SELECT 1 FROM company_name_aliases WHERE alias_key=$1`,
        [key],
      );
      if (taken.rowCount) throw new ApiError(otherAccount, 409);
      // The same limits as self-registration: no CV base, no other imported vacancies.
      await c.query(
        `INSERT INTO company_profiles(company_key,name,approval_status,cv_base_enabled,auto_sync_jobs,profile_verified,description,website)
         VALUES($1,$2,'approved',false,false,false,'','')`,
        [key, name],
      );
      const { rows } = await c.query(
        `INSERT INTO company_accounts(company_key,username,email,password_hash,must_change_password,email_verified,last_login_at,phone)
         VALUES($1,$2,$3,$4,false,true,now(),$5) RETURNING id`,
        [key, 'u' + randomBytes(16).toString('hex'), claim.email, passwordHash, phone],
      );
      await attach(c, claim.job, key, name, !found.company);
      await audit(c, 'company.vacancy_claimed', rows[0].id, claim.job);
      return rows[0].id as string;
    });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505')
      throw new ApiError('ანგარიში ახლახან შეიქმნა. განაახლეთ გვერდი.', 409);
    throw error;
  }
  return { session: opened ? await createCompanySession(opened) : null };
}
async function audit(c: PoolClient, action: string, accountId: string, jobId: string) {
  await c.query('INSERT INTO audit_log(job_id,action,actor,after_data) VALUES($1,$2,$3,$4)', [
    // Shown in the vacancy's own history; a password belongs to the account.
    action === 'company.vacancy_claimed' ? jobId : null,
    action,
    'company:' + accountId,
    { accountId, jobId },
  ]);
}
