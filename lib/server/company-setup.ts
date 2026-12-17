import { createHmac, timingSafeEqual } from 'node:crypto';
import { db, transaction } from './db';
import { ApiError } from './auth';
import { companyPassword } from '../company-portal';
import { invoiceContact } from '../billing';
import { emailButton, emailLayout, escapeEmailHtml } from '../email-layout';
import { z } from 'zod';
import { approvePendingOwner } from './company-approval';
import {
  createCompanySession,
  hashCompanyPassword,
  recordAttempt,
  digest,
} from './company-auth';

/* A one-time "create your password" link the admin sends instead of a temporary
   password. Nothing is stored: the link is signed together with the account's current
   password hash, so it stops working the moment a password is set. */
const validDays = 7;
const resetMinutes = 60;
const resetsPerHour = 3;
const expired = 'ბმული აღარ მოქმედებს';

function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) throw new Error('Session protection is not configured');
  return value;
}
const sign = (id: string, expires: number, passwordHash: string) =>
  createHmac('sha256', secret()).update(`company-setup:${id}:${expires}:${passwordHash}`).digest('hex');
/* "Forgot password" goes only to the account's own mailbox, so it also proves the address
   and is signed with it. The admin's link may travel by any messenger and proves nothing. */
const signReset = (id: string, expires: number, passwordHash: string, email: string) =>
  createHmac('sha256', secret())
    .update(`company-reset:${id}:${expires}:${passwordHash}:${email.toLowerCase()}`)
    .digest('hex');

export function companySetupToken(id: string, passwordHash: string, now = Date.now()) {
  const expires = now + validDays * 86400000;
  return Buffer.from(`${id}.${expires}.${sign(id, expires, passwordHash)}`).toString('base64url');
}

export function companyResetToken(id: string, passwordHash: string, email: string, now = Date.now()) {
  const expires = now + resetMinutes * 60000;
  return Buffer.from(`${id}.${expires}.${signReset(id, expires, passwordHash, email)}.reset`).toString('base64url');
}

/** Splits a token; signature is checked against the account's current hash later. */
export function parseSetupToken(token: string, now = Date.now()) {
  if (!/^[A-Za-z0-9_-]{40,300}$/.test(token)) return null;
  const [id, expiresText, signature, kind] = Buffer.from(token, 'base64url').toString().split('.');
  const expires = Number(expiresText);
  if (!/^[0-9a-f-]{36}$/.test(id ?? '') || !Number.isFinite(expires) || expires < now || !/^[a-f0-9]{64}$/.test(signature ?? ''))
    return null;
  if (kind !== undefined && kind !== 'reset') return null;
  return { id, expires, signature, reset: kind === 'reset' };
}
type Parsed = NonNullable<ReturnType<typeof parseSetupToken>>;
function signed(parsed: Parsed, account: { password_hash: string; email: string | null }) {
  const expected = parsed.reset
    ? signReset(parsed.id, parsed.expires, account.password_hash, account.email ?? '')
    : sign(parsed.id, parsed.expires, account.password_hash);
  return timingSafeEqual(Buffer.from(expected), Buffer.from(parsed.signature));
}

export async function companySetupLink(accountId: string) {
  const row = (await db().query('SELECT password_hash,enabled FROM company_accounts WHERE id=$1', [accountId])).rows[0];
  if (!row) throw new ApiError('ანგარიში ვერ მოიძებნა.', 404);
  if (!row.enabled) throw new ApiError('ანგარიში გათიშულია. ჯერ ჩართეთ.');
  return `${process.env.APP_URL || 'https://jobx.ge'}/company?setup=${companySetupToken(accountId, row.password_hash)}`;
}

/** What the setup screen shows: whose account the link opens. */
export async function readCompanySetup(token: string) {
  const parsed = parseSetupToken(token);
  const row = parsed && (await db().query(
    `SELECT a.password_hash,a.email,p.name FROM company_accounts a JOIN company_profiles p USING(company_key)
     WHERE a.id=$1 AND a.enabled`, [parsed.id])).rows[0];
  if (!parsed || !row || !signed(parsed, row)) throw new ApiError(expired, 410);
  return { name: row.name as string, email: row.email as string, reset: parsed.reset };
}

/** Sets the password from the link and signs the company in on this device. */
export async function completeCompanySetup(token: string, password: string, network: string) {
  await recordAttempt(network, 'setup:' + digest(token), 'setup');
  companyPassword.parse(password);
  const parsed = parseSetupToken(token);
  if (!parsed) throw new ApiError(expired, 410);
  const hash = await hashCompanyPassword(password);
  await transaction(async (c) => {
    const row = (await c.query('SELECT password_hash,enabled,email FROM company_accounts WHERE id=$1 FOR UPDATE', [parsed.id])).rows[0];
    if (!row?.enabled || !signed(parsed, row)) throw new ApiError(expired, 410);
    await c.query(
      `UPDATE company_accounts SET password_hash=$2,must_change_password=false,password_changed_at=now(),
         email_verified=email_verified OR $3,version=version+1,updated_at=now() WHERE id=$1`,
      [parsed.id, hash, parsed.reset],
    );
    if (parsed.reset) {
      await c.query('DELETE FROM company_email_tokens WHERE account_id=$1', [parsed.id]);
      await approvePendingOwner(c, parsed.id);
    }
    await c.query('DELETE FROM company_sessions WHERE account_id=$1', [parsed.id]);
    await c.query(
      "INSERT INTO audit_log(action,actor,after_data) VALUES($3,$1,$2)",
      ['company:' + parsed.id, { accountId: parsed.id }, parsed.reset ? 'company.password_reset' : 'company.password_set_by_link'],
    );
  });
  return createCompanySession(parsed.id);
}

/** Emails the link to the account's address; in development the link is only logged. */
export async function sendCompanySetup(accountId: string) {
  const link = await companySetupLink(accountId);
  const row = (await db().query(
    'SELECT a.email,p.name FROM company_accounts a JOIN company_profiles p USING(company_key) WHERE a.id=$1', [accountId])).rows[0];
  if (!process.env.RESEND_API_KEY) {
    if (process.env.NODE_ENV === 'production') throw new ApiError('ელფოსტის გაგზავნა დროებით მიუწვდომელია.', 503);
    console.info('[company setup link]', link);
    return { email: row.email as string };
  }
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: `JOBX <${invoiceContact.email}>`,
      to: [row.email],
      subject: `${row.name} — კომპანიის სივრცე JOBX-ზე`,
      text: `გამარჯობა!\n\nJOBX-ზე „${row.name}“-ისთვის ანგარიში მზადაა. შექმენით პაროლი:\n${link}\n\nბმული ${validDays} დღე მოქმედებს.\n\nპატივისცემით,\nJOBX`,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new ApiError('ელფოსტა ვერ გაიგზავნა. დააკოპირეთ ბმული და გაუგზავნეთ სხვა გზით.', 503);
  return { email: row.email as string };
}

const resetNote = 'ბმული 1 საათი მოქმედებს. თუ ეს თქვენ არ მოგითხოვიათ, წერილს ყურადღებას ნუ მიაქცევთ.';
export function companyResetEmail(name: string, email: string, link: string, origin: string) {
  return {
    from: `JOBX <${invoiceContact.email}>`,
    to: [email],
    subject: 'პაროლის აღდგენა — JOBX',
    text: [
      `დააყენეთ ახალი პაროლი „${name}“-ის ანგარიშისთვის:\n${link}`,
      resetNote,
    ].join('\n\n'),
    html: emailLayout(
      origin,
      'პაროლის აღდგენა',
      'ახალი პაროლის დასაყენებელი ბმული',
      `<p style="margin:0;font-size:14px;line-height:24px;color:#536078">დააყენეთ ახალი პაროლი „${escapeEmailHtml(name)}“-ის ანგარიშისთვის.</p>${emailButton(link, 'ახალი პაროლის დაყენება')}<p style="margin:0;font-size:13px;line-height:22px;color:#536078">${resetNote}</p>`,
      'კითხვებისთვის მოგვწერეთ:',
    ),
  };
}

/** "Forgot password". The answer is the same whether or not the address has an account. */
export async function requestCompanyReset(input: unknown, network: string) {
  const parsed = z.object({ email: z.string().trim().toLowerCase().pipe(z.email().max(254)) }).safeParse(input);
  if (!parsed.success) throw new ApiError('მიუთითეთ სწორი ელფოსტა.');
  const { email } = parsed.data;
  await recordAttempt(network, 'reset:' + email, 'reset');
  if (process.env.NODE_ENV === 'production' && !process.env.RESEND_API_KEY)
    throw new ApiError('ელფოსტის გაგზავნა დროებით მიუწვდომელია.', 503);
  const account = await transaction(async (c) => {
    const row = (await c.query(
      `SELECT a.id,a.email,a.password_hash,p.name FROM company_accounts a JOIN company_profiles p USING(company_key)
       WHERE lower(a.email)=$1 AND a.enabled FOR UPDATE OF a`, [email])).rows[0];
    if (!row) return null;
    const actor = 'company:' + row.id;
    const sent = (await c.query(
      `SELECT count(*)::int n FROM audit_log WHERE action='company.password_reset_requested' AND actor=$1
       AND created_at>now()-interval '1 hour'`, [actor])).rows[0].n;
    // Nobody can fill a company's mailbox with these letters.
    if (sent >= resetsPerHour) return null;
    await c.query(
      "INSERT INTO audit_log(action,actor,after_data) VALUES('company.password_reset_requested',$1,$2)",
      [actor, { accountId: row.id }]);
    return row as { id: string; email: string; password_hash: string; name: string };
  });
  if (!account) return;
  const origin = process.env.APP_URL || 'https://jobx.ge';
  const link = `${origin}/company?setup=${companyResetToken(account.id, account.password_hash, account.email)}`;
  if (!process.env.RESEND_API_KEY) {
    console.info('[company reset link]', link);
    return;
  }
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(companyResetEmail(account.name, account.email, link, origin)),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!response?.ok) {
    // Never log the address or the provider's body.
    console.error('Company reset letter failed', response?.status ?? 'network');
    throw new ApiError('წერილი ვერ გაიგზავნა. სცადეთ ხელახლა.', 503);
  }
}
