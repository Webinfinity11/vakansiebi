import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '../lib/server/db';
import { submitJob } from '../lib/server/job-submissions';
import { mutateJob, publicJobs } from '../lib/server/jobs';
import { getInvoice } from '../lib/server/billing';
import { deliverInvoiceEmails } from '../lib/server/invoice-email';
import { submissionDate } from '../lib/job-submission';
import { validGeorgianIban, invoiceNumber } from '../lib/billing';

void test('invoice numbers and Georgian account checks reject broken details', () => {
  assert.equal(invoiceNumber('2'), '000002');
  assert.equal(invoiceNumber(4), '000004');
  assert.equal(invoiceNumber(123), '000123');
  assert.equal(invoiceNumber(999999), '999999');
  assert.throws(() => invoiceNumber(1000000));
  assert.equal(validGeorgianIban('GE00ZZ0000000000000000'), false);
  assert.equal(validGeorgianIban('invalid'), false);
});
void test(
  'premium needs a private fixed-price invoice, payment approval, and never renews on editing',
  { skip: process.env.RUN_DB_TESTS !== '1' },
  async () => {
    assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/ertad_test');
    process.env.SESSION_SECRET ||=
      'isolated-submission-test-secret-at-least-32-characters';
    const ids: string[] = [];
    const old = (await db().query('SELECT * FROM billing_settings')).rows[0];
    const bban = 'ZZ0000000000000000';
    const rearranged = (bban + 'GE00').replace(/[A-Z]/g, (c) =>
      String(c.charCodeAt(0) - 55),
    );
    const iban =
      'GE' +
      String(BigInt(98) - (BigInt(rearranged) % BigInt(97))).padStart(2, '0') +
      bban;
    assert.equal(validGeorgianIban(iban), true);
    const key = 'INVOICETEST' + randomUUID();
    const payload = {
      requestId: randomUUID(),
      placement: 'premium',
      title: key,
      company: key + ' LLC',
      category: 'ტექნოლოგიები',
      city: 'თბილისი',
      mode: 'ადგილზე',
      employmentType: 'სრული განაკვეთი',
      salaryFrom: '',
      salaryTo: '',
      salaryPeriod: 'თვე',
      deadline: submissionDate(new Date(Date.now() + 30 * 86400000)),
      description:
        'This is an isolated test vacancy for verifying bank transfer invoices and moderation. No actual job, customer or payment is involved.',
      contact: 'hr@example.com',
      notificationEmail: 'owner@example.com',
      billingEmail: 'billing@example.com',
      consent: true,
      fax: '',
    };
    try {
      await db().query('DELETE FROM billing_settings');
      await assert.rejects(submitJob(payload, key), /რეკვიზიტები/);
      assert.equal(
        (
          await db().query(
            "SELECT count(*)::int total FROM jobs WHERE draft->>'title'=$1",
            [key],
          )
        ).rows[0].total,
        0,
        'missing billing details rolls back the submission',
      );
      await db().query(
        'INSERT INTO billing_settings(id,payee_name,bank_name,iban) VALUES(true,$1,$2,$3)',
        ['TEST recipient', 'TEST bank', iban],
      );
      const received = await submitJob(
        { ...payload, amount_gel: 1, paid: true },
        key,
      );
      ids.push(received.id);
      assert.ok(received.invoiceUrl);
      const beforeEdit = (
        await db().query('SELECT draft,version FROM jobs WHERE id=$1', [
          received.id,
        ])
      ).rows[0];
      await assert.rejects(
        mutateJob(
          {
            id: received.id,
            version: beforeEdit.version,
            action: 'save',
            draft: { ...beforeEdit.draft, title: key + ' failed edit' },
          },
          undefined,
          async () => {
            throw Error('related billing failed');
          },
        ),
        /related billing failed/,
      );
      const afterFailedEdit = (
        await db().query('SELECT draft,version FROM jobs WHERE id=$1', [
          received.id,
        ])
      ).rows[0];
      assert.deepEqual(
        afterFailedEdit,
        beforeEdit,
        'related invoice failure rolls back the vacancy edit and version',
      );
      const retry = await submitJob(payload, key);
      assert.equal(retry.invoiceUrl, received.invoiceUrl);
      const token = received.invoiceUrl!.split('/').pop()!;
      let inv = await getInvoice(token);
      assert.equal(inv.amount_gel, 100);
      assert.equal(inv.placement_tier, 'premium');
      assert.equal(inv.service_days, 30);
      assert.equal(inv.status, 'pending');
      const queued = (
        await db().query(
          'SELECT * FROM invoice_email_delivery WHERE invoice_id=$1',
          [inv.id],
        )
      ).rows[0];
      assert.deepEqual(queued.payload.to, ['billing@example.com']);
      assert.deepEqual(queued.payload.bcc, ['info@jobx.ge']);
      for (const body of [queued.payload.html, queued.payload.text])
        assert.match(
          body,
          /100 ₾[\s\S]*· 30 დღე|· 30 დღე[\s\S]*100 ₾/,
          'invoice mail states the same price and term that activation applies',
        );
      assert.equal(queued.status, 'pending');
      const oldFetch = globalThis.fetch;
      const oldToken = process.env.RESEND_API_KEY;
      const oldEnabled = process.env.INVOICE_EMAIL_ENABLED;
      const keys: string[] = [];
      try {
        globalThis.fetch = async (url, init) => {
          assert.equal(url, 'https://api.resend.com/emails');
          keys.push(new Headers(init?.headers).get('Idempotency-Key')!);
          if (keys.length === 1) throw new Error('simulated timeout');
          assert.equal(typeof init?.body, 'string');
          assert.deepEqual(JSON.parse(init!.body as string), queued.payload);
          return Response.json({ id: 'test-provider-id' });
        };
        process.env.RESEND_API_KEY = 'test-only';
        process.env.INVOICE_EMAIL_ENABLED = 'true';
        assert.equal((await deliverInvoiceEmails(received.id)).failed, 1);
        assert.equal(
          (await deliverInvoiceEmails(received.id)).sent,
          0,
          'backoff prevents immediate retries',
        );
        await db().query(
          'UPDATE invoice_email_delivery SET next_attempt_at=now() WHERE invoice_id=$1',
          [inv.id],
        );
        const attempts = await Promise.all([
          deliverInvoiceEmails(received.id),
          deliverInvoiceEmails(received.id),
        ]);
        assert.equal(
          attempts.reduce((sum, result) => sum + result.sent, 0),
          1,
        );
        assert.equal(keys.length, 2, 'only one sender claims a retry');
        assert.equal(
          keys[0],
          keys[1],
          'provider deduplicates an uncertain first attempt',
        );
        assert.equal(
          (await deliverInvoiceEmails(received.id)).sent,
          0,
          'sent messages stay sent',
        );
        const delivered = (
          await db().query(
            'SELECT * FROM invoice_email_delivery WHERE invoice_id=$1',
            [inv.id],
          )
        ).rows[0];
        assert.equal(delivered.status, 'sent');
        assert.equal(delivered.provider_id, 'test-provider-id');
        const changedRecipient = await submitJob(
          { ...payload, billingEmail: 'another@example.com' },
          key,
        );
        assert.equal(changedRecipient.id, received.id);
        assert.deepEqual(
          (
            await db().query(
              'SELECT payload FROM invoice_email_delivery WHERE invoice_id=$1',
              [inv.id],
            )
          ).rows[0].payload.to,
          ['billing@example.com'],
        );
      } finally {
        globalThis.fetch = oldFetch;
        if (oldToken === undefined) delete process.env.RESEND_API_KEY;
        else process.env.RESEND_API_KEY = oldToken;
        if (oldEnabled === undefined) delete process.env.INVOICE_EMAIL_ENABLED;
        else process.env.INVOICE_EMAIL_ENABLED = oldEnabled;
      }

      assert.equal(await getInvoice(received.id), null);
      await db().query(
        "UPDATE billing_settings SET payee_name='CHANGED recipient'",
      );
      assert.equal(
        (await getInvoice(token)).payee_name,
        'TEST recipient',
        'issued payment instructions never change after settings edits',
      );
      await assert.rejects(
        mutateJob({
          id: received.id,
          version: 1,
          action: 'publish',
          placement: 'premium',
        }),
        /ჩარიცხვა/,
      );
      await assert.rejects(
        mutateJob({ id: received.id, version: 1, action: 'publish' }),
        /ჩარიცხვა/,
        'omitting placement cannot bypass payment',
      );
      await mutateJob({
        id: received.id,
        version: 1,
        action: 'confirm-payment',
      });
      assert.equal(
        (await publicJobs(new URLSearchParams({ ids: received.id }))).total,
        0,
        'payment alone does not publish a vacancy',
      );
      await mutateJob({
        id: received.id,
        version: 2,
        action: 'publish',
        placement: 'premium',
      });
      inv = await getInvoice(token);
      assert.equal(inv.status, 'paid');
      assert.ok(inv.activated_at);
      const published = (
        await publicJobs(new URLSearchParams({ ids: received.id }))
      ).jobs[0];
      assert.equal(published.placement.tier, 'premium');
      const end = published.placement.expiresAt;
      assert.equal(
        Date.parse(end) - new Date(inv.activated_at).getTime(),
        30 * 86400000,
        'premium lasts 30 days from activation, not from invoice creation',
      );
      await mutateJob({
        id: received.id,
        version: 3,
        action: 'publish',
        placement: 'premium',
      });
      assert.equal(
        (await publicJobs(new URLSearchParams({ ids: received.id }))).jobs[0]
          .placement.expiresAt,
        end,
      );
      const unpaid = await submitJob(
        { ...payload, requestId: randomUUID(), title: key + ' unpaid' },
        key,
      );
      ids.push(unpaid.id);
      await mutateJob({ id: unpaid.id, version: 1, action: 'reject' });
      assert.equal(
        (await getInvoice(unpaid.invoiceUrl!.split('/').pop()!)).status,
        'cancelled',
      );
      const paid = await submitJob(
        { ...payload, requestId: randomUUID(), title: key + ' refund' },
        key,
      );
      ids.push(paid.id);
      await mutateJob({ id: paid.id, version: 1, action: 'confirm-payment' });
      await mutateJob({ id: paid.id, version: 2, action: 'reject' });
      assert.equal(
        (await getInvoice(paid.invoiceUrl!.split('/').pop()!)).status,
        'refund_required',
      );
      await mutateJob({ id: paid.id, version: 3, action: 'confirm-refund' });
      assert.equal(
        (await getInvoice(paid.invoiceUrl!.split('/').pop()!)).status,
        'refunded',
      );
      const legacy = await submitJob(
        { ...payload, requestId: randomUUID(), title: key + ' legacy' },
        key + '-legacy',
      );
      ids.push(legacy.id);
      await db().query(
        'UPDATE job_invoices SET amount_gel=20 WHERE job_id=$1',
        [legacy.id],
      );
      await mutateJob({ id: legacy.id, version: 1, action: 'confirm-payment' });
      await assert.rejects(
        mutateJob({
          id: legacy.id,
          version: 2,
          action: 'publish',
          placement: 'vip',
        }),
        /ჩარიცხვა/,
        'a paid legacy premium invoice cannot be reused as VIP',
      );
      await mutateJob({
        id: legacy.id,
        version: 2,
        action: 'publish',
        placement: 'premium',
      });
      assert.equal(
        (await getInvoice(legacy.invoiceUrl!.split('/').pop()!)).amount_gel,
        20,
      );
      const fallback = await submitJob(
        { ...payload, requestId: randomUUID(), billingEmail: '' },
        key,
      );
      ids.push(fallback.id);
      const fallbackMail = (
        await db().query(
          'SELECT e.payload FROM invoice_email_delivery e JOIN job_invoices i ON i.id=e.invoice_id WHERE i.job_id=$1',
          [fallback.id],
        )
      ).rows[0];
      assert.deepEqual(
        fallbackMail.payload.to,
        [payload.notificationEmail],
        'Invoice uses the mandatory notification address unless another billing email was supplied',
      );
    } finally {
      await db().query(
        'DELETE FROM job_invoices WHERE job_id=ANY($1::uuid[])',
        [ids],
      );
      await db().query(
        'DELETE FROM job_submissions WHERE job_id=ANY($1::uuid[])',
        [ids],
      );
      await db().query('DELETE FROM audit_log WHERE job_id=ANY($1::uuid[])', [
        ids,
      ]);
      await db().query(
        'DELETE FROM source_items WHERE job_id=ANY($1::uuid[])',
        [ids],
      );
      await db().query('DELETE FROM jobs WHERE id=ANY($1::uuid[])', [ids]);
      await db().query('DELETE FROM billing_settings');
      if (old)
        await db().query(
          'INSERT INTO billing_settings(id,payee_name,bank_name,iban) VALUES(true,$1,$2,$3)',
          [old.payee_name, old.bank_name, old.iban],
        );
      await db().end();
    }
  },
);
