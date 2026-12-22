import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

void test(
  'JOBX CV base: visible to a company, joins its candidates only after an action, CV opens',
  { skip: process.env.RUN_COMPANY_DB_TESTS !== '1' },
  async () => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
    assert.equal(url.pathname, '/jobx_company_local');
    const { db } = await import('../lib/server/db');
    const { companyCvBase: loadCompanyCvBase, companyCvBaseList, companyCandidateDetail, companyCandidates, changeCandidate, candidateCv, revealCandidate, baseDailyLimit } =
      await import('../lib/server/company-candidates');
    // Direct DB tests do not have a Next request lifecycle. Other assertions need no backfill.
    const companyCvBase = (company: Parameters<typeof loadCompanyCvBase>[0]) =>
      loadCompanyCvBase(company, { schedule: () => {} });
    const key = 'cvbaseqa' + randomUUID().replaceAll('-', '');
    const resume = randomUUID();
    const company = {
      id: randomUUID(),
      companyKey: key,
      name: 'CV base QA',
      username: key,
      email: key + '@example.com',
      mustChangePassword: false,
      role: 'owner' as const,
      approvalStatus: 'approved' as const,
      emailVerified: true,
      representativeName: 'QA',
    };
    try {
      await db().query('INSERT INTO company_profiles(company_key,name) VALUES($1,$2)', [key, company.name]);
      await db().query(
        `INSERT INTO company_accounts(id,company_key,username,email,password_hash) VALUES($1,$2,$3,$4,'x')`,
        [company.id, key, key.slice(0, 60), company.email],
      );
      await db().query(
        'INSERT INTO resumes(id,delete_token_hash,cv) VALUES($1,$2,$3)',
        [resume, 'x'.repeat(64), JSON.stringify({
          fullName: 'ნინო ბაზიძე', title: 'ბუღალტერი', city: 'თბილისი', email: 'nino.base@example.com',
          skills: ['1C', 'Excel'], experience: [{ role: 'ბუღალტერი', company: 'შპს QA', from: '2019-01', to: '2023-01', current: false, description: '' }],
        })],
      );
      const entry = 'base:r:' + resume;
      // By default, a company does not see the shared JOBX CV base until an admin enables it.
      assert.deepEqual(await companyCvBase(company), []);
      await assert.rejects(companyCandidateDetail(company, entry), /ვერ მოიძებნა/);
      await assert.rejects(revealCandidate(company, entry), /ვერ მოიძებნა/);
      await assert.rejects(candidateCv(company, entry), /ვერ მოიძებნა/);
      // A running SUPER VIP opens the base by itself; a VIP or an ended one does not.
      const promoted = randomUUID();
      await db().query("INSERT INTO jobs(id,draft,status,fingerprint) VALUES($1::uuid,'{}','pending',$1::text)", [promoted]);
      await db().query('INSERT INTO company_job_ownership(company_key,job_id) VALUES($1,$2)', [key, promoted]);
      const place = (tier: string, days: number) => db().query(
        "UPDATE jobs SET placement_tier=$2,placement_expires_at=now()+$3*interval '1 day' WHERE id=$1", [promoted, tier, days]);
      try {
        await place('vip', 5);
        assert.deepEqual(await companyCvBase(company), []);
        await place('premium', 5);
        assert.ok((await companyCvBase(company)).some((c) => c.entry === entry));
        await changeCandidate(company, { action: 'stage', entries: [entry], stage: 'interview' });
        await place('premium', -1);
        assert.deepEqual(await companyCvBase(company), []);
        assert.ok((await companyCandidates(company)).some((c) => c.entry === entry), 'a chosen person stays');
        await db().query('DELETE FROM company_candidate_states WHERE company_key=$1', [key]);
        await db().query('DELETE FROM company_candidate_refs WHERE company_key=$1', [key]);
        assert.ok(!(await companyCandidates(company)).some((c) => c.entry === entry));
      } finally {
        await db().query('DELETE FROM company_job_ownership WHERE job_id=$1', [promoted]);
        await db().query('DELETE FROM jobs WHERE id=$1', [promoted]);
      }
      await db().query('UPDATE company_profiles SET cv_base_enabled=true WHERE company_key=$1', [key]);

      const {talentPeople,matchScore,terms}=await import('../lib/company-talent-filters');
      const full=await companyCvBase(company);
      for(const query of ['', 'ბუღალტერი', 'EXCEL', 'ბუღალტერი excel', 'no-such-person']) {
        const expected=talentPeople(full).filter(p=>!terms(query).length || matchScore(p,terms(query))).flatMap(p=>p.entries.map(c=>c.entry)).sort();
        const list=await companyCvBaseList(company,query,{schedule:()=>{}});
        assert.deepEqual(list.map(c=>c.entry).sort(),expected);
        assert.equal(JSON.stringify(list).includes('"text":'),false);
        assert.ok(list.every(c=>(c.profile?.skills.length??0)<=12));
      }
      assert.equal(typeof (await companyCandidateDetail(company,entry)).profile?.text,'string');


      // The list must resolve even while scheduled PDF parsing is still pending.
      let releaseBackfill!: (value: number) => void;
      let backfillStarted = false;
      let backfillFinished = false;
      let scheduledWork: Promise<void> | undefined;
      const pendingBackfill = new Promise<number>((resolve) => { releaseBackfill = resolve; });
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        const result = loadCompanyCvBase(company, {
          schedule: (work) => { scheduledWork = work(); },
          backfill: async () => {
            backfillStarted = true;
            const count = await pendingBackfill;
            backfillFinished = true;
            return count;
          },
        });
        const earlyBase = await Promise.race([
          result,
          new Promise<never>((_, reject) => {
            timeout = setTimeout(() => reject(new Error('CV list waited for backfill')), 5000);
          }),
        ]);
        assert.ok(backfillStarted);
        assert.equal(backfillFinished, false);
        assert.ok(earlyBase.some((c) => c.entry === entry));
      } finally {
        clearTimeout(timeout);
        releaseBackfill(0);
        await scheduledWork;
      }
      const base = await companyCvBase(company);
      const person = base.find((c) => c.entry === entry);
      assert.ok(person, 'resume appears in the CV base');
      assert.equal(person.source, 'base');
      assert.equal(person.name, 'ნინო ბაზიძე');
      // Contacts stay closed until the company asks; the person is still recognisable.
      assert.equal(person.email, '');
      assert.equal(person.contactHidden, true);
      assert.ok(person.person);
      assert.doesNotMatch(person.profile?.text ?? '', /nino\.base@example\.com/);
      assert.deepEqual(person.profile?.skills, ['1C', 'Excel']);
      assert.equal(person.profile?.years, 4);
      assert.ok(!(await companyCandidates(company)).some((c) => c.entry === entry), 'not a candidate yet');

      await changeCandidate(company, { action: 'seen', entry });
      assert.ok(!(await companyCandidates(company)).some((c) => c.entry === entry), 'viewing alone does not add');

      await changeCandidate(company, { action: 'stage', entries: [entry], stage: 'interview' });
      const tracked = (await companyCandidates(company)).find((c) => c.entry === entry);
      assert.equal(tracked?.stage, 'interview', 'an action adds the person to the company candidates');

      const shown = await revealCandidate(company, entry);
      assert.equal(shown.email, 'nino.base@example.com');
      assert.equal(shown.contactHidden, undefined);
      assert.equal((await companyCvBase(company)).find((c) => c.entry === entry)?.email, 'nino.base@example.com');
      const file = await candidateCv(company, entry);
      assert.equal(file?.type, 'application/pdf');
      const views = await db().query('SELECT kind, account_id FROM company_cv_base_views WHERE company_key=$1 ORDER BY id', [key]);
      assert.deepEqual(views.rows.map((r) => r.kind), ['contact', 'cv']);

      // A daily cap stops copying the base; people already opened stay open.
      const other = randomUUID();
      await db().query(
        `INSERT INTO company_cv_base_views(company_key,entry,kind)
         SELECT $1,'base:r:'||gen_random_uuid(),'contact' FROM generate_series(1,$2)`,
        [key, baseDailyLimit],
      );
      await db().query('INSERT INTO resumes(id,delete_token_hash,cv) VALUES($1,$2,$3)', [
        other, 'x'.repeat(64), JSON.stringify({ fullName: 'გიორგი ლიმიტი', email: 'g@example.com', summary: 'x'.repeat(40) }),
      ]);
      await assert.rejects(revealCandidate(company, 'base:r:' + other), /დღეში/);
      assert.equal((await revealCandidate(company, entry)).email, 'nino.base@example.com');

      // The person can take their resume out of the base.
      await db().query(`UPDATE resumes SET cv=cv||'{"listed":false}' WHERE id=$1`, [other]);
      assert.ok(!(await companyCvBase(company)).some((c) => c.entry === 'base:r:' + other));
      await db().query('DELETE FROM resumes WHERE id=$1', [other]);

      // One person, two CVs: the base offers only the latest; a copy the company
      // already acted on stays with its stage.
      const [older, newer] = [randomUUID(), randomUUID()];
      const dup = (name: string) => JSON.stringify({ fullName: name, email: 'Dup.Base@example.com', summary: 'x'.repeat(40) });
      await db().query(
        `INSERT INTO resumes(id,delete_token_hash,cv,updated_at) VALUES
         ($1,$3,$4,now()-interval '2 days'),($2,$3,$5,now())`,
        [older, newer, 'x'.repeat(64), dup('ძველი ვერსია'), dup('ახალი ვერსია')],
      );
      try {
        const names = (await companyCvBase(company)).filter((c) => /ვერსია/.test(c.name)).map((c) => c.entry);
        assert.deepEqual(names, ['base:r:' + newer]);
        // State saved while the older copy was still the one on offer.
        await db().query(
          `INSERT INTO company_candidate_states(company_key,entry,stage) VALUES($1,$2,'shortlist')`,
          [key, 'base:r:' + older],
        );
        const both = (await companyCvBase(company)).filter((c) => /ვერსია/.test(c.name)).map((c) => c.entry).sort();
        assert.deepEqual(both, ['base:r:' + newer, 'base:r:' + older].sort());
      } finally {
        await db().query('DELETE FROM resumes WHERE id=ANY($1)', [[older, newer]]);
      }

      await db().query('UPDATE resumes SET expires_at=now()-interval \'1 day\' WHERE id=$1', [resume]);
      assert.ok(!(await companyCvBase(company)).some((c) => c.entry === entry), 'expired resumes leave the base');
    } finally {
      await db().query('DELETE FROM company_cv_base_views WHERE company_key=$1', [key]);
      await db().query('DELETE FROM company_candidate_states WHERE company_key=$1', [key]);
      await db().query('DELETE FROM company_accounts WHERE company_key=$1', [key]);
      await db().query('DELETE FROM company_profiles WHERE company_key=$1', [key]);
      await db().query('DELETE FROM resumes WHERE id=$1', [resume]);
      await db().end();
    }
  },
);
