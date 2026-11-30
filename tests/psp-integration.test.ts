import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { load } from 'cheerio';
import { Client } from 'pg';
import { db } from '../lib/server/db';
import { runSource } from '../worker/run';
import { tbilisiDate } from '../worker/adapters';

void test(
  'PSP pipeline stays disabled by default, imports fresh jobs once and skips old jobs',
  { skip: process.env.RUN_DB_TESTS !== '1' },
  async () => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
    assert.equal(url.pathname, '/ertad_test');
    const schema = 'psp_' + randomUUID().replaceAll('-', '');
    const c = new Client({ connectionString: url.href });
    const originalUrl = process.env.DATABASE_URL,
      originalFetch = globalThis.fetch;
    const origin = 'https://vacancy.psp.ge';
    const ids = ['f1c3e32ad842ddf7', 'df7a8ac6fc13cafe'];
    const requests: string[] = [];
    const listing = '<table class="table_custom"><tbody>' + ids.map((id) =>
      `<tr class="vacancy-row" data-city="გუდაური"><td><div class="font-15">PSP - გუდაური</div><a href="${origin}/clientside/application/${id}">View</a></td></tr>`,
    ).join('') + '</tbody></table>';
    await c.connect();
    try {
      await c.query(`CREATE SCHEMA ${schema}`);
      await c.query(`SET search_path TO ${schema}`);
      for (const name of readdirSync('db/migrations')
        .filter((f) => f.endsWith('.sql'))
        .sort())
        await c.query(readFileSync('db/migrations/' + name, 'utf8'));
      assert.deepEqual(
        (await c.query("SELECT enabled,auto_enabled,auto_publish FROM sources WHERE id='psp'")).rows[0],
        { enabled: false, auto_enabled: false, auto_publish: false },
      );
      await c.query(
        "UPDATE sources SET enabled=true,auto_enabled=true,auto_publish=true WHERE id='psp'",
      );
      url.searchParams.set('options', '-c search_path=' + schema);
      process.env.DATABASE_URL = url.href;
      globalThis.fetch = async (input) => {
        const u = new URL(input instanceof Request ? input.url : String(input));
        assert.equal(u.origin, origin);
        requests.push(u.href);
        if (u.pathname === '/robots.txt')
          return new Response('User-agent: *\nAllow: /');
        if (u.pathname === '/') return new Response(listing);
        const id = u.pathname.split('/').at(-1);
        assert.ok(id && ids.includes(id));
        const $ = load(readFileSync('tests/fixtures/psp-gudauri.html', 'utf8'));
        $('link[rel="canonical"]').attr('href', `${origin}/clientside/application/${id}`);
        const field = (label: string) => $('li').filter((_, el) =>
          $(el).children('small').text().trim() === label,
        ).children('p');
        const today = tbilisiDate();
        const months = ['იანვარი', 'თებერვალი', 'მარტი', 'აპრილი', 'მაისი', 'ივნისი', 'ივლისი', 'აგვისტო', 'სექტემბერი', 'ოქტომბერი', 'ნოემბერი', 'დეკემბერი'];
        const sourceDate = (iso: string) => `${Number(iso.slice(8))} ${months[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
        field('გამოქვეყნდა:').text(sourceDate(id === ids[0] ? today : '2020-01-01'));
        field('ბოლო ვადა:').text('31 დეკემბერი 2099');
        return new Response($.html());
      };
      const first = await runSource('psp', 10);
      assert.ok(!('error' in first), JSON.stringify(first));
      const jobs = (await db().query('SELECT status,published FROM jobs')).rows;
      assert.equal(jobs.length, 1);
      assert.equal(jobs[0].status, 'published');
      assert.equal(jobs[0].published.salaryMin, null);
      assert.equal(jobs[0].published.city, 'გუდაური');
      assert.equal(jobs[0].published.source, 'vacancy.psp.ge');
      const skipped = (
        await db().query(
          "SELECT external_id,job_id FROM source_items WHERE source_id='psp' AND external_id<> 'f1c3e32ad842ddf7'",
        )
      ).rows;
      assert.equal(skipped.length, 1);
      assert.ok(skipped.every((row) => row.job_id === null));
      const details = requests.filter((u) => u.includes('/clientside/application/')).length;
      assert.equal(details, 2);
      const second = await runSource('psp', 10);
      assert.ok(!('error' in second), JSON.stringify(second));
      assert.equal(requests.filter((u) => u.includes('/clientside/application/')).length, details);
      assert.equal(
        (await db().query('SELECT count(*)::int AS n FROM jobs')).rows[0].n,
        1,
      );
    } finally {
      globalThis.fetch = originalFetch;
      await db().end();
      delete (globalThis as { ertadPool?: unknown }).ertadPool;
      process.env.DATABASE_URL = originalUrl;
      await c.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await c.end();
    }
  },
);
