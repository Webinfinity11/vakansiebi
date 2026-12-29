import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { submissionDate } from '../lib/job-submission';

void test('rejecting as spam blocks the sender without a letter until the block is lifted', {
  skip: !process.env.DATABASE_URL,
}, async () => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
  assert.ok(['/jobx_company_local', '/ertad_test'].includes(url.pathname));
  process.env.SESSION_SECRET ||= 'isolated-submission-test-secret-at-least-32-characters';
  const { db } = await import('../lib/server/db');
  const { mutateJob } = await import('../lib/server/jobs');
  const { submitJob } = await import('../lib/server/job-submissions');
  const { recordJobRejection } = await import('../lib/server/job-rejections');
  const { addSubmissionBlock, removeSubmissionBlock, submissionBlocks } = await import('../lib/server/submission-blocks');
  const key = 'spamqa' + randomUUID().replaceAll('-', '').slice(0, 16);
  const domain = `${key}.example.com`;
  const ids: string[] = [];
  const send = async (from: string, contact = 'hr@example.org') => {
    const requestId = randomUUID();
    const result = await submitJob({
      requestId, placement: 'standard', title: 'გაყიდვების კონსულტანტი', company: key + requestId.slice(0, 6),
      category: '', city: 'თბილისი', mode: 'ადგილზე', employmentType: 'სრული განაკვეთი',
      salaryFrom: '1000', salaryTo: '1500', salaryPeriod: 'თვე',
      deadline: submissionDate(new Date(Date.now() + 20 * 86400000)),
      description: `მოვალეობები: მომხმარებელთან ურთიერთობა და პროდუქციის წარდგენა. სამუშაო გრაფიკი: ორშაბათიდან პარასკევის ჩათვლით. ${requestId}`,
      contact, notificationEmail: from, consent: true, fax: '',
    }, key + requestId);
    ids.push(result.id);
    return result.id;
  };
  const refused = (error: unknown) => (error as { status?: number }).status === 403;
  const count = async () => (await db().query('SELECT count(*)::int n FROM jobs WHERE id=ANY($1::uuid[])', [ids])).rows[0].n as number;
  try {
    const id = await send(`smm@${domain}`);
    await mutateJob({ id, version: 1, action: 'reject' }, undefined, async client => {
      assert.equal(await recordJobRejection(client, id, { reason: 'rules', note: 'სპამი' }, true), false);
    });
    assert.equal((await db().query('SELECT status FROM jobs WHERE id=$1', [id])).rows[0].status, 'rejected');
    assert.equal((await db().query("SELECT 1 FROM notification_emails WHERE dedupe_key LIKE $1", [`rejected:${id}:%`])).rowCount, 0);
    assert.deepEqual((await submissionBlocks()).map(b => b.value).filter(v => v.includes(key)).sort(), [`smm@${domain}`, domain].sort());

    await assert.rejects(send(`SMM@${domain}`), refused);
    await assert.rejects(send(`other@${domain}`), refused);
    await assert.rejects(send('someone@example.net', `jobs@${domain}`), refused);
    await send(`${key}@example.net`);
    assert.equal(await count(), 2);

    await removeSubmissionBlock(domain);
    await send(`other@${domain}`);
    await assert.rejects(send(`smm@${domain}`), refused);
    await addSubmissionBlock(`@${domain.toUpperCase()}`);
    await assert.rejects(send(`other@${domain}`), refused);
    await assert.rejects(addSubmissionBlock('gmail.com'));
  } finally {
    await db().query('DELETE FROM submission_blocks WHERE value LIKE $1', [`%${key}%`]);
    await db().query('DELETE FROM notification_emails WHERE payload::text LIKE $1', [`%${key}%`]);
    for (const table of ['job_submissions', 'audit_log', 'job_rejections', 'source_items'])
      await db().query(`DELETE FROM ${table} WHERE job_id=ANY($1::uuid[])`, [ids]);
    await db().query('DELETE FROM jobs WHERE id=ANY($1::uuid[])', [ids]);
    await db().end();
  }
});
