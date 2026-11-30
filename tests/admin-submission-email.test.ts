import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { adminSubmissionEmail } from '../lib/admin-review-email';
import { invoiceContact } from '../lib/billing';
import { submissionDate } from '../lib/job-submission';

void test('the new vacancy message names the vacancy, company, tier and source, escaped', () => {
  const email = adminSubmissionEmail(
    { title: '<b>მოლარე</b>', company: 'შპს მაგალითი', city: 'ბათუმი', placement: 'premium', fromAccount: false },
    'owner@example.com',
    'https://jobx.ge/ignored',
  );
  assert.deepEqual(email.to, ['owner@example.com']);
  assert.equal(email.from, `JOBX <${invoiceContact.email}>`);
  assert.match(email.subject, /ახალი ვაკანსია: <b>მოლარე<\/b>/);
  for (const content of [email.text, email.html]) {
    assert.match(content, /შპს მაგალითი/);
    assert.match(content, /ბათუმი/);
    assert.match(content, /სუპერ VIP/);
    assert.match(content, /რეგისტრაციის გარეშე/);
  }
  assert.match(email.html, /&lt;b&gt;მოლარე&lt;\/b&gt;/);
  assert.doesNotMatch(email.html, /<b>მოლარე/);
  assert.match(email.html, /href="https:\/\/jobx.ge\/admin"/);
  const standard = adminSubmissionEmail(
    { title: '', company: '', city: '', placement: 'standard', fromAccount: true },
    'owner@example.com',
    'https://jobx.ge',
  );
  assert.match(standard.text, /უსათაურო ვაკანსია/);
  assert.match(standard.text, /სტანდარტული \(უფასო\)/);
  assert.match(standard.text, /კომპანიის კაბინეტიდან/);
  assert.throws(() => adminSubmissionEmail({ title: 'x', company: '', city: '', placement: 'vip', fromAccount: false }, 'bad', 'https://jobx.ge'));
});

void test(
  'every accepted submission queues exactly one message to the owner; a retry adds none',
  { skip: process.env.RUN_DB_TESTS !== '1' },
  async () => {
    const { db } = await import('../lib/server/db');
    const { submitJob } = await import('../lib/server/job-submissions');
    assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/ertad_test');
    process.env.SESSION_SECRET ||= 'isolated-submission-test-secret-at-least-32-characters';
    const previous = process.env.ADMIN_NOTIFY_EMAIL;
    const key = 'ADMINMAILTEST' + randomUUID().replaceAll('-', '');
    const form = (requestId: string) => ({
      requestId,
      placement: 'standard',
      title: 'საწყობის ოპერატორი',
      company: key,
      category: '',
      city: 'თბილისი',
      mode: 'ადგილზე',
      employmentType: 'სრული განაკვეთი',
      salaryFrom: '',
      salaryTo: '',
      salaryPeriod: 'თვე',
      deadline: submissionDate(new Date(Date.now() + 30 * 86400000)),
      description: 'მოვალეობები: შეკვეთების მიღება და აღრიცხვა. გრაფიკი: ორშაბათიდან პარასკევამდე, 09:00–18:00.',
      contact: 'hr@example.com',
      notificationEmail: 'owner@example.com',
      consent: true,
      fax: '',
    });
    const ids: string[] = [];
    const queued = async (id: string) =>
      (await db().query("SELECT payload FROM notification_emails WHERE kind='admin_review' AND dedupe_key=$1", [`admin-submission:${id}`])).rows;
    try {
      process.env.ADMIN_NOTIFY_EMAIL = 'owner-alerts@example.com';
      const requestId = randomUUID();
      const first = await submitJob(form(requestId), 'admin-mail-test-' + key);
      ids.push(first.id);
      const rows = await queued(first.id);
      assert.equal(rows.length, 1);
      assert.deepEqual(rows[0].payload.to, ['owner-alerts@example.com']);
      assert.match(rows[0].payload.text, /საწყობის ოპერატორი/);
      assert.match(rows[0].payload.text, new RegExp(key));
      // The same request again (a lost response retried) is not a new vacancy.
      const retry = await submitJob(form(requestId), 'admin-mail-test-' + key);
      assert.equal(retry.id, first.id);
      assert.equal((await queued(first.id)).length, 1);
      // Without a configured address nothing is queued and the submission still works.
      delete process.env.ADMIN_NOTIFY_EMAIL;
      const second = await submitJob(form(randomUUID()), 'admin-mail-test-' + key);
      ids.push(second.id);
      assert.equal((await queued(second.id)).length, 0);
    } finally {
      if (previous === undefined) delete process.env.ADMIN_NOTIFY_EMAIL;
      else process.env.ADMIN_NOTIFY_EMAIL = previous;
      await db().query('DELETE FROM notification_emails WHERE dedupe_key=ANY($1::text[])', [ids.map(id => `admin-submission:${id}`)]);
      await db().query('DELETE FROM job_submissions WHERE job_id=ANY($1::uuid[])', [ids]);
      await db().query('DELETE FROM audit_log WHERE job_id=ANY($1::uuid[])', [ids]);
      await db().query('DELETE FROM source_items WHERE job_id=ANY($1::uuid[])', [ids]);
      await db().query('DELETE FROM jobs WHERE id=ANY($1::uuid[])', [ids]);
      await db().end();
    }
  },
);
