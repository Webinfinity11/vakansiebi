import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db } from '../lib/server/db';
import { tbilisiDate } from '../worker/adapters';
import { joobDayArchive } from '../worker/adapters/joob';
import { sweepDayArchives } from '../worker/day-archives';
import { archiveObservation, checkRemovals } from '../worker/removal-check';
import { SourceHttpError } from '../worker/http';

const day = (ago: number) => tbilisiDate(new Date(Date.now() - ago * 86400000));

void test(
  'an advertisement joob.ge took down leaves here on the first answer, error pages included; an unread day removes nothing',
  { skip: process.env.RUN_DB_TESTS !== '1' },
  async () => {
    assert.equal(new URL(process.env.DATABASE_URL!).pathname, '/ertad_test');
    const before = (
      await db().query(
        "SELECT auto_publish,enabled,removal_swept_at FROM sources WHERE id='joob'",
      )
    ).rows[0];
    const originalFetch = globalThis.fetch;
    // kept on its day, taken down, taken down on a day whose archive cannot be read
    const posts = [
      { id: '990000101', day: day(3) },
      { id: '990000102', day: day(3) },
      { id: '990000103', day: day(5) },
      // gone from its day, and its page answers with a server error
      { id: '990000104', day: day(3) },
    ];
    const jobs: string[] = posts.map(() => randomUUID());
    try {
      await db().query(
        "UPDATE sources SET auto_publish=true,enabled=true,removal_swept_at=NULL WHERE id='joob'",
      );
      // Other joob records of the test database must not take part.
      await db().query(
        "UPDATE source_items SET missing_since=NULL WHERE source_id='joob'",
      );
      for (const [i, post] of posts.entries()) {
        const v = {
          title: 'დამხმარე მუშა',
          company: '',
          city: 'თბილისი',
          description: 'ვეძებთ დამხმარე მუშას ობიექტზე. '.repeat(4),
          source: 'joob.ge',
          url: `https://joob.ge/?p=${post.id}`,
          datePosted: post.day,
          deadline: '',
        };
        await db().query(
          `INSERT INTO jobs(id,draft,published,status,fingerprint,automation_managed)
           VALUES($1::uuid,$2,$2,'published',$1::text,true)`,
          [jobs[i], v],
        );
        await db().query(
          `INSERT INTO source_items(id,source_id,external_id,url,job_id,raw,last_checked_at,last_verified_at,next_check_at)
           VALUES($1::uuid,'joob',$2,$3,$1::uuid,$4,now()-interval '3 days',now()-interval '3 days','infinity')`,
          [jobs[i], post.id, v.url, v],
        );
      }
      const card = (id: string) =>
        `<div class="jet-listing-grid__item" data-post-id="${id}"></div>`;
      const pageCalls: string[] = [];
      globalThis.fetch = (async (input: string | URL) => {
        const url = String(input);
        if (new URL(url).pathname === '/robots.txt')
          return new Response('User-agent: *\nAllow: /');
        if (url === joobDayArchive(posts[0].day))
          return new Response(card(posts[0].id) + card('990000199'));
        if (url === joobDayArchive(posts[2].day))
          return new Response('down', { status: 503 });
        if (url === 'https://joob.ge/') return new Response(card('1'));
        pageCalls.push(url);
        return new Response('gone', { status: url.endsWith(posts[3].id) ? 500 : 404 });
      }) as typeof fetch;

      const mine = (rows: { id: string }[]) =>
        rows.filter((r) => jobs.includes(r.id)).map((r) => r.id);
      const nominated = async () =>
        mine(
          (
            await db().query(
              "SELECT job_id AS id FROM source_items WHERE source_id='joob' AND missing_since IS NOT NULL",
            )
          ).rows,
        );
      const sweep = await sweepDayArchives('joob', Date.now() + 600000);
      assert.equal(sweep.skipped, false);
      assert.deepEqual((await nominated()).sort(), [jobs[1], jobs[3]].sort());
      // Swept today: the next run reads no archive again.
      assert.equal(
        (await sweepDayArchives('joob', Date.now() + 600000)).skipped,
        true,
      );

      const first = await checkRemovals('joob', 10, Date.now() + 120000);
      assert.equal(first.removed, 2, 'one answer is enough');
      assert.equal(pageCalls.length, 2);
      const status = (
        await db().query('SELECT id,status FROM jobs WHERE id=ANY($1::uuid[])', [
          jobs,
        ])
      ).rows;
      const of = (id: string) => status.find((r) => r.id === id).status;
      assert.equal(of(jobs[0]), 'published');
      assert.equal(of(jobs[1]), 'archived');
      assert.equal(of(jobs[2]), 'published');
      assert.equal(of(jobs[3]), 'archived');
    } finally {
      globalThis.fetch = originalFetch;
      await db().query('DELETE FROM indexing_queue WHERE job_id=ANY($1::uuid[])', [jobs]).catch(() => {});
      await db().query('DELETE FROM audit_log WHERE job_id=ANY($1::uuid[])', [jobs]);
      await db().query('DELETE FROM source_items WHERE job_id=ANY($1::uuid[])', [jobs]);
      await db().query('DELETE FROM jobs WHERE id=ANY($1::uuid[])', [jobs]);
      await db().query(
        "UPDATE sources SET auto_publish=$1,enabled=$2,removal_swept_at=$3 WHERE id='joob'",
        [before.auto_publish, before.enabled, before.removal_swept_at],
      );
      await db().end();
    }
  },
);

void test('a refusal or silence from joob.ge removes nothing', () => {
  assert.equal(archiveObservation(new SourceHttpError(404)), 'missing');
  assert.equal(archiveObservation(new SourceHttpError(500)), 'missing');
  assert.equal(archiveObservation(new SourceHttpError(403)), 'unknown');
  assert.equal(archiveObservation(new SourceHttpError(429)), 'unknown');
  assert.equal(archiveObservation(new Error('fetch failed')), 'unknown');
});
