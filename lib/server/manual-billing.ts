import type { PoolClient } from 'pg';
import { z } from 'zod';
import { manualInvoiceSchema, type CompanyInvoiceDetails } from '../billing';
import type { PaidPlacement, PlacementTier } from '../placement';
import { extractContactsFromJob } from '../sales-leads';
import { ApiError } from './auth';
import {
  confirmInvoice,
  createInvoiceDetails,
  currentInvoiceOrder,
  currentJobInvoice,
} from './billing';
import { db, transaction } from './db';
import { approvePlacement } from './job-placement';

export type InvoiceJobOption = {
  id: string;
  company: string;
  title: string;
  city: string;
  status: 'published' | 'pending';
  source: string;
  placementTier: PlacementTier;
  placementActive: boolean;
  suggestedEmail: string;
  pendingInvoiceNumber: string | null;
};

export async function searchJobsForInvoice(
  rawQuery: string,
): Promise<InvoiceJobOption[]> {
  const q = rawQuery.trim();
  const isUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(q);
  const pattern = `%${q.replace(/[%_\\]/g, '\\$&')}%`;

  const { rows } = await db().query<{
    id: string;
    status: 'published' | 'pending';
    company: string;
    title: string;
    city: string;
    source: string;
    placement_tier: PlacementTier;
    placement_active: boolean;
    notification_email: string | null;
    desc_email: string | null;
    facts: { label?: string; value?: string }[] | null;
    pending_number: string | null;
  }>(
    `SELECT
       j.id,
       j.status,
       btrim(COALESCE(j.published->>'company', j.draft->>'company', '')) AS company,
       btrim(COALESCE(j.published->>'title', j.draft->>'title', '')) AS title,
       btrim(COALESCE(j.published->>'city', j.draft->>'city', '')) AS city,
       btrim(COALESCE(j.published->>'source', j.draft->>'source', '')) AS source,
       j.placement_tier,
       (j.placement_tier <> 'standard' AND j.placement_expires_at > now()) AS placement_active,
       s.notification_email,
       (
         SELECT m[1]
         FROM regexp_matches(
           COALESCE(j.published->>'description', j.draft->>'description', ''),
           '[A-Za-z0-9.!#$%&''*+/=?^_\`{|}~-]+@[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)+',
           'g'
         ) m
         LIMIT 1
       ) AS desc_email,
       COALESCE(j.published->'facts', j.draft->'facts', '[]'::jsonb) AS facts,
       inv.number::text AS pending_number
     FROM jobs j
     LEFT JOIN job_submissions s ON s.job_id = j.id
     LEFT JOIN LATERAL (
       SELECT number
       FROM job_invoices
       WHERE job_id = j.id AND status = 'pending'
       ${currentInvoiceOrder()}
     ) inv ON true
     WHERE j.status IN ('published', 'pending')
       AND (
         $1 = ''
         OR ($2 AND j.id::text = lower($1))
         OR COALESCE(j.published->>'company', j.draft->>'company', '') ILIKE $3 ESCAPE '\\'
         OR COALESCE(j.published->>'title', j.draft->>'title', '') ILIKE $3 ESCAPE '\\'
       )
     ORDER BY
       (j.status = 'pending') DESC,
       COALESCE(j.published_at, j.created_at) DESC
     LIMIT 15`,
    [q, isUuid, pattern],
  );

  return rows.map((row) => {
    const contacts = extractContactsFromJob({
      facts: row.facts,
      extraEmails: [row.notification_email, row.desc_email],
    });
    return {
      id: row.id,
      company: row.company,
      title: row.title,
      city: row.city,
      status: row.status,
      source: row.source,
      placementTier: row.placement_tier,
      placementActive: row.placement_active,
      suggestedEmail: contacts.emails[0] || '',
      pendingInvoiceNumber: row.pending_number,
    };
  });
}

export async function createManualInvoiceInTx(
  c: PoolClient,
  input: unknown,
): Promise<{ invoice: CompanyInvoiceDetails; emailQueued: boolean }> {
  const data = manualInvoiceSchema.parse(input);
  const mode = data.mode ?? (data.jobId ? 'job' : 'standalone');
  const email = data.billingEmail.trim().toLowerCase();
  const shouldEmail = data.sendEmail && Boolean(email);
  const payerTaxId = data.payerTaxId.trim();

  if (mode === 'standalone') {
    const payerName = data.payerName.trim();
    const title = data.vacancyTitle.trim();
    const invoice = await createInvoiceDetails(c, {
      id: null,
      company: payerName,
      payerTaxId,
      title,
      billingEmail: shouldEmail ? email : '',
      placement: data.placement,
      amountGel: data.amountGel,
      serviceDays: data.serviceDays,
      serviceDescription: data.serviceDescription.trim(),
      skipEmail: !shouldEmail,
    });

    await c.query(
      `INSERT INTO audit_log(job_id, action, actor, after_data)
       VALUES(NULL, 'invoice.created.manual', 'admin', $1)`,
      [
        {
          invoiceNumber: invoice.number,
          placement: data.placement,
          amountGel: invoice.amountGel,
          serviceDays: invoice.serviceDays,
          payerName,
          payerTaxId,
          vacancyTitle: title,
          emailQueued: shouldEmail,
        },
      ],
    );

    return { invoice, emailQueued: shouldEmail };
  }

  const job = (
    await c.query<{
      id: string;
      status: string;
      placement_tier: PlacementTier;
      placement_expires_at: Date | null;
      company: string;
      title: string;
    }>(
      `SELECT
         id,
         status,
         placement_tier,
         placement_expires_at,
         btrim(COALESCE(published->>'company', draft->>'company', '')) AS company,
         btrim(COALESCE(published->>'title', draft->>'title', '')) AS title
       FROM jobs
       WHERE id = $1
       FOR UPDATE`,
      [data.jobId],
    )
  ).rows[0];

  if (!job) throw new ApiError('ვაკანსია ვერ მოიძებნა', 404);
  if (!['published', 'pending'].includes(job.status)) {
    throw new ApiError(
      'ინვოისის შექმნა მხოლოდ აქტიურ ან შესამოწმებელ ვაკანსიაზე შეიძლება',
      409,
    );
  }

  const existing = await currentJobInvoice(c, job.id);
  if (existing) {
    if (existing.status === 'pending') {
      throw new ApiError(
        'ამ ვაკანსიაზე გადასახდელი ინვოისი უკვე არსებობს. ჯერ გააუქმე ძველი ინვოისი ან დაადასტურე გადახდა.',
        409,
      );
    }
    if (
      existing.status === 'refund_required' ||
      existing.status === 'refunded'
    ) {
      throw new ApiError(
        'ამ ვაკანსიის წინა ინვოისი დაბრუნების სტატუსშია',
        409,
      );
    }
    if (existing.status === 'paid' && !existing.activated_at) {
      throw new ApiError(
        'ამ ვაკანსიაზე უკვე არსებობს გადახდილი, ჯერ გაუაქტიურებელი ინვოისი',
        409,
      );
    }
  }

  const isActivePaid =
    job.placement_tier !== 'standard' &&
    job.placement_expires_at != null &&
    new Date(job.placement_expires_at).getTime() > Date.now();
  if (isActivePaid) {
    throw new ApiError(
      'ამ ვაკანსიაზე ფასიანი განთავსება უკვე აქტიურია',
      409,
    );
  }

  const payerName = data.payerName.trim() || job.company || 'დამსაქმებელი';
  const title = data.vacancyTitle.trim() || job.title || 'ვაკანსია';

  const invoice = await createInvoiceDetails(c, {
    id: job.id,
    company: payerName,
    payerTaxId,
    title,
    billingEmail: shouldEmail ? email : '',
    placement: data.placement,
    skipEmail: !shouldEmail,
  });

  await c.query(
    `INSERT INTO audit_log(job_id, action, actor, after_data)
     VALUES($1, 'invoice.created.manual', 'admin', $2)`,
    [
      job.id,
      {
        invoiceNumber: invoice.number,
        placement: data.placement,
        amountGel: invoice.amountGel,
        payerName,
        payerTaxId,
        emailQueued: shouldEmail,
      },
    ],
  );

  return { invoice, emailQueued: shouldEmail };
}

export async function createManualInvoice(input: unknown) {
  return transaction((c) => createManualInvoiceInTx(c, input));
}

const invoiceActionSchema = z.object({
  invoiceId: z.uuid('ინვოისის ID არასწორია'),
  action: z.enum(['confirm-payment', 'cancel']),
});

export async function handleBillingInvoiceActionInTx(
  c: PoolClient,
  input: unknown,
): Promise<{
  ok: true;
  action: 'confirm-payment' | 'cancel';
  activated: boolean;
  jobId: string | null;
}> {
  const { invoiceId, action } = invoiceActionSchema.parse(input);

  const invoice = (
    await c.query<{
      id: string;
      job_id: string | null;
      status: string;
      placement_tier: PaidPlacement;
      activated_at: Date | null;
      amount_gel: number;
      number: string;
    }>('SELECT * FROM job_invoices WHERE id = $1 FOR UPDATE', [invoiceId])
  ).rows[0];
  if (!invoice) throw new ApiError('ინვოისი ვერ მოიძებნა', 404);

  const job = invoice.job_id
    ? (
        await c.query<{
          id: string;
          status: string;
          placement_tier: PlacementTier;
          placement_expires_at: Date | null;
          company: string;
        }>(
          `SELECT
             id,
             status,
             placement_tier,
             placement_expires_at,
             btrim(COALESCE(published->>'company', draft->>'company', '')) AS company
           FROM jobs
           WHERE id = $1
           FOR UPDATE`,
          [invoice.job_id],
        )
      ).rows[0]
    : null;
  if (invoice.job_id && !job) throw new ApiError('ვაკანსია ვერ მოიძებნა', 404);

  if (action === 'cancel') {
    if (invoice.status !== 'pending' || invoice.activated_at) {
      throw new ApiError(
        'გაუქმება მხოლოდ გადაუხდელ, მოლოდინში მყოფ ინვოისზე შეიძლება',
        409,
      );
    }
    await c.query(
      `UPDATE job_invoices SET status = 'cancelled' WHERE id = $1`,
      [invoice.id],
    );
    await c.query(
      `UPDATE invoice_email_delivery
       SET status = 'cancelled', locked_until = NULL, last_error = 'invoice_cancelled'
       WHERE invoice_id = $1 AND status IN ('pending', 'sending')`,
      [invoice.id],
    );
    await c.query(
      `INSERT INTO audit_log(job_id, action, actor, after_data)
       VALUES($1, 'invoice.cancelled.manual', 'admin', $2)`,
      [
        job?.id ?? null,
        {
          invoiceId: invoice.id,
          invoiceNumber: invoice.number,
          amountGel: invoice.amount_gel,
        },
      ],
    );
    return { ok: true, action, activated: false, jobId: job?.id ?? null };
  }

  // action === 'confirm-payment'
  if (job && ['rejected', 'archived', 'merged'].includes(job.status)) {
    throw new ApiError('ეს განცხადება გაუქმებულია', 409);
  }

  await confirmInvoice(c, invoice.id, 'confirm-payment');

  // Standalone company invoice (no linked job yet): mark paid cleanly.
  if (!job) {
    return { ok: true, action, activated: false, jobId: null };
  }

  // If the vacancy is already published (e.g., an upgraded catalogue or active company job),
  // activate its paid placement immediately and pause scraper overwrite.
  if (job.status === 'published') {
    const requested = invoice.placement_tier ?? 'premium';
    await approvePlacement(c, job, job.company, requested);
    await c.query(
      `UPDATE jobs
       SET automation_paused = true,
           needs_review = false,
           version = version + 1,
           updated_at = now()
       WHERE id = $1`,
      [job.id],
    );
    return { ok: true, action, activated: true, jobId: job.id };
  }

  return { ok: true, action, activated: false, jobId: job.id };
}

export async function handleBillingInvoiceAction(input: unknown) {
  return transaction((c) => handleBillingInvoiceActionInTx(c, input));
}
