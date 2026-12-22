import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { load } from 'cheerio';
import { Client } from 'pg';
import { db } from '../lib/server/db';
import { getSourceConfig } from '../worker/adapters';
import {
  checkRemovals,
  rotateRemovalChecks,
  rotationAllowance,
  ROTATION_CONFIRMATIONS,
} from '../worker/removal-check';

void test('the weekly pass covers a seventh of the live records a day, capped', () => {
  assert.equal(rotationAllowance(0), 0);
  assert.equal(rotationAllowance(51), 10);
  assert.equal(rotationAllowance(516), 76);
  assert.equal(rotationAllowance(5000), 120);
});

void test('weekly pass: an explicit gone answer twice a day apart removes; alive and inconclusive change nothing',
  { skip: process.env.RUN_DB_TESTS !== '1' }, async () => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
    assert.ok(['/ertad_test', '/jobx_calls_local'].includes(url.pathname));
    const schema = 'removal_rotation_' + randomUUID().replaceAll('-', '');
    const c = new Client({ connectionString: url.href });
    const originalUrl = process.env.DATABASE_URL;
    const originalFetch = globalThis.fetch;
    await c.connect();
    try {
      await c.query(`CREATE SCHEMA ${schema}`);
      await c.query(`SET search_path TO ${schema}`);
      for (const file of readdirSync('db/migrations').filter(f => f.endsWith('.sql')).sort())
        await c.query(readFileSync('db/migrations/' + file, 'utf8'));
      url.searchParams.set('options', '-c search_path=' + schema);
      process.env.DATABASE_URL = url.href;
      await db().query("UPDATE sources SET enabled=true,retired=false,auto_publish=true WHERE id='awork'");
      const pages = [1, 2, 3].map(n => readFileSync(`tests/fixtures/awork-detail-${n}.html`, 'utf8'));
      const urls = pages.map(html => load(html)('link[rel="canonical"]').attr('href')!);
      // 0 alive, 1 gone, 2 answers 503, 3 imported two days ago (not due yet).
      const jobs: string[] = [];
      for (let n = 0; n < 4; n++) {
        const id = randomUUID();
        jobs.push(id);
        const page = n < 3 ? urls[n] : urls[0].replace(/[a-f0-9]{24}/, 'a'.repeat(24));
        const v = { title: 'ოპერატორი', company: '', city: 'თბილისი', description: 'ვეძებთ თანამშრომელს. '.repeat(5),
          source: 'awork.ge', url: page, datePosted: '2026-12-01', deadline: '' };
        await db().query(`INSERT INTO jobs(id,draft,published,status,fingerprint,automation_managed)
          VALUES($1::uuid,$2,$2,'published',$1::text,true)`, [id, v]);
        await db().query(`INSERT INTO source_items(id,source_id,external_id,url,job_id,raw,discovered_at,last_checked_at,next_check_at)
          VALUES($1,'awork',$2,$3,$4,$5,$6,$6,'infinity')`,
          [randomUUID(), page.match(/[a-f0-9]{24}/)![0], page, id, v,
           n === 3 ? new Date(Date.now() - 2 * 86400000) : new Date(Date.now() - (10 - n) * 86400000)]);
      }
      const answers = new Map<string, () => Response>([
        [urls[0], () => new Response(pages[0])],
        [urls[1], () => new Response('gone', { status: 404 })],
        [urls[2], () => new Response('busy', { status: 503 })],
      ]);
      let requests = 0;
      globalThis.fetch = (async (input: string | URL) => {
        const href = String(input);
        if (new URL(href).pathname === '/robots.txt') return new Response('User-agent: *\nAllow: /');
        // The board's own listing answers, so a 404 is about the vacancy, not a block.
        if (href === getSourceConfig('awork').list) return new Response('<urlset></urlset>');
        requests++;
        return (answers.get(href) ?? (() => new Response(pages[0])))();
      }) as typeof fetch;
      const deadline = () => Date.now() + 120000;
      const state = async () => (await db().query(
        'SELECT j.id,j.status,i.missing_since,i.listing_hints FROM jobs j JOIN source_items i ON i.job_id=j.id ORDER BY i.discovered_at')).rows;

      const first = await rotateRemovalChecks('awork', deadline());
      assert.deepEqual(first, { attempted: 3, present: 1, missing: 1, unknown: 1 });
      const rows = Object.fromEntries((await state()).map(r => [r.id, r]));
      assert.ok(rows[jobs[0]].listing_hints.removalPresentAt);
      assert.ok(rows[jobs[1]].missing_since && rows[jobs[1]].listing_hints.removalMissingAt);
      assert.equal(rows[jobs[2]].missing_since, null, 'an inconclusive answer records nothing');
      assert.ok(Object.values(rows).every(r => r.status === 'published'));

      // The same day: nothing to confirm yet, the alive record is not asked again.
      assert.equal((await checkRemovals('awork', ROTATION_CONFIRMATIONS, deadline())).attempted, 0);
      answers.set(urls[2], () => new Response(pages[2]));
      assert.deepEqual(await rotateRemovalChecks('awork', deadline()), { attempted: 1, present: 1, missing: 0, unknown: 0 });

      // A day later the second explicit answer removes it.
      await db().query(`UPDATE source_items SET missing_since=missing_since-interval '21 hours',
        listing_hints=listing_hints||jsonb_build_object('removalMissingAt',(listing_hints->>'removalMissingAt')::timestamptz-interval '21 hours')
        WHERE job_id=$1`, [jobs[1]]);
      const confirm = await checkRemovals('awork', ROTATION_CONFIRMATIONS, deadline());
      assert.equal(confirm.removed, 1);
      const after = Object.fromEntries((await state()).map(r => [r.id, r.status]));
      assert.equal(after[jobs[1]], 'archived');
      assert.equal(after[jobs[0]], 'published');
      assert.equal(after[jobs[3]], 'published');
      assert.equal(requests, 5, 'the record imported two days ago is not requested');
    } finally {
      globalThis.fetch = originalFetch;
      await db().end();
      delete (globalThis as { ertadPool?: unknown }).ertadPool;
      process.env.DATABASE_URL = originalUrl;
      await c.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await c.end();
    }
  });
