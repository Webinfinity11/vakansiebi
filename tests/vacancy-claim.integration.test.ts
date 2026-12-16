import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const skip = process.env.RUN_COMPANY_DB_TESTS !== '1';
void test('an employer claims the vacancy a CV arrived for, once, and only with the signed link', { skip }, async () => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, 'localhost'); assert.equal(url.pathname, '/jobx_company_local');
  process.env.SESSION_SECRET ||= 's'.repeat(40);
  process.env.COMPANY_PORTAL_ENABLED = 'true';
  const { db } = await import('../lib/server/db');
  const { vacancyClaimLink, readVacancyClaim } = await import('../lib/vacancy-claim');
  const { claimVacancy, readClaim } = await import('../lib/server/vacancy-claims');
  const { loginCompany, companyIdentity } = await import('../lib/server/company-auth');
  const tag = 'claimqa' + randomUUID().slice(0, 8), network = '203.0.113.' + Math.floor(Math.random() * 250);
  const unnamed = randomUUID(), named = randomUUID(), other = randomUUID();
  const email = tag + '@example.com', rival = tag + 'b@example.com';
  const token = (job: string, to: string, now?: number) =>
    new URL(vacancyClaimLink(job, to, 'https://jobx.ge', now)!).searchParams.get('token')!;
  const password = 'employer-pass-1', phone = '555 12 34 56';
  try {
    for (const [id, company] of [[unnamed, 'კომპანია'], [named, tag + ' Named'], [other, tag + ' Other']])
      await db().query("INSERT INTO jobs(id,draft,published,status,fingerprint,published_at) VALUES($1::uuid,$2,$2,'published',$1::text,now())",
        [id, JSON.stringify({ title: 'QA claim', company })]);
    const link = token(unnamed, email);
    assert.equal(readVacancyClaim(link.slice(0, -2) + 'xx'), null);
    assert.equal(readVacancyClaim(token(unnamed, email, Date.now() - 181 * 86400000)), null);
    await assert.rejects(claimVacancy({ token: 'bad.token' }, network), /ბმული/);

    // Opening the link creates nothing.
    assert.deepEqual(await readClaim(link), { email, title: 'QA claim', company: '', state: 'new', needsPhone: true });
    assert.equal((await db().query('SELECT 1 FROM company_accounts WHERE email=$1', [email])).rowCount, 0);
    await assert.rejects(claimVacancy({ token: link }, network), /კომპანიის სახელი/);
    await assert.rejects(claimVacancy({ token: link, company: 'კომპანია', password }, network), /კომპანიის სახელი/);
    await assert.rejects(claimVacancy({ token: link, company: tag, password: 'short' }, network), /8 სიმბოლო/);
    assert.equal((await readClaim(link))!.state, 'new', 'a refused password creates nothing');

    await assert.rejects(claimVacancy({ token: link, company: tag, password }, network), /ტელეფონის/);
    const { session } = await claimVacancy({ token: link, company: tag, password, phone }, network);
    const identity = await companyIdentity(session!);
    assert.equal(identity?.email, email); assert.equal(identity?.mustChangePassword, false);
    assert.equal(identity?.details?.phone, phone);
    const job = (await db().query('SELECT draft,published,needs_review FROM jobs WHERE id=$1', [unnamed])).rows[0];
    assert.equal(job.draft.company, tag); assert.equal(job.published.company, 'კომპანია');
    assert.equal(job.needs_review, true, 'the new company name waits for the administrator');
    const profile = (await db().query('SELECT * FROM company_profiles WHERE name=$1', [tag])).rows[0];
    assert.equal(profile.cv_base_enabled, false); assert.equal(profile.auto_sync_jobs, false); assert.equal(profile.profile_verified, false);

    // A used account: the link neither signs anybody in nor replaces the password.
    assert.equal((await readClaim(link))!.state, 'ready');
    assert.deepEqual(await claimVacancy({ token: link, password: 'another-pass-2' }, network), { session: null });
    await assert.rejects(loginCompany(email, 'another-pass-2', network), /არასწორია/);
    assert.ok(await loginCompany(email, password, network));

    // An account JOBX made with a temporary password, never opened: the employer chooses theirs.
    await db().query('UPDATE company_accounts SET must_change_password=true,last_login_at=NULL WHERE email=$1', [email]);
    assert.equal((await readClaim(link))!.state, 'waiting');
    assert.ok((await claimVacancy({ token: link, password: 'handover-pass-3' }, network)).session);
    assert.ok(await loginCompany(email, 'handover-pass-3', network));
    assert.equal((await readClaim(link))!.state, 'ready');

    // Somebody else's address cannot take an owned vacancy or an existing company.
    await assert.rejects(claimVacancy({ token: token(unnamed, rival), company: 'X ' + tag, password }, network), /უკვე აქვს ანგარიში/);
    await assert.rejects(claimVacancy({ token: token(named, email) }, network), /უკვე აქვს ანგარიში/);
    const results = await Promise.allSettled([1, 2, 3].map(() => claimVacancy({ token: token(other, rival), password, phone }, network)));
    assert.ok(results.some((r) => r.status === 'fulfilled'));
    assert.equal((await db().query('SELECT 1 FROM company_accounts WHERE email=$1', [rival])).rowCount, 1);
    await db().query("UPDATE jobs SET status='archived' WHERE id=$1", [other]);
    await assert.rejects(readClaim(token(other, rival)), /აღარ არის/);
  } finally {
    await db().query('DELETE FROM audit_log WHERE job_id=ANY($1::uuid[])', [[unnamed, named, other]]);
    await db().query('DELETE FROM company_job_ownership WHERE job_id=ANY($1::uuid[])', [[unnamed, named, other]]);
    await db().query('DELETE FROM jobs WHERE id=ANY($1::uuid[])', [[unnamed, named, other]]);
    await db().query('DELETE FROM company_accounts WHERE email=ANY($1::text[])', [[email, rival]]);
    await db().query('DELETE FROM company_profiles WHERE name LIKE $1', [tag + '%']);
    await db().end();
  }
});
