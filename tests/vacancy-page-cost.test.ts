import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { db } from '../lib/server/db';
import { getDisplayVacancy, getVacancyPage } from '../lib/server/vacancy-page';
import { publicJobs } from '../lib/server/jobs';
import { jobPosting } from '../lib/seo';

void test(
  'detail ownership stays live and private to detail reads, including unapproved profiles',
  { skip: process.env.RUN_DB_TESTS !== '1' },
  async () => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
    assert.equal(url.pathname, '/ertad_test');
    const id = randomUUID();
    const key = 'detail' + id.replaceAll('-', '');
    const vacancy = {
      title: 'Detail ownership test',
      company: key,
      city: 'თბილისი',
      category: 'სხვა',
      salary: '',
      salaryMin: null,
      currency: '',
      salaryPeriod: '',
      mode: '',
      description: 'Test vacancy for the public detail and saved jobs queries.',
      url: 'https://www.hr.ge/announcement/' + id,
      source: 'hr.ge',
      deadline: '2099-01-01',
      datePosted: new Date().toISOString().slice(0, 10),
    };
    const pool = db();
    try {
      await pool.query(
        "INSERT INTO company_profiles(company_key,name,approval_status) VALUES($1,$1,'pending')",
        [key],
      );
      await pool.query(
        "INSERT INTO jobs(id,draft,published,status,fingerprint,published_at) VALUES($1::uuid,$2,$3,'published',$1::text,now())",
        [id, { ...vacancy, title: 'Draft title' }, vacancy],
      );
      await pool.query(
        "INSERT INTO source_items(id,source_id,external_id,url,job_id,raw,last_checked_at) VALUES($1::uuid,'hr',$1::text,$2,$1::uuid,$3,now())",
        [id, vacancy.url, vacancy],
      );
      const before = await getVacancyPage(id);
      assert.equal(before?.companyOwned, false);
      assert.deepEqual(await getDisplayVacancy(id), before);
      assert.equal((await getDisplayVacancy(id, true))?.title, 'Draft title');
      await pool.query(
        'INSERT INTO company_job_ownership(job_id,company_key) VALUES($1,$2)',
        [id, key],
      );
      const after = await getVacancyPage(id, false);
      assert.ok(after && before);
      assert.equal(after.companyOwned, true);
      assert.equal((await getDisplayVacancy(id))?.companyOwned, true);
      assert.equal(after.title, vacancy.title);
      assert.equal((await getVacancyPage(id, true))?.title, 'Draft title');
      assert.deepEqual(jobPosting(after), jobPosting(before));
      const saved = await publicJobs(new URLSearchParams({ ids: id }));
      assert.equal(saved.jobs[0]?.id, id);
      assert.equal(Object.hasOwn(saved.jobs[0], 'companyOwned'), false);
      await pool.query("UPDATE jobs SET status='pending' WHERE id=$1", [id]);
      assert.equal(await getDisplayVacancy(id), null);
    } finally {
      await pool.query('DELETE FROM company_job_ownership WHERE job_id=$1', [
        id,
      ]);
      await pool.query('DELETE FROM source_items WHERE id=$1', [id]);
      await pool.query('DELETE FROM jobs WHERE id=$1', [id]);
      await pool.query('DELETE FROM company_profiles WHERE company_key=$1', [
        key,
      ]);
      await pool.end();
    }
  },
);
