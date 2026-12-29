import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { Client } from 'pg';
import { db } from '../lib/server/db';
import { createCompanyAccount } from '../lib/server/company-accounts';
import { loginCompany, companyIdentity, changeCompanyPassword } from '../lib/server/company-auth';
import { changeCompanyJob, companyJobs } from '../lib/server/company-jobs';
import { newCompanyJob } from '../lib/company-job-form';
import { adminJobs, mutateJob } from '../lib/server/jobs';
import { adminOverview } from '../lib/server/admin-overview';
import { addSubmissionBlock, removeSubmissionBlock } from '../lib/server/submission-blocks';
import { auditHistory } from '../lib/server/audit-history';

void test(
  'an employer edit of a live vacancy waits in the queue; refusing it restores the live text and its date',
  { skip: process.env.RUN_DB_TESTS !== '1' },
  async () => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
    assert.equal(url.pathname, '/ertad_test');
    const schema = 'edit_queue_' + randomUUID().replaceAll('-', '');
    const c = new Client({ connectionString: url.href });
    await c.connect();
    const saved = { ...process.env };
    process.env.COMPANY_PORTAL_ENABLED = 'true';
    process.env.SESSION_SECRET = 'test-company-session-secret-32-bytes-long';
    try {
      await c.query(`CREATE SCHEMA ${schema}`);
      await c.query(`SET search_path TO ${schema}`);
      for (const name of readdirSync('db/migrations').filter((n) => n.endsWith('.sql')).sort())
        await c.query(readFileSync('db/migrations/' + name, 'utf8'));
      url.searchParams.set('options', '-c search_path=' + schema);
      process.env.DATABASE_URL = url.href;
      const account = await createCompanyAccount({
        name: 'ტესტ რიგი', username: 'edit-queue', email: 'queue@example.org', confirmed: true,
      });
      const first = (await companyIdentity(await loginCompany('edit-queue', account.password, '127.0.0.1')))!;
      await changeCompanyPassword(first, account.password, 'Changed-Password-2026!');
      const owner = (await companyIdentity(await loginCompany('edit-queue', 'Changed-Password-2026!', '127.0.0.1')))!;
      await changeCompanyJob(owner, {
        action: 'create', requestId: randomUUID(),
        form: {
          ...newCompanyJob(), title: 'კონსულტანტი', category: 'გაყიდვები', contact: 'queue@example.org',
          description: 'ვეძებთ კონსულტანტს სრული განაკვეთით. მოვალეობაა მომხმარებლის დახმარება.',
        },
      });
      const job = async () => (await companyJobs(owner))[0];
      const record = async () => (await db().query('SELECT * FROM jobs')).rows[0];
      let current = await job();
      await mutateJob({ id: current.id, version: current.version, action: 'publish' });
      const since = (await record()).published_at as Date;
      assert.equal((await adminJobs('submissions', '')).total, 0);

      const edit = async (city: string) => {
        current = await job();
        await changeCompanyJob(owner, {
          action: 'save', id: current.id, version: current.version, form: { ...current.form, city },
        });
      };
      await edit('ბათუმი');
      const queue = await adminJobs('submissions', '');
      assert.equal(queue.total, 1);
      assert.equal(queue.counts.submissions, 1);
      // The employer's live vacancy must not be taken for an imported one to publish in bulk.
      assert.equal(queue.counts.imported, 0);
      assert.equal(queue.jobs[0].employer_edit, true);
      assert.equal((await adminOverview(1)).submissions.waiting, 1);
      assert.ok((await auditHistory({})).entries.some((e) => e.action === 'save' && e.actor.startsWith('company:')));

      current = await job();
      await mutateJob({ id: current.id, version: current.version, action: 'dismiss-update' });
      let row = await record();
      assert.equal(row.draft.city, 'თბილისი');
      assert.deepEqual(row.draft, row.published);
      assert.equal((await adminJobs('submissions', '')).total, 0);

      await edit('ქუთაისი');
      current = await job();
      await mutateJob({ id: current.id, version: current.version, action: 'publish' });
      row = await record();
      assert.equal(row.published.city, 'ქუთაისი');
      // An edit does not send the vacancy back to the top of the newest list.
      assert.equal(row.published_at.getTime(), since.getTime());

      // A blocked sender cannot change a vacancy from the workspace either.
      await addSubmissionBlock('queue@example.org');
      await assert.rejects(edit('რუსთავი'), (error: unknown) => (error as { status?: number }).status === 403);
      assert.equal((await record()).draft.city, 'ქუთაისი');
      await removeSubmissionBlock('queue@example.org');
      await edit('რუსთავი');
      assert.equal((await record()).draft.city, 'რუსთავი');
    } finally {
      await db().end();
      delete (globalThis as { ertadPool?: unknown }).ertadPool;
      for (const key of ['DATABASE_URL', 'COMPANY_PORTAL_ENABLED', 'SESSION_SECRET'])
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      await c.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await c.end();
    }
  },
);
