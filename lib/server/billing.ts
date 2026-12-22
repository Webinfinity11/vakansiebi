import { randomBytes, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { db } from './db';
import { ApiError } from './auth';
import { queueInvoiceEmail } from './invoice-email';
import {
  billingSettingsSchema,
  invoiceDetails,
  paidPlacementPrices,
  placementDays,
} from '../billing';
import type { PaidPlacement } from '../placement';

/** Internal SQL aliases only. Pending wins; identity breaks timestamp ties deterministically. */
export function currentInvoiceOrder(alias = '') {
  const prefix = alias ? `${alias}.` : '';
  return `ORDER BY (${prefix}status='pending') DESC,${prefix}created_at DESC,${prefix}number DESC LIMIT 1`;
}

/** Callers that mutate an order first lock the job, then select and lock its current invoice. */
export async function currentJobInvoice(c: PoolClient, jobId: string) {
  return (await c.query(
    `SELECT * FROM job_invoices WHERE job_id=$1 ${currentInvoiceOrder()} FOR UPDATE`,
    [jobId],
  )).rows[0];
}

export async function billingSettings() {
  const row = (
    await db().query(
      'SELECT payee_name,payee_tax_id,bank_name,iban FROM billing_settings WHERE id=true',
    )
  ).rows[0];
  return billingSettingsSchema.safeParse(row).success ? row : null;
}
export async function createInvoiceDetails(
  c: PoolClient,
  job: {
    id: string | null;
    company: string;
    payerTaxId?: string;
    title: string;
    billingEmail: string;
    placement: PaidPlacement;
    amountGel?: number;
    serviceDays?: number;
    serviceDescription?: string;
    renewalForExpiresAt?: Date;
    skipEmail?: boolean;
  },
) {
  const settings = (
    await c.query(
      'SELECT payee_name,payee_tax_id,bank_name,iban FROM billing_settings WHERE id=true',
    )
  ).rows[0];
  if (!billingSettingsSchema.safeParse(settings).success)
    throw new ApiError(
      'გადახდის რეკვიზიტები ჯერ არ არის დამატებული. შეგიძლიათ აირჩიოთ უფასო განთავსება.',
      503,
    );
  const token = randomBytes(32).toString('hex');
  const amountGel = job.amountGel ?? paidPlacementPrices[job.placement];
  const serviceDays = job.serviceDays ?? placementDays[job.placement];
  const invoice = (
    await c.query(
      `INSERT INTO job_invoices(id,token,job_id,amount_gel,service_days,payer_name,vacancy_title,payee_name,bank_name,iban,placement_tier,renewal_for_expires_at,payer_tax_id,service_description,payee_tax_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
      [
        randomUUID(),
        token,
        job.id,
        amountGel,
        serviceDays,
        job.company,
        job.title,
        settings.payee_name,
        settings.bank_name,
        settings.iban,
        job.placement,
        job.renewalForExpiresAt ?? null,
        job.payerTaxId?.trim() || '',
        job.serviceDescription?.trim() || '',
        settings.payee_tax_id || '',
      ],
    )
  ).rows[0];
  // Renewals have one combined reminder/invoice email in the notification queue.
  if (!job.renewalForExpiresAt && !job.skipEmail && job.billingEmail)
    await queueInvoiceEmail(c, invoice, job.billingEmail);
  return invoiceDetails(invoice, `/invoices/${token}`);
}
/** Preserve the URL-only contract for public submissions. */
export async function createInvoice(
  c: PoolClient,
  job: Parameters<typeof createInvoiceDetails>[1],
) {
  return (await createInvoiceDetails(c, job)).url;
}
export async function getInvoice(token: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  return (
    (await db().query('SELECT * FROM job_invoices WHERE token=$1', [token]))
      .rows[0] || null
  );
}
export async function confirmInvoice(
  c: PoolClient,
  invoiceId: string,
  action: 'confirm-payment' | 'confirm-refund',
) {
  const invoice = (
    await c.query('SELECT * FROM job_invoices WHERE id=$1 FOR UPDATE', [
      invoiceId,
    ])
  ).rows[0];
  if (!invoice) throw new ApiError('ინვოისი ვერ მოიძებნა');
  const jobId = invoice.job_id;
  if (action === 'confirm-payment') {
    if (invoice.renewal_for_expires_at && Date.now() >= new Date(invoice.renewal_for_expires_at).getTime() + 7 * 86400000)
      throw new ApiError('განახლების ინვოისის გადახდის ვადა დასრულდა');
    if (invoice.status !== 'pending')
      throw new ApiError('ინვოისი აღარ ელოდება გადახდას');
    await c.query(
      "UPDATE job_invoices SET status='paid',paid_at=now() WHERE id=$1",
      [invoice.id],
    );
  } else {
    if (invoice.status !== 'refund_required')
      throw new ApiError('ინვოისზე დაბრუნება არ არის მოთხოვნილი');
    await c.query(
      "UPDATE job_invoices SET status='refunded',refunded_at=now() WHERE id=$1",
      [invoice.id],
    );
  }
  await c.query(
    "INSERT INTO audit_log(job_id,action,actor,after_data) VALUES($1,$2,'admin',$3)",
    [jobId, action, { invoiceId: invoice.id, amount: invoice.amount_gel }],
  );
  if (jobId) {
    await c.query(
      'UPDATE jobs SET version=version+1,updated_at=now(),needs_review=true WHERE id=$1',
      [jobId],
    );
  }
}
/** A rejected order never leaves an unpaid invoice payable. A paid, unused order requires a manual refund. */
export async function cancelUnusedInvoice(c: PoolClient, jobId: string) {
  const invoice = await currentJobInvoice(c, jobId);
  if (!invoice) return;
  await c.query(
    "UPDATE job_invoices SET status=CASE WHEN status='paid' THEN 'refund_required' ELSE 'cancelled' END WHERE id=$1 AND activated_at IS NULL AND status IN ('pending','paid')",
    [invoice.id],
  );
}

/* What the billing tab opens on: the promotions running now, soonest to end first, and the
   money in each state. A month is counted in Tbilisi time, the way the invoices are dated.
   Anything on a submission marked as a test is left out, so trial payments are not income. */
export async function billingOverview() {
  const [placements, totals] = await Promise.all([
    db().query(
      `SELECT j.id, coalesce(j.published->>'title', j.draft->>'title') title,
         coalesce(j.published->>'company', j.draft->>'company') company,
         j.placement_tier tier, j.placement_expires_at expires_at, i.status invoice_status
       FROM jobs j LEFT JOIN LATERAL (SELECT * FROM job_invoices WHERE job_id=j.id ${currentInvoiceOrder()}) i ON true
       WHERE j.placement_tier<>'standard' AND j.placement_expires_at>now()
         AND NOT EXISTS (SELECT 1 FROM job_submissions s WHERE s.job_id=j.id AND s.is_test)
       ORDER BY j.placement_expires_at, j.id LIMIT 200`,
    ),
    db().query(
      `SELECT
         coalesce(sum(amount_gel) FILTER (WHERE status='paid'
           AND date_trunc('month', paid_at AT TIME ZONE 'Asia/Tbilisi')=date_trunc('month', now() AT TIME ZONE 'Asia/Tbilisi')),0)::int this_month,
         coalesce(sum(amount_gel) FILTER (WHERE status='paid'
           AND date_trunc('month', paid_at AT TIME ZONE 'Asia/Tbilisi')=date_trunc('month', now() AT TIME ZONE 'Asia/Tbilisi')-interval '1 month'),0)::int last_month,
         coalesce(sum(amount_gel) FILTER (WHERE status='pending'),0)::int awaiting,
         count(*) FILTER (WHERE status='pending')::int awaiting_count,
         coalesce(sum(amount_gel) FILTER (WHERE status='refund_required'),0)::int refunds_due,
         count(*) FILTER (WHERE status='refund_required')::int refunds_due_count
       FROM job_invoices i
       WHERE NOT EXISTS (SELECT 1 FROM job_submissions s WHERE s.job_id=i.job_id AND s.is_test)`,
    ),
  ]);
  return { placements: placements.rows, totals: totals.rows[0] };
}
