import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { Client } from 'pg';
import { db } from '../lib/server/db';
import { checkRemovals, markRemovalCandidates } from '../worker/removal-check';
import { runSource } from '../worker/run';
import { getSourceConfig } from '../worker/adapters';

void test('snapshot candidates need two explicit answers, preserves alternatives/submissions, and never removes on transient responses',
  { skip: process.env.RUN_DB_TESTS !== '1' }, async () => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
    assert.ok(['/ertad_test', '/jobx_calls_local'].includes(url.pathname));
    const schema = 'removal_check_' + randomUUID().replaceAll('-', '');
    const c = new Client({ connectionString: url.href });
    const originalUrl = process.env.DATABASE_URL;
    const originalFetch = globalThis.fetch;
    await c.connect();
    try {
      await c.query(`CREATE SCHEMA ${schema}`);
      await c.query(`SET search_path TO ${schema}`);
      for (const file of readdirSync('db/migrations').filter(f => f.endsWith('.sql')).sort()) {
        await c.query(readFileSync('db/migrations/' + file, 'utf8'));
      }
      url.searchParams.set('options', '-c search_path=' + schema);
      process.env.DATABASE_URL = url.href;
      await db().query("INSERT INTO sources(id,name) VALUES ('hr','hr.ge') ON CONFLICT(id) DO NOTHING");
      await db().query("UPDATE sources SET enabled=true,retired=false,auto_publish=true WHERE id IN ('infobatumi','hr')");
      const jobs: string[] = [];
      for (let n = 0; n < 5; n++) {
        const id = randomUUID();
        jobs.push(id);
        const v = { title: 'მოლარე', company: '', city: 'თბილისი', description: 'ვეძებთ თანამშრომელს. '.repeat(5),
          source: 'infobatumi.ge', url: `https://www.infobatumi.ge/?p=${90000 + n}`, datePosted: '2026-12-01', deadline: '' };
        await db().query(`INSERT INTO jobs(id,draft,published,status,fingerprint,automation_managed,automation_paused)
          VALUES($1::uuid,$2,$2,'published',$1::text,true,$3)`, [id, v, [1, 3, 4].includes(n)]);
        await db().query(`INSERT INTO source_items(id,source_id,external_id,url,job_id,raw,last_checked_at,last_verified_at,next_check_at)
          VALUES($1,'infobatumi',$2,$3,$4,$5,now()-interval '3 days',now()-interval '3 days','infinity')`,
          [randomUUID(), String(90000 + n), v.url, id, v]);
      }
      await db().query("UPDATE jobs SET placement_tier='vip',placement_expires_at=now()+interval '30 days' WHERE id=$1", [jobs[1]]);
      // One active alternative and one uncertain alternative both protect manual jobs.
      for (const n of [2, 3]) {
        await db().query(`INSERT INTO source_items(id,source_id,external_id,url,job_id,error)
          VALUES($1,'hr',$2,$3,$4,$5)`, [randomUUID(), 'alt' + n,
          `https://www.hr.ge/announcement/${90000 + n}/x`, jobs[n], n === 3 ? 'Source returned HTTP 503' : null]);
      }
      await db().query(`INSERT INTO job_submissions(request_id,job_id,client_hash,payload_hash)
        VALUES($1,$2,'test','test')`, [randomUUID(), jobs[4]]);
      let status = 404;
      let detailCalls = 0;
      globalThis.fetch = (async (input: string | URL) => {
        if (new URL(String(input)).pathname === '/robots.txt') return new Response('User-agent: *\nAllow: /');
        // The board itself answers: a 404/410 is about the vacancy, not a block of the crawler.
        if (String(input) === getSourceConfig('infobatumi').list) return new Response('<main></main>');
        detailCalls++;
        return new Response('temporary or missing', { status });
      }) as typeof fetch;
      const run = () => checkRemovals('infobatumi', 10, Date.now() + 120000);
      const listed = ['1'];
      const mark = () => markRemovalCandidates('infobatumi', listed);
      // Ages every stored time, keeping their order.
      const age = () => db().query(`UPDATE source_items SET last_checked_at=last_checked_at-interval '21 hours',
        missing_since=missing_since-interval '21 hours',
        listing_hints=CASE WHEN listing_hints ? 'removalMissingAt'
          THEN listing_hints||jsonb_build_object('removalMissingAt',(listing_hints->>'removalMissingAt')::timestamptz-interval '21 hours')
          ELSE listing_hints END WHERE source_id='infobatumi'`);
      const states = async () => (await db().query('SELECT id,status FROM jobs WHERE id=ANY($1)', [jobs])).rows;
      const item = async () => (await db().query('SELECT missing_since,listing_hints,error FROM source_items WHERE job_id=$1', [jobs[0]])).rows[0];
      assert.equal((await run()).attempted, 0, 'no candidate, no request: there is no rotation');
      assert.equal(await mark(), 4, 'native submissions are never nominated');
      // An old nomination alone must not let the first explicit answer remove anything.
      await age();
      const first = await run();
      assert.equal(first.attempted, 4);
      assert.equal(first.removed, 0);
      assert.equal(await mark(), 0, 'rediscovery does not restart or advance evidence');
      assert.equal((await run()).attempted, 0, 'same-day retry sends no requests');
      assert.ok((await states()).every(j => j.status === 'published'));
      await age();
      status = 410;
      assert.equal((await run()).removed, 4);
      const rows = await states();
      for (const n of [0, 1]) assert.equal(rows.find(j => j.id === jobs[n]).status, 'archived');
      for (const n of [2, 3, 4]) assert.equal(rows.find(j => j.id === jobs[n]).status, 'published');
      assert.equal(detailCalls, 8, 'submissions are never requested');

      // Only job 0 from here on: an inconclusive answer voids the first confirmation.
      const reset = async () => {
        await db().query("UPDATE jobs SET status='published',automation_paused=true WHERE id=$1", [jobs[0]]);
        await db().query("UPDATE source_items SET error=NULL,missing_since=NULL,listing_hints=NULL,last_checked_at=now()-interval '3 days' WHERE job_id=$1", [jobs[0]]);
        listed.splice(0, listed.length, '90001', '90002', '90003', '90004');
        await mark();
      };
      for (const uncertain of [429, 503]) {
        await reset();
        status = 404;
        assert.equal((await run()).missing, 1);
        await age();
        status = uncertain;
        assert.equal((await run()).unknown, 1);
        assert.equal((await item()).listing_hints.removalMissingAt, undefined);
        await mark();
        assert.equal((await run()).attempted, 0, 'inconclusive answers back off');
        await age();
        status = 404;
        assert.equal((await run()).removed, 0, 'unknown followed by 404 is only a first answer');
        assert.equal((await states()).find(j => j.id === jobs[0]).status, 'published');
      }
      // Alive although unlisted: evidence cleared and not nominated again for a week.
      await reset();
      status = 404;
      await run();
      listed.push('90000');
      await mark();
      assert.equal((await item()).missing_since, null);
      assert.equal((await item()).listing_hints.removalMissingAt, undefined, 'reappearing voids evidence');
      await db().query(`UPDATE source_items SET listing_hints=jsonb_build_object('removalPresentAt',now()) WHERE job_id=$1`, [jobs[0]]);
      listed.pop();
      assert.equal(await mark(), 0);
      await reset();
      assert.equal((await checkRemovals('infobatumi', 1, Date.now() + 1000)).attempted, 0, 'no request near the time ceiling');
      await db().query("UPDATE sources SET enabled=false WHERE id='infobatumi'");
      assert.equal((await run()).attempted, 0, 'disabled source is never checked');
    } finally {
      globalThis.fetch = originalFetch;
      await db().end();
      delete (globalThis as { ertadPool?: unknown }).ertadPool;
      process.env.DATABASE_URL = originalUrl;
      await c.query('SET search_path TO public');
      await c.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await c.end();
    }
  });

void test('a run nominates from its own listing, and an inconclusive check does not stop new imports',
  { skip: process.env.RUN_DB_TESTS !== '1' }, async () => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
    assert.ok(['/ertad_test', '/jobx_calls_local'].includes(url.pathname));
    const schema = 'removal_run_' + randomUUID().replaceAll('-', '');
    const c = new Client({ connectionString: url.href });
    const originalUrl = process.env.DATABASE_URL;
    const originalFetch = globalThis.fetch;
    await c.connect();
    try {
      await c.query(`CREATE SCHEMA ${schema}`);
      await c.query(`SET search_path TO ${schema}`);
      for (const file of readdirSync('db/migrations').filter(f => f.endsWith('.sql')).sort()) {
        await c.query(readFileSync('db/migrations/' + file, 'utf8'));
      }
      url.searchParams.set('options', '-c search_path=' + schema);
      process.env.DATABASE_URL = url.href;
      await db().query("UPDATE sources SET enabled=true,retired=false WHERE id='liberty'");
      const base = 'https://www.libertybank.ge/ka/kariera/mimdinare-vakansiebi';
      const id = randomUUID();
      const v = { title: 'მოლარე', source: 'libertybank.ge', url: `${base}/100` };
      await db().query(`INSERT INTO jobs(id,draft,published,status,fingerprint) VALUES($1::uuid,$2,$2,'published',$1::text)`, [id, v]);
      await db().query(`INSERT INTO source_items(id,source_id,external_id,url,job_id,raw,next_check_at)
        VALUES($1,'liberty','100',$2,$3,$4,'infinity')`, [randomUUID(), v.url, id, v]);
      const items = [{ id: 200, url: `${base}/200`, title: 'ოპერატორი', endDate: '01 იანვარი 2099' }];
      const requested: string[] = [];
      globalThis.fetch = (async (input: string | URL) => {
        const u = new URL(String(input));
        if (u.pathname === '/robots.txt') return new Response('User-agent: *\nAllow: /');
        requested.push(u.pathname.split('/').at(-1)!);
        if (u.pathname.endsWith('/mimdinare-vakansiebi'))
          return new Response(`<script>window.vacancies = ${JSON.stringify(items)};</script>`);
        return new Response('unavailable', { status: 503 });
      }) as typeof fetch;
      await runSource('liberty', 10);
      assert.deepEqual(requested, ['mimdinare-vakansiebi', '100', '200'],
        'one listing, one candidate, and the new vacancy despite the 503');
      assert.equal((await db().query('SELECT status FROM jobs WHERE id=$1', [id])).rows[0].status, 'published');
    } finally {
      globalThis.fetch = originalFetch;
      await db().end();
      // db() is a process-wide pool: nothing may use it after this test.
      process.env.DATABASE_URL = originalUrl;
      await c.query('SET search_path TO public');
      await c.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await c.end();
    }
  });
