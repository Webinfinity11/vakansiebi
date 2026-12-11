import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { emptyFilters } from '../lib/company-talent-filters';

void test(
  'self-registered company starts empty, uploads own CVs, and gains CV base or scraped jobs only via admin',
  { skip: process.env.RUN_COMPANY_DB_TESTS !== '1' },
  async () => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
    assert.equal(url.pathname, '/jobx_company_local');
    const savedEnabled = process.env.COMPANY_PORTAL_ENABLED;
    const savedSecret = process.env.SESSION_SECRET;
    process.env.COMPANY_PORTAL_ENABLED = 'true';
    process.env.SESSION_SECRET = 'test-company-session-secret-32-bytes-long';

    const { db } = await import('../lib/server/db');
    const { registerCompany, changeCompanyAccount } = await import('../lib/server/company-accounts');
    const { companyIdentity } = await import('../lib/server/company-auth');
    const { companyJobs } = await import('../lib/server/company-jobs');
    const { companyTalentList, uploadCandidate } = await import('../lib/server/company-candidates');
    const { jobCompanyProfiles } = await import('../lib/server/company-job-branding');
    const { companyKey } = await import('../lib/company-key');

    const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
    const companyName = `შპს აცეს ტესტი ${suffix}`;
    const key = companyKey(companyName);
    const email = `access-${suffix}@example.com`;
    const scrapedJobId = randomUUID();
    const resumeId = randomUUID();

    const pdf = await PDFDocument.create();
    const page = pdf.addPage();
    page.drawText('Own Upload Candidate - Sales Manager, Tbilisi, 4 years', {
      font: await pdf.embedFont(StandardFonts.Helvetica),
    });
    const pdfBytes = Uint8Array.from(await pdf.save()).buffer;

    try {
      const scrapedDraft = {
        id: scrapedJobId,
        title: 'გაყიდვების მენეჯერი',
        company: companyName,
        city: 'თბილისი',
        category: 'გაყიდვები',
        mode: 'ადგილზე',
        employmentType: 'სრული განაკვეთი',
        salary: '',
        source: 'jobs.ge',
        url: `https://jobs.ge/test/${scrapedJobId}`,
        description: 'სატესტო ვაკანსია სხვა წყაროდან.',
        datePosted: '2026-12-01',
        deadline: '2027-12-01',
      };
      await db().query(
        `INSERT INTO jobs(id,fingerprint,status,draft,published,published_at) VALUES($1,$2,'published',$3::jsonb,$3::jsonb,now())`,
        [scrapedJobId, 'fp-' + suffix, JSON.stringify(scrapedDraft)],
      );
      await db().query(
        'INSERT INTO resumes(id,delete_token_hash,cv) VALUES($1,$2,$3)',
        [
          resumeId,
          'y'.repeat(64),
          JSON.stringify({
            fullName: `საერთო ბაზის კანდიდატი ${suffix}`,
            title: 'ბუღალტერი',
            city: 'თბილისი',
            email: `base-${suffix}@example.com`,
            skills: ['Excel'],
            experience: [],
          }),
        ],
      );

      // Self-register directly with verified Google identity.
      const reg = await registerCompany(
        { name: companyName, email, password: 'Strong-Password-2026!', phone: '+995 555 12 34 56' },
        '127.0.0.1',
        { sub: `google-sub-${suffix}`, email },
      );
      const identity = (await companyIdentity(reg.token))!;
      assert.equal(identity.approvalStatus, 'approved');
      assert.equal(identity.emailVerified, true);
      assert.equal(identity.cvBaseEnabled, false);
      assert.equal(identity.autoSyncJobs, false);

      // 1. Workspace starts empty: existing scraped job does NOT auto-attach.
      assert.equal((await companyJobs(identity)).length, 0);

      // 2. Self-registered branding does NOT leak onto unowned scraped jobs.
      await db().query(
        `UPDATE company_profiles SET logo_url='/api/logos/test-logo.webp', website='https://attacker.example' WHERE company_key=$1`,
        [key],
      );
      const unverifiedBranding = await jobCompanyProfiles([{ id: scrapedJobId, company: companyName }], false);
      assert.equal(unverifiedBranding.get(scrapedJobId)?.logo_url ?? null, null);

      // 3. Shared CV base starts empty, and company can upload its own CV.
      const initialTalent = await companyTalentList(identity, emptyFilters, 0, true);
      assert.equal(initialTalent.total, 0);

      const uploadForm = new FormData();
      uploadForm.set('name', `საკუთარი ატვირთვა ${suffix}`);
      uploadForm.set('email', `own-${suffix}@example.com`);
      uploadForm.set('file', new File([pdfBytes], 'own-cv.pdf', { type: 'application/pdf' }));
      await uploadCandidate(identity, uploadForm);

      const ownOnly = await companyTalentList(identity, emptyFilters, 0, true);
      assert.equal(ownOnly.total, 1);
      assert.equal(ownOnly.people[0].name, `საკუთარი ატვირთვა ${suffix}`);

      // 4. Admin shares the JOBX CV base -> shared CVs immediately appear (cache cleared).
      const accRow = (
        await db().query<{ id: string; version: number }>(
          'SELECT id,version FROM company_accounts WHERE company_key=$1',
          [key],
        )
      ).rows[0];
      await changeCompanyAccount({ id: accRow.id, version: accRow.version, action: 'cv-base', enabled: true });

      const noSchedule = { schedule: () => {} };
      const withBase = await companyTalentList(identity, emptyFilters, 0, false, noSchedule);
      assert.ok(withBase.total >= 2, 'shared JOBX CV base becomes visible immediately');
      assert.ok(
        withBase.people.some((p) => p.name === `საერთო ბაზის კანდიდატი ${suffix}`) ||
          (await companyTalentList(identity, { ...emptyFilters, query: suffix }, 0, false, noSchedule)).people.some(
            (p) => p.name === `საერთო ბაზის კანდიდატი ${suffix}`,
          ),
      );

      // Admin revokes CV base -> shared CVs vanish immediately, own upload remains.
      await changeCompanyAccount({ id: accRow.id, version: accRow.version + 1, action: 'cv-base', enabled: false });
      const revoked = await companyTalentList(identity, emptyFilters, 0, false, noSchedule);
      assert.equal(revoked.total, 1);
      assert.equal(revoked.people[0].name, `საკუთარი ატვირთვა ${suffix}`);

      // 5. Admin attaches existing scraped jobs -> vacancy joins workspace and branding verifies.
      const linked = await changeCompanyAccount({
        id: accRow.id,
        version: accRow.version + 2,
        action: 'assign-company-jobs',
      });
      assert.equal(linked.attached, 1);

      const refreshed = (await companyIdentity(reg.token))!;
      assert.equal(refreshed.autoSyncJobs, true);
      const ownedJobs = await companyJobs(refreshed);
      assert.equal(ownedJobs.length, 1);
      assert.equal(ownedJobs[0].id, scrapedJobId);

      const verifiedBranding = await jobCompanyProfiles([{ id: scrapedJobId, company: companyName }], false);
      assert.equal(verifiedBranding.get(scrapedJobId)?.logo_url, '/api/logos/test-logo.webp');
    } finally {
      if (savedEnabled === undefined) delete process.env.COMPANY_PORTAL_ENABLED;
      else process.env.COMPANY_PORTAL_ENABLED = savedEnabled;
      if (savedSecret === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = savedSecret;
      await db().query('DELETE FROM company_cv_uploads WHERE company_key=$1', [key]);
      await db().query('DELETE FROM company_job_ownership WHERE company_key=$1 OR job_id=$2', [key, scrapedJobId]);
      await db().query('DELETE FROM jobs WHERE id=$1', [scrapedJobId]);
      await db().query('DELETE FROM resumes WHERE id=$1', [resumeId]);
      await db().query('DELETE FROM company_accounts WHERE company_key=$1', [key]);
      await db().query('DELETE FROM company_profiles WHERE company_key=$1', [key]);
      await db().end();
    }
  },
);
