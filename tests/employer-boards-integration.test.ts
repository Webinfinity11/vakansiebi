import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { Client } from 'pg';
import { db } from '../lib/server/db';
import { tbilisiDate } from '../worker/adapters';
import { selfrecruitEmployers } from '../worker/adapters/selfrecruit';
import { runSource } from '../worker/run';

const day = (ahead: number) =>
  tbilisiDate(new Date(Date.now() + ahead * 86400000));
const board = (sub: string, uuid?: string) =>
  `<div class="pub-grid">${
    uuid
      ? `<div class="pub-grid-element"><a href="https://${sub}.selfrecruit.ge/${uuid}">
         <span class="job-vac-title">გაყიდვების კონსულტანტი</span>
         <span class="jobs_vacancy_badge">ვადა: ${day(-1)} - ${day(20)}</span></a></div>`
      : ''
  }</div>`;

void test(
  'employer boards are read in rotation: an empty board and a failing one do not stop the rest',
  { skip: process.env.RUN_DB_TESTS !== '1' },
  async () => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
    assert.equal(url.pathname, '/ertad_test');
    const schema = 'boards_' + randomUUID().replaceAll('-', '');
    const c = new Client({ connectionString: url.href });
    const originalUrl = process.env.DATABASE_URL,
      originalFetch = globalThis.fetch;
    const subs = selfrecruitEmployers.slice(0, 5).map((e) => e.sub);
    const uuids = [
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
    ];
    const boards: string[] = [];
    await c.connect();
    try {
      await c.query(`CREATE SCHEMA ${schema}`);
      await c.query(`SET search_path TO ${schema}`);
      for (const name of readdirSync('db/migrations')
        .filter((f) => f.endsWith('.sql'))
        .sort())
        await c.query(readFileSync('db/migrations/' + name, 'utf8'));
      const registered = (
        await c.query(
          "SELECT enabled,interval_minutes FROM sources WHERE id='selfrecruit'",
        )
      ).rows[0];
      assert.equal(registered.enabled, true);
      assert.equal(registered.interval_minutes, 360);
      await c.query(
        "UPDATE sources SET enabled=true,discovery_page_limit=3 WHERE id='selfrecruit'",
      );
      url.searchParams.set('options', '-c search_path=' + schema);
      process.env.DATABASE_URL = url.href;
      globalThis.fetch = (async (input: string | URL | Request) => {
        const u = new URL(input instanceof Request ? input.url : String(input));
        if (u.pathname === '/robots.txt') return new Response('', { status: 404 });
        const sub = u.hostname.split('.')[0];
        if (u.pathname !== '/') return new Response('busy', { status: 503 });
        boards.push(sub);
        // first board empty, second down, third and fourth one vacancy each
        if (sub === subs[1]) return new Response('down', { status: 503 });
        if (sub === subs[2]) return new Response(board(sub, uuids[0]));
        if (sub === subs[3]) return new Response(board(sub, uuids[1]));
        return new Response(board(sub));
      }) as typeof fetch;
      await runSource('selfrecruit', 1);
      assert.deepEqual(boards, subs.slice(0, 4));
      const items = (
        await db().query(
          "SELECT external_id FROM source_items WHERE source_id='selfrecruit' ORDER BY 1",
        )
      ).rows.map((r) => r.external_id);
      assert.deepEqual(items, [`${subs[2]}/${uuids[0]}`, `${subs[3]}/${uuids[1]}`]);
      const cursor = async () =>
        (
          await db().query(
            "SELECT discovery_cursor FROM sources WHERE id='selfrecruit'",
          )
        ).rows[0].discovery_cursor;
      assert.equal(await cursor(), 4);
      // The next run starts with the fifth employer, not with the first again.
      boards.length = 0;
      await runSource('selfrecruit', 1);
      assert.equal(boards[0], subs[4]);
      assert.equal(await cursor(), 8);
    } finally {
      globalThis.fetch = originalFetch;
      await db().end();
      process.env.DATABASE_URL = originalUrl;
      await c.query(`DROP SCHEMA ${schema} CASCADE`);
      await c.end();
    }
  },
);
