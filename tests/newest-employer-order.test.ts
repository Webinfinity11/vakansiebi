import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { Client } from 'pg';
import { db } from '../lib/server/db';
import { clearPublicJobsCache, publicJobs } from '../lib/server/jobs';
import { searchPlan } from '../lib/server/search-plan';
import { listPageSize } from '../lib/search-state';

test('employer mixing is opt-in and leaves explicit sorts, preview and id lookups unchanged', () => {
  const mixed = { grouped: true, interleaveEmployers: true };
  for (const sort of ['salary', 'deadline', 'relevance']) {
    const params = new URLSearchParams({ sort, q: 'მენეჯერი' });
    const before = searchPlan(params, false, { grouped: true });
    const after = searchPlan(params, false, mixed);
    assert.equal(after.ordering, before.ordering);
    assert.equal(after.cte, before.cte);
    assert.equal(after.listingRows, before.listingRows);
  }
  for (const [params, preview] of [
    [new URLSearchParams(), true],
    [new URLSearchParams({ ids: randomUUID() }), false],
  ] as const) {
    assert.equal(searchPlan(params, preview, mixed).ordering,
      searchPlan(params, preview).ordering);
    assert.doesNotMatch(searchPlan(params, preview, mixed).listingRows, /employer_rank/);
  }
  assert.doesNotMatch(searchPlan(new URLSearchParams()).ordering, /employer_rank/);
  const typed = searchPlan(new URLSearchParams({ q: 'მენეჯერი', deep: 'true' }), false, mixed);
  assert.match(typed.ordering, /^j\.q_title DESC,j\.posted_on DESC,j\.employer_rank ASC,/);
});

test('public newest list mixes employers per day, keeps promotions first and paginates stably',
  { skip: process.env.RUN_COMPANY_DB_TESTS !== '1' }, async () => {
    const original = process.env.DATABASE_URL!;
    const url = new URL(original);
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
    assert.equal(url.pathname, '/jobx_company_local');
    const schema = 'newest_employers_' + randomUUID().replaceAll('-', '');
    const client = new Client({ connectionString: original });
    await client.connect();
    try {
      await client.query(`CREATE SCHEMA ${schema}`);
      await client.query(`SET search_path TO ${schema}`);
      for (const file of readdirSync('db/migrations').filter(f => f.endsWith('.sql')).sort())
        await client.query(readFileSync('db/migrations/' + file, 'utf8'));
      await client.query("INSERT INTO sources(id,name) VALUES('interleave','Interleave fixtures')");
      url.searchParams.set('options', '-c search_path=' + schema);
      process.env.DATABASE_URL = url.href;
      const add = async (company: string, minute: number, day = '2026-11-30', city = 'თბილისი') => {
        const id = randomUUID();
        const snapshot = {
          title: `Ordering fixture ${id}`, company, city, category: 'სხვა',
          description: 'Vacancy ordering regression fixture.',
          datePosted: day, deadline: '2099-01-01',
          url: `https://example.com/${id}`, source: 'Interleave fixtures',
        };
        const published = `${day}T12:${String(minute).padStart(2, '0')}:00Z`;
        await db().query("INSERT INTO jobs(id,draft,published,status,fingerprint,published_at) VALUES($1::uuid,$2,$2,'published',$1::text,$3)", [id, snapshot, published]);
        await db().query("INSERT INTO source_items(id,source_id,external_id,url,job_id,raw,last_checked_at) VALUES($1::uuid,'interleave',$1::text,$2,$1::uuid,$3,now())", [id, snapshot.url, snapshot]);
        return id;
      };
      const read = async (params: Record<string, string> = {}, jobIds?: string[]) => {
        clearPublicJobsCache();
        return publicJobs(new URLSearchParams({ summary: '1', ...params }), false, { jobIds });
      };
      const ids = (result: Awaited<ReturnType<typeof publicJobs>>) => result.jobs.map(job => job.id);
      const a: string[] = [];
      const b: string[] = [];
      for (let index = 0; index < 5; index++)
        a.push(await add(index % 2 ? 'შპს Alpha' : 'Alpha', 50 - index, '2026-11-30', index === 0 ? 'ბათუმი' : 'თბილისი'));
      for (let index = 0; index < 2; index++) b.push(await add('Beta', 40 - index));
      const expected = [a[0], b[0], a[1], b[1], a[2], a[3], a[4]];
      assert.deepEqual(ids(await read()), expected);
      assert.deepEqual(ids(await read({ sort: 'new' })), expected);
      assert.deepEqual(ids(await read({ city: 'თბილისი' })), [a[1], b[0], a[2], b[1], a[3], a[4]]);
      assert.deepEqual(ids(await read({ category: 'სხვა' })), expected);
      const older = await add('Beta', 59, '2026-11-29');
      assert.deepEqual(ids(await read()), [...expected, older]);
      const promoted = await add('Alpha', 59, '2026-11-28');
      await db().query("UPDATE jobs SET placement_tier='vip',placement_expires_at='2099-01-01' WHERE id=$1", [promoted]);
      assert.deepEqual(ids(await read()), [promoted, ...expected, older]);

      // SUPER VIP, then VIP, then the paid standard package, then the free ones. The
      // standard package is a place in the list only: the card carries no placement mark.
      const paid = await add('Alpha', 58, '2026-11-28');
      const top = await add('Alpha', 57, '2026-11-28');
      await db().query("UPDATE jobs SET placement_tier='basic',placement_expires_at='2099-01-01' WHERE id=$1", [paid]);
      await db().query("UPDATE jobs SET placement_tier='premium',placement_expires_at='2099-01-01' WHERE id=$1", [top]);
      const ranked = await read();
      assert.deepEqual(ids(ranked), [top, promoted, paid, ...expected, older]);
      assert.deepEqual(ranked.jobs.slice(0, 4).map(job => job.placement?.tier), ['premium', 'vip', undefined, undefined]);
      await db().query('DELETE FROM source_items WHERE job_id=ANY($1::uuid[])', [[paid, top]]);
      await db().query('DELETE FROM jobs WHERE id=ANY($1::uuid[])', [[paid, top]]);

      // Generic and blank names each take their own first turn, even when repeated.
      const unknown: string[] = [];
      for (const [index, company] of ['', '', 'კომპანია', 'კომპანია'].entries())
        unknown.push(await add(company, 59 - index));
      assert.deepEqual(ids(await read({}, unknown)), unknown);

      // Equal timestamps exercise the id tie-breaker, including across pages.
      for (let index = 0; index < listPageSize * 2; index++)
        await add(index % 2 ? 'Alpha' : 'Beta', 30, '2026-11-27');
      const first = await read();
      const second = await read({ page: '2' });
      const third = await read({ page: '3' });
      assert.equal(first.jobs.length, listPageSize);
      assert.equal(second.jobs.length, listPageSize);
      assert.deepEqual(ids(await read()), ids(first));
      assert.deepEqual(ids(await read({ page: '2' })), ids(second));
      const all = [...ids(first), ...ids(second), ...ids(third)];
      assert.equal(all.length, first.total);
      assert.equal(new Set(all).size, first.total);
      assert.deepEqual(ids(first).filter(id => expected.includes(id)), expected);
      assert.equal(first.jobs[0].id, promoted);
    } finally {
      clearPublicJobsCache();
      await db().end();
      delete (globalThis as unknown as { ertadPool?: unknown }).ertadPool;
      process.env.DATABASE_URL = original;
      await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await client.end();
    }
  });
