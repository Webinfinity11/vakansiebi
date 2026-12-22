import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import nextConfig from '../next.config';
import { translateUi } from '../lib/ui-language';
import { clientKey } from '../lib/server/rate-limit';
import { englishLandingStructuredData } from '../lib/locale-seo';
import { landingFor } from '../lib/seo-landing';
import robots from '../app/robots';
import { submissionDate, submissionSchema } from '../lib/job-submission';

function walkRoutes(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkRoutes(full, out);
    else if (entry.name === 'route.ts') out.push(full);
  }
  return out;
}

void test('every API route that renders JOBX CV PDFs traces FiraGO TTF font subsets', () => {
  const includes = nextConfig.outputFileTracingIncludes ?? {};
  const pdfRoutes = walkRoutes('app/api')
    .filter((file) => {
      const source = fs.readFileSync(file, 'utf8');
      return /\b(renderCvPdf|submitCvBox|candidateCv|sendSwipeApplication)\b/.test(
        source,
      );
    })
    .map((file) => '/' + path.dirname(file).slice('app/'.length).replaceAll(path.sep, '/'));

  assert.ok(pdfRoutes.length >= 4, 'expected at least 4 PDF-rendering API routes');
  for (const route of pdfRoutes) {
    assert.ok(
      includes[route]?.includes('./lib/server/fonts/FiraGO-*-subset.ttf'),
      `missing FiraGO font trace include for ${route}`,
    );
  }
  for (const font of ['FiraGO-Regular-subset.ttf', 'FiraGO-Bold-subset.ttf']) {
    assert.ok(
      fs.existsSync(path.join('lib', 'server', 'fonts', font)),
      `missing font file ${font}`,
    );
  }
});

void test('Choice dropdown keeps canonical Georgian values while translating displayed labels', () => {
  const choice = fs.readFileSync('app/choice.tsx', 'utf8');
  assert.match(choice, /<SelectItem\s+key=\{o\}\s+value=\{o\}/);
  assert.doesNotMatch(choice, /value=\{ui\(o\)\}/);
  assert.ok(choice.includes("ui('ჩემთან ახლოს')"));
  assert.equal(translateUi('ჩემთან ახლოს', 'en'), 'Near me');
  assert.equal(translateUi('ყველა', 'en'), 'All');
  assert.equal(translateUi('თბილისი', 'en'), 'Tbilisi');
  assert.equal(translateUi('გაყიდვები', 'en'), 'Sales');

  const board = fs.readFileSync('app/job-board.tsx', 'utf8');
  assert.doesNotMatch(board, /<Choice[\s\S]*?value=\{ui\(city\)\}/);

  const map = fs.readFileSync('app/map/job-map.tsx', 'utf8');
  assert.ok(map.includes('{ui(name)}'));
});

void test('self-registered companies start isolated with admin-controlled CV base and job sync', () => {
  const migration = fs.readFileSync(
    'db/migrations/100_company_access_controls.sql',
    'utf8',
  );
  assert.match(migration, /cv_base_enabled boolean NOT NULL DEFAULT false/);
  assert.match(migration, /auto_sync_jobs boolean NOT NULL DEFAULT false/);
  assert.match(migration, /profile_verified boolean NOT NULL DEFAULT true/);

  const accounts = fs.readFileSync('lib/server/company-accounts.ts', 'utf8');
  assert.match(
    accounts,
    /INSERT INTO company_profiles\([^)]*cv_base_enabled,auto_sync_jobs,profile_verified[^)]*\) VALUES\([^)]*'approved',false,false,false,'',''\)/,
  );
  assert.doesNotMatch(accounts, /verifiedCompanyInfo/);

  const jobs = fs.readFileSync('lib/server/company-jobs.ts', 'utf8');
  assert.match(
    jobs,
    /company\.approvalStatus === 'approved' && company\.emailVerified && company\.autoSyncJobs/,
  );

  const candidates = fs.readFileSync('lib/server/company-candidates.ts', 'utf8');
  assert.match(
    candidates,
    /EXISTS\(SELECT 1 FROM company_profiles cp WHERE cp\.company_key=\$1 AND \$\{cvBaseAccess\('cp'\)\}\)/,
  );

  const logoRoute = fs.readFileSync(
    'app/api/company/profile/logo/route.ts',
    'utf8',
  );
  const coverRoute = fs.readFileSync(
    'app/api/company/profile/cover/route.ts',
    'utf8',
  );
  assert.match(logoRoute, /requireCompanyRole\(\['owner', 'recruiter'\], true\)/);
  assert.match(coverRoute, /requireCompanyRole\(\['owner'\], true\)/);
});

void test('clientKey trusts x-vercel-forwarded-for on Vercel before x-forwarded-for', () => {
  const saved = process.env.VERCEL;
  try {
    process.env.VERCEL = '1';
    const req = new Request('https://jobx.ge/api/suggest', {
      headers: {
        'x-forwarded-for': '1.2.3.4',
        'x-vercel-forwarded-for': '5.6.7.8, 9.9.9.9',
      },
    });
    assert.equal(clientKey(req), '5.6.7.8');
  } finally {
    if (saved === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = saved;
  }
});

void test('robots.txt allows public company cover images alongside logos', () => {
  const raw = robots().rules;
  const rules = Array.isArray(raw) ? raw : [raw];
  const wildcard = rules.find((r) => r.userAgent === '*');
  assert.ok(wildcard && Array.isArray(wildcard.allow));
  assert.ok(wildcard.allow.includes('/api/company-covers/'));
});

void test('englishLandingStructuredData emits intermediate and leaf breadcrumbs for city+trait and subcategory landings', () => {
  const cityRemote = new URLSearchParams('city=თბილისი&remote=true');
  const landing1 = landingFor(cityRemote);
  assert.ok(landing1);
  const [crumbs1] = englishLandingStructuredData(landing1, cityRemote, []);
  const items1 = (crumbs1 as { itemListElement: { item: string }[] }).itemListElement;
  assert.equal(items1.length, 3);
  assert.equal(items1[1].item, 'https://jobx.ge/en/jobs/tbilisi');
  assert.ok(items1[2].item.includes('remote=true'));

  const subParams = new URLSearchParams('city=თბილისი&category=გაყიდვები&subcategory=sales-retail');
  const landing2 = landingFor(subParams);
  assert.ok(landing2);
  const [crumbs2] = englishLandingStructuredData(landing2, subParams, []);
  const items2 = (crumbs2 as { itemListElement: { item: string }[] }).itemListElement;
  assert.equal(items2.length, 4);
  assert.equal(items2[2].item, 'https://jobx.ge/en/jobs/tbilisi/sales');
  assert.ok(items2[3].item.includes('subcategory=sales-retail'));
});

void test('workflows, rate-limit prefixes, vacancy decoding, and blog links stay healthy', () => {
  const blogWorkflow = fs.readFileSync('.github/workflows/blog.yml', 'utf8');
  assert.doesNotMatch(blogWorkflow, /\bpnpm\b/);
  assert.match(blogWorkflow, /npm ci/);

  const scrapeWorkflow = fs.readFileSync('.github/workflows/scrape.yml', 'utf8');
  assert.match(scrapeWorkflow, /'jobtl'/);

  const suggestRoute = fs.readFileSync('app/api/suggest/route.ts', 'utf8');
  const eventsRoute = fs.readFileSync('app/api/events/route.ts', 'utf8');
  assert.match(suggestRoute, /'suggest:' \+ clientKey\(request\)/);
  assert.match(eventsRoute, /'events:' \+ clientKey\(request\)/);

  for (const file of [
    'app/vacancies/[id]/layout.tsx',
    'app/vacancies/[id]/page.tsx',
    'app/vacancies/[id]/opengraph-image.tsx',
  ]) {
    const src = fs.readFileSync(file, 'utf8');
    assert.match(src, /try\s*\{[\s\S]*decodeURIComponent\(segment\)[\s\S]*\}\s*catch/);
  }

  const guides = fs.readFileSync('lib/blog-guides.ts', 'utf8');
  assert.doesNotMatch(guides, /entryLevel=1/);
  assert.match(guides, /entryLevel=true/);

  if (fs.existsSync('lib/server/sales-leads.ts')) {
    const leads = fs.readFileSync('lib/server/sales-leads.ts', 'utf8');
    assert.doesNotMatch(leads, /p\.display_name/);
  }
});

void test('submissionSchema rejects identical company name and job title', () => {
  const base = {
    requestId: '11111111-1111-4111-8111-111111111111',
    title: 'გაყიდვების ქოლცენტრის ოპერატორი',
    company: 'გაყიდვების ქოლცენტრის ოპერატორი',
    notificationEmail: 'hr@example.com',
    category: 'გაყიდვები',
    city: 'თბილისი',
    mode: 'ადგილზე',
    employmentType: 'სრული განაკვეთი',
    salaryFrom: '',
    salaryTo: '',
    salaryPeriod: 'თვე',
    deadline: submissionDate(new Date(Date.now() + 14 * 86400000)),
    description: 'ვეძებთ მოტივირებულ კანდიდატს სრული განაკვეთით თბილისში.',
    contact: 'hr@example.com',
    consent: true as const,
  };
  const same = submissionSchema.safeParse(base);
  assert.equal(same.success, false);
  const distinct = submissionSchema.safeParse({ ...base, company: 'შპს ტესტი' });
  assert.equal(distinct.success, true);
});
