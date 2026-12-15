import { randomUUID } from 'node:crypto';
import { load } from 'cheerio';
import { z } from 'zod';
import { safeEmail } from '../application-contact';
import {
  authoredReply,
  employerDomain,
  explicitRemoval,
  fromOurDomain,
  negatedRemoval,
  providerUnsubscribe,
  removalSender,
  removalTokenIn,
} from '../employer-opt-out';
import { removalMailSubject, removalMailText } from '../employer-removal-input';
import { employerKey } from '../employer-identity';
import { emailLayout } from '../email-layout';
import { db, transaction } from './db';
import { ApiError } from './auth';
import { suppressEmployer } from './employer-removals';
import { clearPublicJobsCache } from './jobs';

export async function employerNamesForEmail(email: string) {
  const rows = (
    await db().query(
      `SELECT DISTINCT j.draft->>'company' name FROM jobs j WHERE
      $1 IN (SELECT lower(m[1]) FROM regexp_matches(j.draft::text,
        '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+[.][A-Za-z]{2,}','g') m)
      OR EXISTS(SELECT 1 FROM swipe_applications a WHERE a.job_id=j.id AND lower(a.recipient)=$1)
      OR EXISTS(SELECT 1 FROM job_submissions s WHERE s.job_id=j.id AND lower(s.notification_email)=$1)
      UNION SELECT unnest(company_names) FROM employer_suppressions WHERE email=$1`,
      [email],
    )
  ).rows;
  return [
    ...new Set(rows.map((r: { name: string }) => r.name).filter(Boolean)),
  ].slice(0, 20);
}

/**
 * A colleague writes from the company's domain but from an address no vacancy lists.
 * The domain has to point at exactly one employer: an agency's address sits in many
 * clients' vacancies and must not take all of them down.
 */
export async function employerNamesForDomain(email: string) {
  const own = employerDomain(email);
  if (!own) return [];
  if (own.label) {
    const label = employerKey(own.label);
    const named = (
      await db().query(
        `SELECT DISTINCT draft->>'company' name FROM jobs
        WHERE employer_removal_key(draft->>'company') LIKE '%'||$1||'%'`,
        [own.label.replaceAll('-', '')],
      )
    ).rows.map((row: { name: string }) => row.name);
    const exact = named.filter((name) =>
      [label, label + 'georgia', label + 'საქართველო'].includes(
        employerKey(name),
      ),
    );
    if (exact.length) return exact.slice(0, 20);
  }
  const contacts = (
    await db().query(
      `SELECT DISTINCT draft->>'company' name FROM jobs WHERE coalesce(draft->>'company','')<>''
        AND lower(draft::text) ~ $1`,
      [`@${own.domain.replace(/[.]/g, '\\.')}($|[^a-z0-9.-])`],
    )
  ).rows as { name: string }[];
  return new Set(contacts.map((row) => employerKey(row.name))).size === 1
    ? contacts.map((row) => row.name).slice(0, 20)
    : [];
}

// The company of the vacancy our signed e-mail was about; the click may come from any address.
export async function companyNamesForClaim(claim: { job: string; email: string }) {
  const job = (
    await db().query("SELECT draft->>'company' company FROM jobs WHERE id=$1", [
      claim.job,
    ])
  ).rows[0];
  if (job?.company) return [job.company as string];
  const stored = (
    await db().query(
      'SELECT company_names FROM employer_suppressions WHERE email=$1',
      [claim.email],
    )
  ).rows[0];
  if (stored?.company_names?.length) return stored.company_names as string[];
  return employerNamesForEmail(claim.email);
}

function confirmationEmail(email: string, messageId: string | null) {
  return {
    from: 'JOBX <hr@jobx.ge>',
    to: [email],
    reply_to: 'hr@jobx.ge',
    subject: removalMailSubject,
    text: removalMailText,
    html: emailLayout(
      process.env.APP_URL || 'https://jobx.ge',
      'თქვენი მოთხოვნა შესრულებულია',
      'თქვენი კომპანიის ვაკანსიები ამოღებულია',
      `<p style="line-height:1.8">თქვენი კომპანიის ვაკანსიები JOBX-დან ამოღებულია. ისინი აღარ გამოჩნდება ძიებაში და მათზე განაცხადების გაგზავნა შეჩერებულია.</p><p style="line-height:1.8">თქვენი კომპანიის ახალი ვაკანსიებიც აღარ განთავსდება ჩვენს პლატფორმაზე. ბლოკირებას მხოლოდ თქვენი თანხმობის შემდეგ მოვხსნით.</p>`,
    ),
    ...(messageId
      ? { headers: { 'In-Reply-To': messageId, References: messageId } }
      : {}),
  };
}

/** The admin ticked "tell the employer": queue the standard letter for an existing block. */
export async function queueRemovalNotice(
  ruleId: string,
  email: string,
  companyNames: string[],
) {
  const row = (
    await db().query(
      `INSERT INTO employer_removal_requests(id,source_id,sender,source,excerpt,company_names,status,note,
        suppression_id,processed_at,confirmation,confirmation_status)
      VALUES($1,$2,$3,'admin','',$4,'removed','ვაკანსიები ამოღებულია; მომავალი იმპორტი დაბლოკილია',$5,now(),$6,'pending')
      ON CONFLICT(source_id) DO NOTHING RETURNING id`,
      [
        randomUUID(),
        `admin-notice:${ruleId}:${email}`,
        email,
        companyNames,
        ruleId,
        confirmationEmail(email, null),
      ],
    )
  ).rows[0];
  return (row?.id as string | undefined) ?? null;
}

export async function approveRemovalRequest(
  id: string,
  actor = 'admin',
  options: { companyNames?: string[]; blockEmail?: string } = {},
) {
  const result = await transaction(async (c) => {
    const row = (
      await c.query(
        'SELECT * FROM employer_removal_requests WHERE id=$1 FOR UPDATE',
        [z.uuid().parse(id)],
      )
    ).rows[0];
    if (!row) throw new ApiError('მოთხოვნა ვერ მოიძებნა', 404);
    if (row.status === 'removed') return { id: row.id, removed: true };
    if (row.status !== 'review')
      throw new ApiError('მოთხოვნა უკვე დამუშავებულია');
    const companyNames = options.companyNames?.length
      ? [...new Set(options.companyNames.map((n) => n.trim()).filter(Boolean))]
      : (row.company_names as string[]);
    if (!companyNames.length)
      throw new ApiError('აირჩიე კომპანია, რომლის ვაკანსიებიც უნდა ამოიღო');
    const suppression = await suppressEmployer(
      {
        email: options.blockEmail || row.sender,
        companyNames,
        reason: 'დამსაქმებლის მოთხოვნით',
        evidence: row.excerpt,
      },
      actor,
      c,
    );
    await c.query(
      `UPDATE employer_removal_requests SET status='removed',suppression_id=$2,processed_at=now(),company_names=$4,
      confirmation=$3,confirmation_status='pending',note='ვაკანსიები ამოღებულია; მომავალი იმპორტი დაბლოკილია' WHERE id=$1`,
      [
        row.id,
        suppression.id,
        confirmationEmail(row.sender, row.message_id),
        companyNames,
      ],
    );
    return { id: row.id as string, removed: true };
  });
  clearPublicJobsCache();
  return result;
}

export async function recordRemovalRequest(input: {
  sourceId: string;
  messageId?: string;
  sender: string;
  source: 'email' | 'link' | 'admin';
  subject?: string;
  text: string;
  authenticated: boolean;
  companyNames?: string[];
  // Set when a valid signed token from our e-mail identified the request.
  token?: { explicit: boolean; blockEmail: string };
}) {
  const sender = safeEmail(input.sender)?.toLowerCase();
  if (!sender) throw new ApiError('გამგზავნის მისამართი არასწორია');
  // Never keep the signed token itself in the admin-visible text.
  const scrub = (v: string) => v.replace(/eyJ[\w-]{30,}\.[\w-]{43}/g, '').trim();
  const excerpt = scrub(authoredReply(input.text || input.subject || ''));
  const unsubscribeSubject =
    /^(?:re:\s*)?unsubscribe(?:\s+jobx)?(?:\s+eyJ[\w.-]+)?\s*$/i.test(
      input.subject || '',
    );
  const explicit =
    input.source !== 'email' ||
    !!input.token?.explicit ||
    explicitRemoval(input.text) ||
    // A bare subject such as "ვაკანსიების წაშლის მოთხოვნა" is the request itself.
    (/(?:ვაკანსი|განცხადებ).{0,60}(?:წაშლ|ამოღებ|მოხსნ)[ა-ჰ]*\s+(?:თაობაზე\s+)?მოთხოვნ/u.test(
      input.subject || '',
    ) &&
      !negatedRemoval(input.text)) ||
    providerUnsubscribe(input.subject || '', input.text) ||
    (unsubscribeSubject && !authoredReply(input.text));
  const review =
    explicit ||
    unsubscribeSubject ||
    /წაშ|ამოიღ|თანხმობ|unsubscribe|remove|delete|permission|consent/iu.test(
      excerpt,
    );
  let names = review
    ? input.companyNames || (await employerNamesForEmail(sender))
    : [];
  if (review && !names.length && input.authenticated)
    names = await employerNamesForDomain(sender);
  const created = (
    await db().query(
      `INSERT INTO employer_removal_requests(id,source_id,message_id,sender,source,subject,excerpt,company_names,status,note)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING RETURNING id`,
      [
        randomUUID(),
        input.sourceId,
        input.messageId || null,
        sender,
        input.source,
        scrub(input.subject || '').slice(0, 500),
        excerpt,
        names,
        review ? 'review' : 'ignored',
        !review
          ? 'ამოღების მოთხოვნა არ არის'
          : !explicit
            ? 'წერილში ამოღების მკაფიო თხოვნა ვერ ვიპოვეთ — წაიკითხე ტექსტი.'
            : !input.authenticated
              ? 'გამგზავნის მისამართი ვერ დადასტურდა — შეიძლება ყალბი იყოს.'
              : !names.length
                ? 'ეს მისამართი ჩვენს არცერთ ვაკანსიას არ უკავშირდება — აირჩიე კომპანია.'
                : 'მოთხოვნა მიღებულია',
      ],
    )
  ).rows[0];
  const row =
    created ||
    (
      await db().query(
        'SELECT id FROM employer_removal_requests WHERE source_id=$1 OR message_id=$2',
        [input.sourceId, input.messageId || null],
      )
    ).rows[0];
  if (!row) throw new ApiError('მოთხოვნა ვერ შეინახა', 503);
  if (explicit && input.authenticated && names.length)
    await approveRemovalRequest(
      row.id,
      input.source === 'email'
        ? 'email-automation'
        : input.source === 'link'
          ? 'employer-link'
          : 'admin',
      input.token ? { blockEmail: input.token.blockEmail } : {},
    );
  return { id: row.id as string };
}

export async function processReceivedRemoval(
  emailId: string,
  envelopeTo: string[] = [],
) {
  const key = process.env.RESEND_REMOVALS_API_KEY;
  if (!key)
    throw new ApiError('შემომავალი ფოსტის კავშირი არ არის გამართული', 503);
  const response = await fetch(
    `https://api.resend.com/emails/receiving/${z.uuid().parse(emailId)}?html_format=cid`,
    {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!response.ok)
    throw new ApiError('შემომავალი წერილი დროებით მიუწვდომელია', 503);
  const mail = await response.json();
  const mailbox = process.env.REMOVALS_INBOUND_ADDRESS?.toLowerCase();
  if (
    !mailbox ||
    ![...(mail.to || []), ...(mail.received_for || []), ...envelopeTo].some(
      (to: string) => to.toLowerCase() === mailbox,
    )
  )
    return { ignored: true };
  const sender = removalSender(String(mail.from || ''));
  if (!sender || fromOurDomain(sender)) return { ignored: true };
  // Authentication comes from the provider's receiving server, not a forgeable message header.
  // A failed DMARC check outweighs DKIM: the passing signature belongs to some other domain.
  const authenticated =
    mail.authentication?.dmarc === 'pass' ||
    (mail.authentication?.dmarc !== 'fail' &&
      mail.authentication?.dkim === 'pass');
  const text =
    typeof mail.text === 'string'
      ? mail.text
      : load(String(mail.html || '').slice(0, 200000)).text();
  const subject = typeof mail.subject === 'string' ? mail.subject : '';
  // Our signed token (mailto subject, or quoted/forwarded original) proves the
  // request is about our e-mail to that employer, whichever address sent it.
  const subjectToken = removalTokenIn(subject);
  const found =
    subjectToken ||
    removalTokenIn(
      [text, String(mail.html || ''), String(mail.headers?.['in-reply-to'] || '')]
        .join('\n')
        .slice(0, 400000),
    );
  return recordRemovalRequest({
    sourceId: `resend:${emailId}`,
    messageId: mail.message_id,
    sender,
    source: 'email',
    subject,
    text,
    authenticated: authenticated || !!found,
    ...(found
      ? {
          companyNames: await companyNamesForClaim(found.claim),
          token: {
            explicit: !!subjectToken && !negatedRemoval(text),
            blockEmail: found.claim.email,
          },
        }
      : {}),
  });
}

export async function deliverRemovalConfirmations(id?: string, limit = 3) {
  const key = process.env.RESEND_API_KEY || process.env.RESEND_REMOVALS_API_KEY;
  if (!key) return { sent: 0, failed: 0, disabled: true };
  let sent = 0,
    failed = 0;
  for (let i = 0; i < Math.min(limit, 5); i++) {
    const row = (
      await db().query(
        `WITH candidate AS (
      SELECT id FROM employer_removal_requests WHERE status='removed' AND confirmation IS NOT NULL
        AND confirmation_status IN ('pending','sending') AND next_attempt_at<=now()
        AND (locked_until IS NULL OR locked_until<now()) AND ($1::uuid IS NULL OR id=$1)
      ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED
    ) UPDATE employer_removal_requests r SET confirmation_status='sending',attempts=attempts+1,
      first_attempt_at=coalesce(first_attempt_at,now()),locked_until=now()+interval '1 minute'
      FROM candidate c WHERE r.id=c.id RETURNING r.id,r.confirmation,r.attempts,
        r.first_attempt_at<now()-interval '23 hours' AS expired`,
        [id || null],
      )
    ).rows[0];
    if (!row) break;
    if (row.expired) {
      await db().query(
        "UPDATE employer_removal_requests SET confirmation_status='failed',locked_until=NULL,last_error='idempotency_window_expired' WHERE id=$1",
        [row.id],
      );
      failed++;
      continue;
    }
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `jobx-removal/${row.id}`,
        },
        body: JSON.stringify(row.confirmation),
        signal: AbortSignal.timeout(10000),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || typeof result.id !== 'string')
        throw new Error(`provider_${response.status}`);
      await db().query(
        "UPDATE employer_removal_requests SET confirmation_status='sent',provider_id=$2,confirmed_at=now(),locked_until=NULL,last_error=NULL WHERE id=$1",
        [row.id, result.id],
      );
      sent++;
    } catch (error) {
      await db().query(
        `UPDATE employer_removal_requests SET confirmation_status='pending',locked_until=NULL,
        last_error=$2,next_attempt_at=now()+interval '1 minute' WHERE id=$1`,
        [row.id, error instanceof Error ? error.message : 'network_error'],
      );
      failed++;
    }
  }
  return { sent, failed, disabled: false };
}
