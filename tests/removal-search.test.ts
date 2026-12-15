import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { Client } from 'pg';
import {
  removalCriteria,
  removalTerms,
  type RemovalMatch,
} from '../lib/employer-removal-input';

const row = (match: RemovalMatch['match'], company: string, url: string) =>
  ({ id: randomUUID(), title: 'x', company, source: 'hr.ge', url, published: true, match }) as RemovalMatch;

void test('one box recognises names, addresses, phones and links', () => {
  assert.deepEqual(
    removalTerms('Evolution, ევოლუშენი\nHR@Evolution.com; 597 02 44 55, https://hr.ge/a/1, x'),
    {
      names: ['Evolution', 'ევოლუშენი'],
      emails: ['hr@evolution.com'],
      phones: ['+995597024455'],
      urls: ['https://hr.ge/a/1'],
    },
  );
});

void test('an agency that only mentions the employer is blocked by link, never by its name', () => {
  const picked = [row('company', 'Evolution', 'https://a/1'), row('mention', 'HR Agency', 'https://a/2')];
  const terms = removalTerms('Evolution');
  assert.deepEqual(removalCriteria(picked, terms, 'company'), {
    companyNames: ['Evolution'], phones: [], sourceUrls: ['https://a/2'],
  });
  assert.deepEqual(removalCriteria(picked, terms, 'selected'), {
    companyNames: [], phones: [], sourceUrls: ['https://a/1', 'https://a/2'],
  });
  const contact = removalTerms('hr@evolution.com, 597024455');
  assert.deepEqual(removalCriteria([row('contact', 'Any', 'https://a/3')], contact, 'company'), {
    companyNames: [], email: 'hr@evolution.com', phones: ['+995597024455'], sourceUrls: [],
  });
});

void test('search finds nameless mentions, the block holds and mail is queued only on request',
  { skip: process.env.RUN_DB_TESTS !== '1' }, async () => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
    assert.equal(url.pathname, '/ertad_test');
    const schema = 'removal_search_' + randomUUID().replaceAll('-', '');
    const c = new Client({ connectionString: url.href });
    const originalUrl = process.env.DATABASE_URL;
    await c.connect();
    const { db } = await import('../lib/server/db');
    try {
      await c.query(`CREATE SCHEMA ${schema}`);
      await c.query(`SET search_path TO ${schema}`);
      for (const file of readdirSync('db/migrations').filter((f) => f.endsWith('.sql')).sort())
        await c.query(readFileSync('db/migrations/' + file, 'utf8'));
      url.searchParams.set('options', '-c search_path=' + schema);
      process.env.DATABASE_URL = url.href;
      const { searchRemovalVacancies, suppressEmployer, removalOverview, removedVacancies } =
        await import('../lib/server/employer-removals');
      const { queueRemovalNotice } = await import('../lib/server/removal-requests');
      const add = async (title: string, company: string, description = 'text') => {
        const id = randomUUID();
        await db().query(
          "INSERT INTO jobs(id,draft,published,status,fingerprint) VALUES($1::uuid,$2,$2,'published',$1::text)",
          [id, { title, company, description, url: `https://hr.ge/a/${id}`, source: 'hr.ge', facts: [], applicationLinks: [] }],
        );
        return id;
      };
      const own = await add('Game presenter', 'Evolution Georgia');
      const nameless = await add('Presenter', '', 'კომპანია ევოლუშენი ეძებს კადრს. cv@agent.ge');
      const agency = await add('Dealer', 'HR Agency', 'For Evolution, call 597 02 44 55');
      const agencyOther = await add('Driver', 'HR Agency');
      await add('Barman', 'Revolution Bar', 'x-cv@agent.ge');
      const found = await searchRemovalVacancies('Evolution, ევოლუშენი');
      assert.deepEqual(found.vacancies.map((v) => [v.id, v.match]), [
        [own, 'company'], ...[nameless, agency].map((id) => [id, 'mention']),
      ]);
      assert.deepEqual((await searchRemovalVacancies('597024455')).vacancies.map((v) => [v.id, v.match]), [[agency, 'contact']]);
      assert.deepEqual((await searchRemovalVacancies('cv@agent.ge')).vacancies.map((v) => v.id), [nameless]);
      assert.deepEqual((await searchRemovalVacancies(`https://hr.ge/a/${own}`)).vacancies.map((v) => v.match), ['link']);
      assert.deepEqual((await searchRemovalVacancies(`https://jobx.ge/vacancies/presenter-${own}`)).vacancies.map((v) => v.id), [own]);
      assert.equal((await searchRemovalVacancies('a+(b')).vacancies.length, 0, 'pattern characters are literal');

      const criteria = removalCriteria(found.vacancies, removalTerms('Evolution, ევოლუშენი'), 'company');
      const rule = await suppressEmployer({ ...criteria, reason: 'Owner request' });
      assert.equal(rule.removed, 3);
      assert.equal((await db().query('SELECT status FROM jobs WHERE id=$1', [agencyOther])).rows[0].status, 'published');
      assert.deepEqual(await searchRemovalVacancies('Evolution, ევოლუშენი'), { vacancies: [], blocked: 3, more: false });
      assert.equal((await db().query('SELECT count(*)::int n FROM employer_removal_requests')).rows[0].n, 0, 'a block alone writes to nobody');
      const notice = await queueRemovalNotice(rule.id, 'hr@evolution.example', criteria.companyNames);
      assert.ok(notice);
      assert.equal(await queueRemovalNotice(rule.id, 'hr@evolution.example', []), null, 'never twice');
      const overview = await removalOverview();
      assert.equal(overview.requests.length, 0);
      assert.equal(overview.rules.length, 1);
      assert.equal(overview.rules[0].removed, 3);
      assert.equal(overview.rules[0].request.confirmationStatus, 'pending');
      assert.equal((await removedVacancies(rule.id)).length, 3);

      const { updateEmployerRule, reactivateEmployerRule, releaseEmployer } =
        await import('../lib/server/employer-removals');
      const status = async (id: string) =>
        (await db().query('SELECT status,published IS NOT NULL live,automation_paused paused FROM jobs WHERE id=$1', [id])).rows[0];
      const live = { status: 'published', live: true, paused: false };

      // Editing: a condition can be added or taken off, never the last one.
      const agencyUrl = `https://hr.ge/a/${agencyOther}`;
      const kept = { id: rule.id, companyNames: criteria.companyNames };
      assert.equal((await updateEmployerRule({ ...kept, sourceUrls: [...criteria.sourceUrls, agencyUrl] })).removed, 1);
      assert.equal((await status(agencyOther)).status, 'rejected');
      await assert.rejects(updateEmployerRule({ id: rule.id, companyNames: [] }), /ერთი პირობა/);

      // Restoring: only what was live and is still open, and never past another block.
      const pending = await add('Never published', 'Evolution Georgia');
      const expired = await add('Expired', 'Expired LLC');
      const shared = await add('Shared', 'Shared LLC');
      await updateEmployerRule({ ...kept, companyNames: [...criteria.companyNames, 'Expired LLC', 'Shared LLC'], sourceUrls: [...criteria.sourceUrls, agencyUrl] });
      await db().query("UPDATE jobs SET draft=jsonb_set(draft,'{deadline}','\"2020-01-01\"') WHERE id=$1", [expired]);
      const other = await suppressEmployer({ companyNames: ['Shared LLC'], reason: 'Other' });
      assert.deepEqual(await releaseEmployer(rule.id, true), { ok: true, restored: 4 });
      for (const id of [own, nameless, agency, agencyOther]) assert.deepEqual(await status(id), live);
      for (const id of [pending, expired, shared]) assert.equal((await status(id)).status, 'rejected');

      // Blocking again takes the same vacancies down; a plain unblock leaves them down.
      assert.ok((await reactivateEmployerRule(rule.id)).removed >= 4);
      assert.equal((await status(own)).status, 'rejected');
      assert.deepEqual(await releaseEmployer(rule.id), { ok: true, restored: 0 });
      assert.equal((await status(own)).status, 'rejected');
      assert.equal((await status(await add('New', 'Evolution Georgia'))).status, 'published');
      await releaseEmployer(other.id);

      // A mailed request: a colleague's unlisted address at the company's own domain is enough.
      const { recordRemovalRequest } = await import('../lib/server/removal-requests');
      const mail = async (sender: string, authenticated = true) => {
        const { id } = await recordRemovalRequest({
          sourceId: randomUUID(), sender, source: 'email', authenticated,
          text: 'გთხოვთ, უზრუნველყოთ ყველა აქტიური ვაკანსიის თქვენი პლატფორმიდან სრულად წაშლა.',
        });
        return (await db().query('SELECT status,company_names names FROM employer_removal_requests WHERE id=$1', [id])).rows[0];
      };
      await add('A', 'Client One', 'cv@staffing.ge');
      await add('B', 'Client Two', 'jobs@staffing.ge');
      await add('C', 'Solo Shop', 'cv@sololtd.ge');
      assert.equal((await mail('legal@evolution.com', false)).status, 'review', 'a forged sender decides nothing');
      assert.equal((await mail('boss@staffing.ge')).status, 'review', 'an agency domain is not one employer');
      assert.equal((await mail('someone@gmail.com')).status, 'review');
      assert.deepEqual(await mail('boss@sololtd.ge'), { status: 'removed', names: ['Solo Shop'] });
      assert.deepEqual(await mail('legal@evolution.com'), { status: 'removed', names: ['Evolution Georgia'] });
      assert.equal((await status(await add('Later', 'Evolution Georgia'))).status, 'rejected');
    } finally {
      await db().end();
      process.env.DATABASE_URL = originalUrl;
      await c.query('SET search_path TO public');
      await c.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await c.end();
    }
  });
