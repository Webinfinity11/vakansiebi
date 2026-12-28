import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '../lib/server/db';
import { listLinks, modules, parseDetail, tbilisiDate } from '../worker/adapters';
import { refreshRenewed } from '../worker/renewals';

const day = (ago: number) => tbilisiDate(new Date(Date.now() - ago * 86400000));
const entry = (id: number, created: string) => ({
  id,
  status: 'published',
  deleted_at: null,
  created_at: `${created} 00:00:00.000000`,
  amount_type: '3',
  fixed_amount: 1500,
  additional_info:
    '<p>კომპანია ეძებს გაყიდვების კონსულტანტს თბილისის ფილიალში სრულ განაკვეთზე.</p>',
  CompanyDetail: { name: 'Renewal fixture' },
  CurrencyDetail: { text: '₾' },
  PositionDetail: { text: 'გაყიდვების კონსულტანტი' },
  VacancyLocation: { text: 'თბილისი' },
});
const page = (...items: object[]) =>
  JSON.stringify({ vacancy: { data: items, total: items.length } });

void test('v.dk.ge listing dates each card and carries each record whole', () => {
  const text = page(entry(71, '2026-12-15'), {
    ...entry(72, '2026-12-14'),
    status: 'draft',
  });
  const links = listLinks('dk', text);
  assert.deepEqual(
    links.map((l) => [l.externalId, l.hints?.datePosted]),
    [['71', '2026-12-15']],
  );
  const documents = modules.dk!.listedDocuments!(text);
  assert.deepEqual([...documents.keys()], ['71']);
  const job = parseDetail('dk', documents.get('71')!, links[0].url);
  assert.equal(job.datePosted, '2026-12-15');
  assert.equal(job.company, 'Renewal fixture');
});

void test(
  'a vacancy the board dated again returns; one it did not stays as it was',
  { skip: process.env.RUN_DB_TESTS !== '1' },
  async () => {
    assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/ertad_test');
    const before = (
      await db().query("SELECT auto_publish,enabled FROM sources WHERE id='dk'")
    ).rows[0];
    const jobs = [randomUUID(), randomUUID()];
    const ids = [990000001, 990000002];
    const old = day(40);
    try {
      await db().query(
        "UPDATE sources SET auto_publish=true,enabled=true WHERE id='dk'",
      );
      for (const [i, job] of jobs.entries()) {
        const url = `https://v.dk.ge/VacancyDetails/${ids[i]}`;
        const raw = parseDetail('dk', JSON.stringify(entry(ids[i], old)), url);
        await db().query(
          `INSERT INTO jobs(id,draft,published,status,fingerprint,automation_managed,automation_reason)
           VALUES($1::uuid,$2,NULL,'archived',$1::text,true,'stale')`,
          [job, raw],
        );
        await db().query(
          `INSERT INTO source_items(id,source_id,external_id,url,job_id,raw,last_verified_at)
           VALUES($1::uuid,'dk',$2,$3,$1::uuid,$4,now()-interval '20 days')`,
          [job, String(ids[i]), url, raw],
        );
      }
      // The board renewed the first yesterday and still lists the second under its old date.
      const text = page(entry(ids[0], day(1)), entry(ids[1], old));
      const result = await refreshRenewed(
        'dk',
        modules.dk!.listedDocuments!(text),
        listLinks('dk', text),
      );
      assert.equal(result.renewed, 1);
      const rows = (
        await db().query(
          `SELECT j.id,j.status,j.published->>'datePosted' posted,i.raw->>'datePosted' raw_posted
           FROM jobs j JOIN source_items i ON i.job_id=j.id WHERE j.id=ANY($1::uuid[])`,
          [jobs],
        )
      ).rows;
      const row = (id: string) => rows.find((r) => r.id === id);
      assert.equal(row(jobs[0]).status, 'published');
      assert.equal(row(jobs[0]).posted, day(1));
      assert.equal(row(jobs[1]).status, 'archived');
      assert.equal(row(jobs[1]).raw_posted, old);
      // The same listing read again renews nothing.
      assert.equal(
        (
          await refreshRenewed(
            'dk',
            modules.dk!.listedDocuments!(text),
            listLinks('dk', text),
          )
        ).renewed,
        0,
      );
    } finally {
      await db().query('DELETE FROM indexing_queue WHERE job_id=ANY($1::uuid[])', [jobs]).catch(() => {});
      await db().query('DELETE FROM audit_log WHERE job_id=ANY($1::uuid[])', [jobs]);
      await db().query('DELETE FROM source_items WHERE job_id=ANY($1::uuid[])', [jobs]);
      await db().query('DELETE FROM jobs WHERE id=ANY($1::uuid[])', [jobs]);
      await db().query(
        "UPDATE sources SET auto_publish=$1,enabled=$2 WHERE id='dk'",
        [before.auto_publish, before.enabled],
      );
      await db().end();
    }
  },
);
