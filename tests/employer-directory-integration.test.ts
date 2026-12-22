import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { Client, Pool } from 'pg';
import { db } from '../lib/server/db';
import {
  claimCallLead,
  getCallLeadDetail,
  loadCallQueue,
  loadPastEmployers,
  resetCallCenterCatalogCache,
} from '../lib/server/call-center';
import { refreshEmployerDirectory } from '../lib/server/employer-directory';
import type { CallActor } from '../lib/call-center';

void test(
  'an employer stays in the call center after its vacancies are deleted',
  { skip: process.env.RUN_DB_TESTS !== '1' },
  async (t) => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.equal(url.pathname, '/ertad_test');
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
    const schema = 'directory_' + randomUUID().replaceAll('-', '');
    const admin = new Client({ connectionString: url.href });
    const pool = new Pool({
      connectionString: url.href,
      options: `-c search_path=${schema},public`,
    });
    const globals = globalThis as unknown as { ertadPool?: Pool };
    const previous = globals.ertadPool;
    await admin.connect();
    t.after(async () => {
      globals.ertadPool = previous;
      resetCallCenterCatalogCache();
      await pool.end();
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await admin.end();
    });
    await admin.query(`CREATE SCHEMA ${schema}`);
    await admin.query(`SET search_path=${schema},public`);
    for (const name of readdirSync('db/migrations')
      .filter((n) => n.endsWith('.sql'))
      .sort())
      await admin.query(readFileSync('db/migrations/' + name, 'utf8'));
    globals.ertadPool = pool;
    resetCallCenterCatalogCache();
    await db().query(
      "INSERT INTO sources(id,name) VALUES('hr','hr.ge'),('jobs','jobs.ge'),('joob','joob.ge') ON CONFLICT(id) DO NOTHING",
    );
    const ad = async (
      company: string,
      contact: string,
      posted: string,
      { live = false, source = 'hr', error = null as string | null } = {},
    ) => {
      const id = randomUUID();
      const raw = {
        company,
        title: 'მოლარე ' + posted,
        city: 'თბილისი',
        source: source + '.ge',
        description: 'გამოგვიგზავნეთ CV: ' + contact,
        datePosted: posted,
        deadline: live ? '2099-01-01' : posted,
        url: 'https://example.invalid/' + id,
      };
      if (live)
        await db().query(
          "INSERT INTO jobs(id,fingerprint,status,draft,published,published_at) VALUES($1::uuid,$1::text,'published',$2,$2,now())",
          [id, raw],
        );
      await db().query(
        'INSERT INTO source_items(id,source_id,external_id,url,job_id,raw,error) VALUES($1::uuid,$2,$1::text,$3,$4,$5,$6)',
        [id, source, raw.url, live ? id : null, raw, error],
      );
    };
    await ad('შპს ძველი სახლი', '599 11 22 33', '2026-10-01');
    await ad('ძველი სახლი', 'hr@oldhouse.ge', '2026-11-05', { source: 'jobs' });
    await ad('ღია კომპანია', '599 44 55 66', '2026-11-01');
    await ad('ღია კომპანია', '599 44 55 66', '2026-12-10', { live: true });
    await ad('უკონტაქტო კომპანია', 'საიტზე', '2026-11-01');
    await ad('აკრძალული კომპანია', 'no@blocked.ge', '2026-11-01');
    await ad('საიტის კონტაქტი', 'sales@hr.com.ge', '2026-11-01');
    await ad('უარმყოფელი კომპანია', '599 77 88 99', '2026-11-01', {
      error: 'Employer opt-out',
    });
    await db().query(
      "INSERT INTO employer_suppressions(id,email,reason,actor) VALUES(gen_random_uuid(),'no@blocked.ge','fixture','fixture')",
    );

    assert.equal((await refreshEmployerDirectory()).employers, 3);
    // The second pass reads an overlap; nothing doubles.
    await refreshEmployerDirectory();

    const actor: CallActor = {
      id: null,
      role: 'admin',
      displayName: 'ადმინი',
      mustChangePassword: false,
    } as CallActor;
    const past = await loadPastEmployers(actor, {});
    assert.equal(past.total, 1, 'open, blocked and contactless ones are out');
    const [row] = past.rows;
    assert.equal(row.company, 'ძველი სახლი');
    assert.deepEqual(row.phones, ['599 11 22 33']);
    assert.deepEqual(row.emails, ['hr@oldhouse.ge']);
    assert.equal(row.lastPosted, '2026-11-05');
    for (const q of ['599112233', '11 22 33', 'oldhouse', 'სახლი', 'მოლარე'])
      assert.equal((await loadPastEmployers(actor, { q })).total, 1, q);
    assert.equal((await loadPastEmployers(actor, { q: '%' })).total, 0);
    assert.equal((await loadPastEmployers(actor, { channel: 'email_only' })).total, 0);
    assert.equal((await loadPastEmployers(actor, { source: 'joob' })).total, 0);
    for (const { id, label, count } of past.sources) {
      assert.equal((await loadPastEmployers(actor, { source: id })).total, count);
      assert.equal((await loadPastEmployers(actor, { source: label })).total, count, label);
    }
    assert.equal(past.all, past.total);

    // Not in the daily queue, but its card opens and can be worked on like any other.
    const key = row.employerKey;
    assert.ok(!(await loadCallQueue(actor)).leads.some((l) => l.employerKey === key));
    const card = await getCallLeadDetail(actor, key);
    assert.equal(card.vacancies.length, 2);
    assert.ok(card.vacancies.every((v) => !v.active));
    const claimed = await claimCallLead(actor, key, { expectedVersion: 0 });
    assert.ok(claimed.work?.assignedIsAdmin);
    assert.deepEqual(claimed.phones, ['599 11 22 33']);
    assert.deepEqual(claimed.emails, ['hr@oldhouse.ge']);
    assert.equal((await loadPastEmployers(actor, {})).total, 0, 'now in work');
    assert.ok((await loadCallQueue(actor)).leads.some((l) => l.employerKey === key));
  },
);
