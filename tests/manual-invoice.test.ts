import assert from 'node:assert/strict';
import test from 'node:test';
import type { PoolClient } from 'pg';
import { manualInvoiceSchema, premiumPriceGEL, vipPriceGEL } from '../lib/billing';
import {
  createManualInvoiceInTx,
  handleBillingInvoiceActionInTx,
} from '../lib/server/manual-billing';

const JOB_ID = '11111111-1111-4111-8111-111111111111';
const INVOICE_ID = '22222222-2222-4222-8222-222222222222';
const SETTINGS = {
  payee_name: 'ი/მ ლუკა კაპანაძე',
  payee_tax_id: '01001012345',
  bank_name: 'საქართველოს ბანკი',
  iban: 'GE29NB0000000101904917',
};

function makeFakeClient(options: {
  job?: {
    id: string;
    status: string;
    placement_tier: string;
    placement_expires_at: Date | null;
    company: string;
    title: string;
  } | null;
  invoice?: Record<string, unknown> | null;
  hasSubmission?: boolean;
}) {
  const calls: { sql: string; values: unknown[] }[] = [];
  let invoiceState = options.invoice ? { ...options.invoice } : null;

  const c = {
    async query(sql: string, values: unknown[] = []) {
      calls.push({ sql, values });
      if (sql.includes('FROM billing_settings')) {
        return { rows: [SETTINGS], rowCount: 1 };
      }
      if (sql.includes('FROM jobs') && sql.includes('FOR UPDATE')) {
        if (sql.includes('SELECT draft,published FROM jobs')) {
          return {
            rows: [{ draft: { deadline: '2026-12-20' }, published: { deadline: '2026-12-20' } }],
            rowCount: 1,
          };
        }
        return { rows: options.job ? [options.job] : [], rowCount: options.job ? 1 : 0 };
      }
      if (sql.includes('FROM job_submissions')) {
        return {
          rows: options.hasSubmission ? [{ bonus_company_key: null }] : [],
          rowCount: options.hasSubmission ? 1 : 0,
        };
      }
      if (sql.includes('SELECT * FROM job_invoices WHERE id')) {
        return { rows: invoiceState ? [invoiceState] : [], rowCount: invoiceState ? 1 : 0 };
      }
      if (sql.includes('SELECT * FROM job_invoices WHERE job_id')) {
        return { rows: invoiceState ? [invoiceState] : [], rowCount: invoiceState ? 1 : 0 };
      }
      if (sql.includes('INSERT INTO job_invoices')) {
        invoiceState = {
          id: values[0],
          number: '77',
          token: values[1],
          job_id: values[2],
          amount_gel: values[3],
          service_days: values[4],
          payer_name: values[5],
          vacancy_title: values[6],
          payee_name: values[7],
          bank_name: values[8],
          iban: values[9],
          placement_tier: values[10],
          renewal_for_expires_at: values[11],
          payer_tax_id: values[12],
          service_description: values[13],
          payee_tax_id: values[14],
          status: 'pending',
          created_at: new Date('2026-12-04T12:00:00Z'),
          paid_at: null,
          activated_at: null,
        };
        return { rows: [invoiceState], rowCount: 1 };
      }
      if (sql.includes("UPDATE job_invoices SET status='paid'")) {
        if (invoiceState) {
          invoiceState = {
            ...invoiceState,
            status: 'paid',
            paid_at: new Date('2026-12-04T12:05:00Z'),
          };
        }
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('UPDATE job_invoices SET activated_at=now()')) {
        const now = new Date('2026-12-04T12:05:01Z');
        if (invoiceState) invoiceState = { ...invoiceState, activated_at: now };
        return { rows: [{ activated_at: now }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
  } as unknown as PoolClient;

  return { c, calls };
}

void test('manualInvoiceSchema validates WhatsApp-only and email-enabled inputs', () => {
  const waOnly = manualInvoiceSchema.parse({
    jobId: JOB_ID,
    placement: 'vip',
    payerName: 'შპს იზივეი',
    billingEmail: '',
    sendEmail: false,
  });
  assert.equal(waOnly.sendEmail, false);

  assert.throws(
    () =>
      manualInvoiceSchema.parse({
        jobId: JOB_ID,
        placement: 'premium',
        billingEmail: '',
        sendEmail: true,
      }),
    /ელფოსტაზე გასაგზავნად/,
  );

  assert.throws(
    () =>
      manualInvoiceSchema.parse({
        jobId: JOB_ID,
        placement: 'vip',
        billingEmail: 'not-an-email',
        sendEmail: false,
      }),
    /შეამოწმე ელფოსტის მისამართი/,
  );
});

void test('createManualInvoiceInTx creates WhatsApp-only invoice without queueing email, and queues email when sendEmail=true', async () => {
  const job = {
    id: JOB_ID,
    status: 'published',
    placement_tier: 'standard',
    placement_expires_at: null,
    company: 'იზივეი',
    title: 'გაყიდვების მენეჯერი',
  };

  const wa = makeFakeClient({ job });
  const res1 = await createManualInvoiceInTx(wa.c, {
    jobId: JOB_ID,
    placement: 'vip',
    payerName: 'შპს იზივეი',
    sendEmail: false,
  });
  assert.equal(res1.emailQueued, false);
  assert.equal(res1.invoice.amountGel, vipPriceGEL);
  assert.equal(res1.invoice.placementTier, 'vip');
  assert.ok(res1.invoice.url.startsWith('/invoices/'));
  assert.equal(
    wa.calls.some((call) => call.sql.includes('INSERT INTO invoice_email_delivery')),
    false,
  );
  assert.equal(
    wa.calls.some((call) => call.sql.includes('invoice.created.manual')),
    true,
  );

  const emailed = makeFakeClient({ job });
  const res2 = await createManualInvoiceInTx(emailed.c, {
    jobId: JOB_ID,
    placement: 'premium',
    billingEmail: 'hr@easyway.ge',
    sendEmail: true,
  });
  assert.equal(res2.emailQueued, true);
  assert.equal(res2.invoice.amountGel, premiumPriceGEL);
  assert.equal(
    emailed.calls.some((call) =>
      call.sql.includes('INSERT INTO invoice_email_delivery'),
    ),
    true,
  );
});

void test('createManualInvoiceInTx blocks duplicate pending invoice and active paid placement, but allows re-issuing after cancelled', async () => {
  const baseJob = {
    id: JOB_ID,
    status: 'published',
    placement_tier: 'standard',
    placement_expires_at: null,
    company: 'იზივეი',
    title: 'გაყიდვების მენეჯერი',
  };

  const withPending = makeFakeClient({
    job: baseJob,
    invoice: { id: INVOICE_ID, status: 'pending', activated_at: null },
  });
  await assert.rejects(
    createManualInvoiceInTx(withPending.c, {
      jobId: JOB_ID,
      placement: 'vip',
      sendEmail: false,
    }),
    /გადასახდელი ინვოისი უკვე არსებობს/,
  );

  const withActiveVip = makeFakeClient({
    job: {
      ...baseJob,
      placement_tier: 'vip',
      placement_expires_at: new Date(Date.now() + 86400000),
    },
  });
  await assert.rejects(
    createManualInvoiceInTx(withActiveVip.c, {
      jobId: JOB_ID,
      placement: 'premium',
      sendEmail: false,
    }),
    /უკვე აქტიურია/,
  );

  const afterCancel = makeFakeClient({
    job: baseJob,
    invoice: { id: INVOICE_ID, status: 'cancelled', activated_at: null },
  });
  const ok = await createManualInvoiceInTx(afterCancel.c, {
    jobId: JOB_ID,
    placement: 'premium',
    sendEmail: false,
  });
  assert.equal(ok.invoice.amountGel, premiumPriceGEL);
});

void test('handleBillingInvoiceActionInTx confirms and auto-activates placement on a published scraped job, and cancels pending invoices', async () => {
  const scrapedPublished = makeFakeClient({
    job: {
      id: JOB_ID,
      status: 'published',
      placement_tier: 'standard',
      placement_expires_at: null,
      company: 'იზივეი',
      title: 'გაყიდვების მენეჯერი',
    },
    hasSubmission: false,
    invoice: {
      id: INVOICE_ID,
      job_id: JOB_ID,
      status: 'pending',
      placement_tier: 'premium',
      amount_gel: premiumPriceGEL,
      service_days: 30,
      activated_at: null,
      number: '77',
      renewal_for_expires_at: null,
    },
  });

  const confirmed = await handleBillingInvoiceActionInTx(scrapedPublished.c, {
    invoiceId: INVOICE_ID,
    action: 'confirm-payment',
  });
  assert.equal(confirmed.activated, true);
  assert.equal(
    scrapedPublished.calls.some((call) => call.sql.includes('automation_paused = true')),
    true,
  );
  assert.equal(
    scrapedPublished.calls.some((call) => call.sql.includes('UPDATE jobs SET placement_tier=$3')),
    true,
  );

  const pendingJob = makeFakeClient({
    job: {
      id: JOB_ID,
      status: 'pending',
      placement_tier: 'standard',
      placement_expires_at: null,
      company: 'იზივეი',
      title: 'გაყიდვების მენეჯერი',
    },
    hasSubmission: true,
    invoice: {
      id: INVOICE_ID,
      job_id: JOB_ID,
      status: 'pending',
      placement_tier: 'vip',
      amount_gel: vipPriceGEL,
      service_days: 30,
      activated_at: null,
      number: '78',
      renewal_for_expires_at: null,
    },
  });

  const cancelled = await handleBillingInvoiceActionInTx(pendingJob.c, {
    invoiceId: INVOICE_ID,
    action: 'cancel',
  });
  assert.equal(cancelled.activated, false);
  assert.equal(
    pendingJob.calls.some((call) => call.sql.includes("status = 'cancelled'")),
    true,
  );
});

void test('standalone company invoice creates without job_id, stores payer tax ID, and confirms cleanly', async () => {
  const standalone = makeFakeClient({ job: null });
  const created = await createManualInvoiceInTx(standalone.c, {
    mode: 'standalone',
    placement: 'premium',
    payerName: 'შპს ოლიმპი',
    payerTaxId: '421277460',
    vacancyTitle: 'გაყიდვების მენეჯერი',
    amountGel: 150,
    serviceDays: 30,
    serviceDescription: 'სუპერ VIP პაკეტი (3 ვაკანსია)',
    sendEmail: false,
  });
  assert.equal(created.emailQueued, false);
  assert.equal(created.invoice.amountGel, 150);
  assert.equal(created.invoice.payeeName, 'ი/მ ლუკა კაპანაძე');
  const insertCall = standalone.calls.find((c) =>
    c.sql.includes('INSERT INTO job_invoices'),
  )!;
  assert.equal(insertCall.values[2], null);
  assert.equal(insertCall.values[5], 'შპს ოლიმპი');
  assert.equal(insertCall.values[12], '421277460');

  const paid = await handleBillingInvoiceActionInTx(standalone.c, {
    invoiceId: insertCall.values[0] as string,
    action: 'confirm-payment',
  });
  assert.equal(paid.activated, false);
  assert.equal(paid.jobId, null);
});
