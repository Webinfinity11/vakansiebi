import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildWhatsappLink,
  extractContactsFromJob,
  isPublicSectorEmployer,
  isSuppressedEmployer,
  isTestEmployer,
  normalizeGeorgianPhone,
  salesLeadsToCsv,
  scoreSalesLead,
  type SalesLeadInput,
} from '../lib/sales-leads';
import { buildSalesLeadsWorkbook } from '../lib/sales-leads-xlsx';

const baseLead = (overrides: Partial<SalesLeadInput> = {}): SalesLeadInput => ({
  key: 'acme',
  company: 'შპს აკმე',
  aliases: [],
  activeJobs: 4,
  totalJobs: 8,
  jobsLast30d: 4,
  latestJobAt: new Date('2026-12-03T10:00:00Z'),
  sources: ['jobs', 'hr'],
  emails: ['hr@acme.ge'],
  phones: ['599 12 34 56'],
  categories: ['გაყიდვები'],
  cities: ['თბილისი'],
  views30d: 180,
  viewsTotal: 250,
  actions30d: 8,
  actionsTotal: 12,
  sentCvs: 0,
  directSubmissions: 0,
  paidInvoices: 0,
  hasCompanyAccount: false,
  sampleJobUrls: ['https://jobx.ge/jobs/example'],
  sampleSourceUrls: ['https://jobs.ge/ge/?view=jobs&id=1'],
  employerPageUrl: 'https://jobx.ge/companies/acme',
  ...overrides,
});

test('extractContactsFromJob extracts clean HR emails and Georgian phones while filtering aggregators', () => {
  const result = extractContactsFromJob({
    description:
      'გამოაგზავნეთ CV მისამართზე info@company.ge ან hr@company.ge. ' +
      'არ გამოიყენოთ noreply@company.ge და support@jobs.ge. დაგვიკავშირდით +995 599-12-34-56 ან 032 212 34 56.',
    facts: [
      { label: 'საკონტაქტო ტელეფონი', value: '555112233' },
      { label: 'საკონტაქტო ელფოსტა', value: 'HR@Company.GE' },
    ],
    applicationLinks: [{ href: 'mailto:jobs@jobx.ge' }, { href: 'mailto:career@company.ge' }],
  });

  assert.deepEqual(result.emails, ['hr@company.ge', 'career@company.ge', 'info@company.ge']);
  assert.deepEqual(result.phones, ['555 11 22 33', '599 12 34 56', '032 212 34 56']);
});

test('normalizeGeorgianPhone formats mobile and Tbilisi landlines cleanly', () => {
  assert.equal(normalizeGeorgianPhone('+995 (599) 12-34-56'), '599 12 34 56');
  assert.equal(normalizeGeorgianPhone('0577001122'), '577 00 11 22');
  assert.equal(normalizeGeorgianPhone('0322456789'), '032 245 67 89');
  assert.equal(normalizeGeorgianPhone('245-67-89'), '032 245 67 89');
  assert.equal(normalizeGeorgianPhone('123'), null);
});

test('public sector, test companies, and suppressed employers are filtered out', () => {
  assert.equal(isPublicSectorEmployer('განათლების სამინისტრო', ['hrgov']), true);
  assert.equal(isPublicSectorEmployer('სსიპ ეროვნული სააგენტო', ['jobs']), true);
  assert.equal(isPublicSectorEmployer('კერძო ფირმა', ['hrgov', 'worknet']), true);
  assert.equal(isPublicSectorEmployer('კერძო ფირმა', ['jobs', 'worknet']), false);

  assert.equal(isTestEmployer('JOBX სატესტო კომპანია'), true);
  assert.equal(isTestEmployer('test'), true);
  assert.equal(isTestEmployer('სამშენებლო კომპანია'), true);
  assert.equal(isTestEmployer('კაფე'), true);
  assert.equal(isTestEmployer('რესტორანი ზალა'), false);
  assert.equal(isTestEmployer('თორი ლოჯისტიკა'), false);

  assert.equal(
    isSuppressedEmployer(
      ['შპს ბლოკირებული'],
      ['hr@blocked.ge'],
      new Set(['ბლოკირებული']),
      new Set(),
    ),
    true,
  );
  assert.equal(
    isSuppressedEmployer(
      ['შპს სხვა'],
      ['optout@company.ge'],
      new Set(),
      new Set(['optout@company.ge']),
    ),
    true,
  );
  assert.equal(
    isSuppressedEmployer(
      ['შპს სუფთა'],
      ['hr@clean.ge'],
      new Set(['ბლოკირებული']),
      new Set(['optout@company.ge']),
    ),
    false,
  );
});

test('scoreSalesLead ranks warm / multi-board / high-traction leads above single-board no-contact leads', () => {
  const now = new Date('2026-12-04T08:00:00Z');

  const hotSme = scoreSalesLead(baseLead(), now);
  const cvSent = scoreSalesLead(baseLead({ sentCvs: 4 }), now);
  const warmDirect = scoreSalesLead(baseLead({ directSubmissions: 2 }), now);
  const coldNoContact = scoreSalesLead(
    baseLead({
      activeJobs: 1,
      sources: ['joob'],
      emails: [],
      phones: [],
      views30d: 5,
      viewsTotal: 5,
      actions30d: 0,
      actionsTotal: 0,
      latestJobAt: new Date('2026-10-10T00:00:00Z'),
      categories: ['სხვა'],
    }),
    now,
  );

  assert.equal(hotSme.tier, 'A — ცხელი');
  assert.equal(hotSme.segment, 'მცირე და საშუალო (SME)');
  assert.equal(cvSent.segment, 'CV გაგზავნილი (JOBX)');
  assert.equal(warmDirect.segment, 'თბილი ლიდი (JOBX)');
  assert.ok(cvSent.score >= hotSme.score);
  assert.ok(warmDirect.score > coldNoContact.score);
  assert.equal(coldNoContact.tier, 'D — დაბალი');
  assert.ok(cvSent.pitchHook.includes('4 კანდიდატის CV'));
});

test('salesLeadsToCsv emits UTF-8 BOM, escapes commas/quotes, and neutralizes formula cells', () => {
  const lead = scoreSalesLead(
    baseLead({
      company: '=SUM(A1:A2), "Test"',
    }),
    new Date('2026-12-04T08:00:00Z'),
  );
  const csv = salesLeadsToCsv([lead]);
  assert.ok(csv.startsWith('\uFEFFრიგი,ქულა (0-100)'));
  assert.ok(csv.includes('"\'=SUM(A1:A2), ""Test"""'));
});

test('sales projection builds honest VIP/Super VIP forecasts, WhatsApp links, and valid xlsx buffer', () => {
  const lead = scoreSalesLead(baseLead(), new Date('2026-12-04T08:00:00Z'));
  assert.equal(lead.projection.avgViewsPerJob, 45);
  assert.ok(lead.projection.vipViewsForecast.includes('ნახვა'));
  assert.ok(lead.projection.superVipViewsForecast.includes('ნახვა'));
  assert.ok(lead.projection.outreachMessage.includes('100 ₾'));
  assert.ok(lead.projection.outreachMessage.includes('50 ₾'));
  assert.ok(buildWhatsappLink('599 12 34 56', 'Hi').startsWith('https://wa.me/995599123456?text='));
  assert.equal(buildWhatsappLink('032 212 34 56', 'Hi'), '');

  const xlsx = buildSalesLeadsWorkbook({
    generatedAt: '2026-12-04T08:00:00.000Z',
    leads: [lead],
    stats: {
      totalCandidatesSeen: 1,
      excludedSuppressed: 0,
      excludedPublicSector: 0,
      excludedTestOrInvalid: 0,
      commercialTotal: 1,
      withPhone: 1,
      withEmail: 1,
      withBothContacts: 1,
      withAnyContact: 1,
      byTier: { 'A — ცხელი': 1 },
      bySegment: { 'მცირე და საშუალო (SME)': 1 },
    },
  });
  // PKZIP header signature
  assert.equal(xlsx[0], 0x50);
  assert.equal(xlsx[1], 0x4b);
  assert.equal(xlsx[2], 0x03);
  assert.equal(xlsx[3], 0x04);
  assert.ok(xlsx.length > 2000);
});
