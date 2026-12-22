import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CALL_EMAIL_SEGMENTS,
  callEmailFiltersSchema,
  emailRowMatchesQuery,
  CALL_OUTCOMES,
  hasCallActivity,
  isLeadNewCallable,
  isLeadWorkPending,
  leadMatchesDateFilter,
  leadMatchesFollowupFilter,
  isFollowupDueTomorrow,
  leadMatchesPreset,
  leadMatchesTier,
  buildCallEmailSegments,
  callEmailLeadsToCsv,
  CLOSED_OUTCOMES,
  CALL_REJECTION_REASONS,
  claimNextLeadSchema,
  suggestNoAnswerFollowup,
  normalizePhoneKey,
  tbilisiLocalInputToIso,
  isoToTbilisiLocalInput,
  computeLeadPriority,
  computePhoneDuplicates,
  callFirst,
  leadImportance,
  leadMatchesTab,
  callUsernameSchema,
  callLoginSchema,
  saveCallWorkSchema,
  type CallLeadWork,
  type CallLeadItem,
} from '../lib/call-center';
const work = (patch: Partial<CallLeadWork> = {}): CallLeadWork => ({
  emailOutreachSentAt: null,
  emailOutreachSentBy: '',
  emailOutreachCount: 0,
  employerKey: 'test-company',
  assignedOperatorId: null,
  assignedActorLabel: 'test-operator',
  assignedIsAdmin: false,
  claimedAt: null,
  status: 'in_progress',
  outcome: null,
  rejectionReason: '',
  attemptCount: 0,
  noAnswerCount: 0,
  contactName: '',
  contactRole: '',
  contactEmail: '',
  extraPhone: '',
  nextStep: '',
  followupAt: null,
  note: '',
  isUrgent: false,
  doNotContact: false,
  lastCallAt: null,
  version: 1,
  updatedBy: 'test',
  createdAt: '',
  updatedAt: '',
  ...patch,
});
const lead = (patch: Partial<CallLeadItem> = {}): CallLeadItem => ({
  employerKey: 'test-company',
  company: 'test-company',
  entityType: 'company',
  contactChannel: 'phone_only',
  score: 0,
  tier: 'D — დაბალი',
  segment: 'სტანდარტული კომერციული',
  views30d: 0,
  actions30d: 0,
  paidInvoices: 0,
  categories: [],
  sourceLabels: [],
  duplicatePhoneContacted: false,
  paidBoardNames: [],
  cities: [],
  hasCompanyAccount: false,
  directSubmissionsCount: 0,
  phones: ['555112233'],
  emails: [],
  sources: [],
  vacancies: [],
  activeJobsCount: 1,
  totalJobsCount: 1,
  sentCvs: 0,
  latestDatePosted: null,
  latestPublishedAt: null,
  nearestDeadline: null,
  isRecent: true,
  priorityKind: 'recent',
  priorityLabel: '',
  isUrgent: false,
  duplicatePhoneCompanies: [],
  work: null,
  events: [],
  ...patch,
});
void test('phone normalization preserves Georgian mobile and landline identity', () => {
  for (const phone of ['+995 555 11 22 33', '555 11 22 33', '0555112233'])
    assert.equal(normalizePhoneKey(phone), '555112233');
  assert.equal(
    normalizePhoneKey('+995 032 212 34 56'),
    normalizePhoneKey('032 212 34 56'),
  );
});
void test('Tbilisi input round trip is UTC+04 and rejects invalid calendar input', () => {
  assert.equal(
    tbilisiLocalInputToIso('2026-12-08T18:00'),
    '2026-12-08T14:00:00.000Z',
  );
  assert.equal(
    isoToTbilisiLocalInput(tbilisiLocalInputToIso('2026-12-08T18:00')),
    '2026-12-08T18:00',
  );
  assert.equal(
    tbilisiLocalInputToIso('2026-12-08T18:00+04:00'),
    '2026-12-08T14:00:00.000Z',
  );
  for (const value of [
    '2026-02-30T18:00',
    '2026-13-01T18:00',
    'garbage',
    '2026-12-08T25:00',
  ])
    assert.equal(tbilisiLocalInputToIso(value), null);
  assert.equal(isoToTbilisiLocalInput('bad'), '');
});
void test('priority precedence and urgency use actual signals, never recency alone', () => {
  const base = {
    work: null,
    activeJobsCount: 1,
    nearestDeadline: null,
    sentCvs: 0,
    isRecent: false,
    recentDays: 7,
    now: new Date('2026-12-08T08:00:00Z'),
  };
  const priority = (
    patch: Partial<Parameters<typeof computeLeadPriority>[0]>,
  ) => computeLeadPriority({ ...base, ...patch });
  assert.equal(
    priority({
      work: work({ followupAt: '2026-12-08T07:59:00Z', isUrgent: true }),
      nearestDeadline: '2026-12-08',
      sentCvs: 1,
      isRecent: true,
    }).kind,
    'overdue',
  );
  assert.equal(
    priority({
      work: work({ followupAt: '2026-12-08T14:00:00Z', isUrgent: true }),
      nearestDeadline: '2026-12-08',
    }).kind,
    'due_today',
  );
  assert.equal(
    priority({ work: work({ isUrgent: true }), nearestDeadline: '2026-12-08' })
      .kind,
    'urgent_marked',
  );
  for (const day of [8, 9, 10, 11])
    assert.equal(
      priority({
        nearestDeadline: `2026-12-${String(day).padStart(2, '0')}`,
        sentCvs: 1,
        isRecent: true,
      }).kind,
      'deadline_soon',
    );
  assert.equal(priority({ nearestDeadline: '2026-12-07' }).kind, 'active');
  assert.equal(priority({ nearestDeadline: '2026-12-12' }).kind, 'active');
  assert.equal(priority({ sentCvs: 1, isRecent: true }).kind, 'cv_traction');
  assert.equal(priority({ isRecent: true }).kind, 'recent');
  assert.equal(priority({ isRecent: true }).isUrgent, false);
  assert.equal(priority({}).kind, 'active');
  assert.equal(
    priority({ activeJobsCount: 0, isRecent: true, sentCvs: 3 }).kind,
    'closed_vacancies',
  );
});
void test('phone duplicates exclude self and deduplicate normalized numbers', () => {
  const result = computePhoneDuplicates([
    lead({ phones: ['+995 555 11 22 33', '0555112233'] }),
    lead({ employerKey: 'test-other', phones: ['555112233'] }),
    lead({ employerKey: 'test-unrelated', phones: ['555445566'] }),
  ]);
  assert.deepEqual(
    result.get('test-company')?.map((x) => x.employerKey),
    ['test-other'],
  );
  assert.deepEqual(
    result.get('test-other')?.map((x) => x.employerKey),
    ['test-company'],
  );
  assert.deepEqual(result.get('test-unrelated'), []);
});
void test('tabs preserve worked and closed-vacancy leads', () => {
  assert.equal(leadMatchesTab(lead(), 'new'), true);
  const pending = lead({
    activeJobsCount: 0,
    work: work({ followupAt: new Date(Date.now() - 60000).toISOString() }),
  });
  assert.equal(leadMatchesTab(pending, 'new'), false);
  for (const tab of ['working', 'today', 'all'] as const)
    assert.equal(leadMatchesTab(pending, tab), true);
  assert.equal(
    leadMatchesTab(lead({ work: work({ status: 'closed' }) }), 'working'),
    false,
  );
});
void test('schemas normalize username and let short wrong passwords reach rate-limited auth', () => {
  assert.equal(callUsernameSchema.parse(' Test_Op '), 'test_op');
  for (const value of ['a', 'bad name', 'სახელი'])
    assert.equal(callUsernameSchema.safeParse(value).success, false);
  assert.equal(
    callLoginSchema.safeParse({ username: 'test_op', password: 'x' }).success,
    true,
  );
  assert.equal(
    callLoginSchema.safeParse({ username: 'test_op', password: '' }).success,
    false,
  );
  assert.equal(
    saveCallWorkSchema.parse({
      expectedVersion: 0,
      followupAt: '2026-12-08T18:00',
      note: ' test ',
    }).followupAt,
    '2026-12-08T14:00:00.000Z',
  );
  for (const value of [
    { expectedVersion: -1 },
    { expectedVersion: 1.5 },
    { expectedVersion: 1, outcome: 'invalid' },
    { expectedVersion: 1, followupAt: 'invalid' },
  ])
    assert.equal(saveCallWorkSchema.safeParse(value).success, false);
  assert.equal(
    saveCallWorkSchema.parse({ expectedVersion: 1, followupAt: '' }).followupAt,
    null,
  );
});

void test('won and wrong-number outcomes close work; rejection reasons are available', () => {
  for (const outcome of ['შეკვეთა / დათანხმდა', 'არასწორი ნომერი'] as const) {
    assert.ok(CALL_OUTCOMES.includes(outcome));
    assert.ok(CLOSED_OUTCOMES.has(outcome));
  }
  assert.ok(CALL_REJECTION_REASONS.length > 0);
  assert.ok(CALL_REJECTION_REASONS.every((reason) => reason.trim().length > 0));
});
void test('no-answer followup uses Tbilisi afternoon and next-morning times', () => {
  assert.equal(
    suggestNoAnswerFollowup(new Date('2026-12-08T08:00:00Z')),
    '2026-12-08T15:00',
  );
  assert.equal(
    suggestNoAnswerFollowup(new Date('2026-12-08T12:00:00Z')),
    '2026-12-09T10:00',
  );
  assert.equal(
    suggestNoAnswerFollowup(new Date('2026-12-08T11:00:00Z')),
    '2026-12-09T10:00',
  );
});
void test('work schema trims optional contact and rejection fields and enforces limits', () => {
  const fields = {
    rejectionReason: 'ძვირია',
    contactName: 'ნინო',
    contactRole: 'მენეჯერი',
    extraPhone: '+995 555 11 22 33',
  };
  assert.deepEqual(saveCallWorkSchema.parse({ expectedVersion: 0 }), {
    expectedVersion: 0,
  });
  for (const [field, value] of Object.entries(fields)) {
    const limit = field === 'extraPhone' ? 40 : 120;
    for (const valid of ['', value, 'x'.repeat(limit)]) {
      assert.deepEqual(
        saveCallWorkSchema.parse({ expectedVersion: 1, [field]: ` ${valid} ` }),
        { expectedVersion: 1, [field]: valid },
      );
    }
    for (const invalid of ['x'.repeat(limit + 1), null, 123, false]) {
      assert.equal(
        saveCallWorkSchema.safeParse({ expectedVersion: 1, [field]: invalid }).success,
        false,
        field,
      );
    }
  }
});
void test('claim-next schema defaults filters and rejects non-boolean inputs', () => {
  assert.deepEqual(claimNextLeadSchema.parse({}), {
    skip: [],
    recentOnly: false,
    phoneOnly: true,
    dateFilter: 'all', source: 'all', entityType: 'all', preset: 'all', tier: 'all',
  });
  for (const recentOnly of [false, true]) {
    for (const phoneOnly of [false, true]) {
      assert.deepEqual(claimNextLeadSchema.parse({ recentOnly, phoneOnly }), {
        skip: [],
        recentOnly,
        phoneOnly,
        dateFilter: 'all', source: 'all', entityType: 'all', preset: 'all', tier: 'all',
      });
    }
  }
  for (const field of ['recentOnly', 'phoneOnly']) {
    for (const invalid of ['true', 1, null]) {
      assert.equal(claimNextLeadSchema.safeParse({ [field]: invalid }).success, false);
    }
  }
});

void test('email segments classify eligible leads and count all eight segments', () => {
  const fixtures = [
    lead({ employerKey: 'presentation', emails: ['presentation@examplecorp.ge'], work: work({ outcome: 'პრეზენტაცია უნდა' }) }),
    lead({ employerKey: 'interested', emails: ['interested@examplecorp.ge'], work: work({ outcome: 'დაინტერესდა' }) }),
    lead({ employerKey: 'no-answer', emails: ['no-answer@examplecorp.ge'], work: work({ outcome: 'არ უპასუხა' }) }),
    lead({ employerKey: 'new', emails: ['new@examplecorp.ge'] }),
    lead({ employerKey: 'pending', emails: ['pending@examplecorp.ge'], score: 55, segment: 'CV გაგზავნილი (JOBX)', phones: [], contactChannel: 'email_only', work: work({ assignedOperatorId: 'operator' }) }),
    lead({ employerKey: 'empty' }),
    lead({ employerKey: 'invalid', emails: ['bad-email', 'noreply@jobx.ge'] }),
  ];
  const result = buildCallEmailSegments(fixtures);
  assert.deepEqual(result.counts, {
    all_eligible: 5, hot_email: 1, warm_cv_email: 1, email_only: 1, presentation: 1, interested: 1, no_answer: 1, new_with_email: 1,
  });
  assert.deepEqual(result.bySegment.all_eligible.map((row) => row.employerKey).sort(),
    ['interested', 'new', 'no-answer', 'pending', 'presentation']);
  for (const [segment, key] of [
    ['hot_email', 'pending'], ['warm_cv_email', 'pending'], ['email_only', 'pending'],
    ['presentation', 'presentation'], ['interested', 'interested'],
    ['no_answer', 'no-answer'], ['new_with_email', 'new'],
  ] as const) {
    assert.deepEqual(result.bySegment[segment].map((row) => row.employerKey), [key]);
  }
  assert.equal(buildCallEmailSegments([
    lead({ emails: ['closed@examplecorp.ge'], activeJobsCount: 0 }),
  ]).counts.new_with_email, 0);
});

void test('email exports exclude DNC, rejected outcomes and all suppression identities', () => {
  const blockedWork: Partial<CallLeadWork>[] = [
    { doNotContact: true, outcome: 'პრეზენტაცია უნდა' },
    { outcome: 'უარი', doNotContact: false },
    { outcome: 'აღარ დავუკავშირდეთ', doNotContact: false },
  ];
  const fixtures = blockedWork.map((patch, index) => lead({
    employerKey: `blocked-${index}`, emails: [`blocked-${index}@examplecorp.ge`], work: work(patch),
  }));
  fixtures.push(
    lead({ employerKey: 'suppressed-key', emails: ['key@examplecorp.ge'], work: work({ outcome: 'პრეზენტაცია უნდა' }) }),
    lead({ employerKey: 'suppressed-email', emails: [' Blocked@ExampleCorp.ge '], work: work({ outcome: 'დაინტერესდა' }) }),
    lead({ employerKey: 'suppressed-name', company: ' Blocked Company ', emails: ['name@examplecorp.ge'], work: work({ outcome: 'არ უპასუხა' }) }),
    lead({ employerKey: 'eligible', emails: ['eligible@examplecorp.ge'] }),
  );
  const result = buildCallEmailSegments(fixtures, {
    suppressedKeys: new Set(['suppressed-key']),
    suppressedEmails: new Set(['blocked@examplecorp.ge']),
    suppressedNames: new Set(['blocked company']),
  });
  assert.deepEqual(result.bySegment.all_eligible.map((row) => row.employerKey), ['eligible']);
  assert.deepEqual(result.counts, {
    all_eligible: 1, hot_email: 0, warm_cv_email: 0, email_only: 0, presentation: 0, interested: 0, no_answer: 0, new_with_email: 1,
  });
  assert.equal(result.excludedDncOrRejected, 3);
  assert.equal(result.excludedSuppressed, 3);
});

void test('contact email takes precedence and shared addresses deduplicate across companies', () => {
  const scraped = lead({
    employerKey: 'scraped', company: 'A company', activeJobsCount: 20,
    emails: ['shared@examplecorp.ge'], work: work({ outcome: 'პრეზენტაცია უნდა' }),
  });
  const contacted = lead({
    employerKey: 'contacted', company: 'Z company', emails: ['other@examplecorp.ge'],
    work: work({ contactEmail: ' Shared@ExampleCorp.ge ', outcome: 'პრეზენტაცია უნდა', contactName: 'ნინო' }),
  });
  for (const fixtures of [[scraped, contacted], [contacted, scraped]]) {
    const result = buildCallEmailSegments(fixtures);
    for (const segment of ['all_eligible', 'presentation'] as const) {
      assert.equal(result.counts[segment], 1);
      assert.equal(result.bySegment[segment][0].email, 'shared@examplecorp.ge');
      assert.equal(result.bySegment[segment][0].employerKey, 'contacted');
      assert.equal(result.bySegment[segment][0].contactName, 'ნინო');
    }
  }
});

void test('email CSV has UTF-8 BOM, CRLF, source header and formula-safe cells', () => {
  const { bySegment } = buildCallEmailSegments([lead({
    company: '=CMD', emails: ['hr@examplecorp.ge'], sources: ['jobs', 'hr'], sourceLabels: ['jobs.ge', 'hr.ge'],
    work: work({ contactName: '+1', contactRole: '-2', nextStep: '@SUM', note: 'ტექსტი, "ციტატა"' }),
  })]);
  const csv = callEmailLeadsToCsv(bySegment.all_eligible);
  assert.equal(csv[0], '\uFEFF');
  assert.deepEqual([...Buffer.from(csv).subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.ok(csv.endsWith('\r\n'));
  assert.equal(csv.replaceAll('\r\n', '').includes('\n'), false);
  const [header, row, trailing] = csv.slice(1).split('\r\n');
  assert.deepEqual(header.split(','), ['ელფოსტა', 'განმთავსებელი', 'ტიპი', 'პრიორიტეტი', 'სეგმენტი', 'წყაროები', 'გამოქვეყნების თარიღი', 'აქტიური ვაკანსია', 'ნახვა (30დ)', 'გაგზავნილი CV', 'ტელეფონი', 'საკონტაქტო პირი', 'პოზიცია', 'ზარის შედეგი', 'შეთავაზება გაგზავნილია', 'შემდეგი ნაბიჯი', 'შენიშვნა']);
  assert.ok(!header.includes('იხდის'));
  for (const value of ['=CMD', '+1', '-2', '@SUM']) {
    assert.ok(row.split(',').includes(`'${value}`), value);
    assert.ok(!row.split(',').includes(value), value);
  }
  assert.ok(row.includes('"jobs.ge, hr.ge"'));
  assert.ok(row.includes('"ტექსტი, ""ციტატა"""'));
  assert.equal(trailing, '');
});

void test('phone-less leads stay in the full database but never enter the new call queue', () => {
  for (const contactChannel of ['email_only', 'none'] as const) {
    const item = lead({ phones: [], contactChannel, emails: contactChannel === 'email_only' ? ['hr@examplecorp.ge'] : [] });
    assert.equal(isLeadNewCallable(item), false);
    assert.equal(leadMatchesTab(item, 'new'), false);
    assert.equal(leadMatchesTab(item, 'all'), true);
  }
});

void test('email outreach alone does not count as call activity or pending work', () => {
  const emailWork = work({ emailOutreachSentAt: '2026-12-08T08:00:00Z', emailOutreachSentBy: 'ნინო', emailOutreachCount: 1 });
  assert.equal(hasCallActivity(emailWork), false);
  assert.equal(isLeadWorkPending(emailWork), false);
  assert.equal(leadMatchesTab(lead({ work: emailWork }), 'working'), false);
  assert.equal(isLeadNewCallable(lead({ work: emailWork })), true);
  assert.equal(leadMatchesTab(lead({ work: emailWork }), 'new'), true);
  for (const patch of [{ outcome: 'არ უპასუხა' as const }, { assignedOperatorId: 'op' }, { lastCallAt: '2026-12-08T08:00:00Z' }]) {
    assert.equal(hasCallActivity(work({ ...emailWork, ...patch })), true);
  }
});

void test('publication filters use Tbilisi midnight and inclusive seven calendar days', () => {
  const now = new Date('2026-12-08T20:30:00Z'); // December 9 in Tbilisi
  for (const [published, today, yesterday, last7d] of [
    ['2026-12-08T20:00:00Z', true, false, true],
    ['2026-12-08T19:59:59Z', false, true, true],
    ['2026-12-02T20:00:00Z', false, false, true],
    ['2026-12-02T19:59:59Z', false, false, false],
    ['2026-12-09T20:00:00Z', false, false, false],
  ] as const) {
    const item = lead({ latestPublishedAt: published });
    assert.equal(leadMatchesDateFilter(item, 'today', now), today);
    assert.equal(leadMatchesDateFilter(item, 'yesterday', now), yesterday);
    assert.equal(leadMatchesDateFilter(item, 'last7d', now), last7d);
    assert.equal(leadMatchesDateFilter(item, 'all', now), true);
  }
  assert.equal(leadMatchesDateFilter(lead(), 'today', now), false);
  assert.equal(leadMatchesDateFilter(lead(), 'all', now), true);
  assert.equal(leadMatchesDateFilter(lead({ latestDatePosted: '2026-12-09', latestPublishedAt: '2026-12-01T00:00:00Z' }), 'today', now), true);
});

void test('followup filters distinguish overdue, today and tomorrow in Tbilisi', () => {
  const now = new Date('2026-12-08T20:30:00Z');
  for (const [followupAt, overdue, today, tomorrow] of [
    ['2026-12-08T19:59:59Z', true, false, false],
    ['2026-12-08T20:29:59Z', true, true, false],
    ['2026-12-08T20:30:00Z', false, true, false],
    ['2026-12-09T20:00:00Z', false, false, true],
    ['2026-12-10T20:00:00Z', false, false, false],
  ] as const) {
    const item = work({ followupAt });
    assert.equal(leadMatchesFollowupFilter(item, 'overdue', now), overdue);
    assert.equal(leadMatchesFollowupFilter(item, 'today', now), today);
    assert.equal(leadMatchesFollowupFilter(item, 'tomorrow', now), tomorrow);
    assert.equal(isFollowupDueTomorrow(item, now), tomorrow);
    assert.equal(leadMatchesFollowupFilter(item, 'all', now), true);
  }
  for (const item of [null, work(), work({ status: 'closed', followupAt: '2026-12-09T20:00:00Z' })]) {
    for (const filter of ['all', 'overdue', 'today', 'tomorrow'] as const)
      assert.equal(leadMatchesFollowupFilter(item, filter, now), false);
    assert.equal(isFollowupDueTomorrow(item, now), false);
  }
});

void test('sales presets and tiers do not depend on call outcomes', () => {
  const sme = lead({ activeJobsCount: 2, score: 55 });
  assert.equal(leadMatchesPreset(sme, 'quick_sme'), true);
  for (const patch of [{ activeJobsCount: 1 }, { activeJobsCount: 16 }, { score: 54 }, { entityType: 'individual' as const }, { phones: ['0322123456'] }])
    assert.equal(leadMatchesPreset({ ...sme, ...patch }, 'quick_sme'), false);
  assert.equal(leadMatchesPreset({ ...sme, activeJobsCount: 15 }, 'quick_sme'), true);
  for (const segment of ['არსებული კლიენტი', 'თბილი ლიდი (JOBX)', 'CV გაგზავნილი (JOBX)'] as const)
    assert.equal(leadMatchesPreset(lead({ segment }), 'warm_cv'), true);
  assert.equal(leadMatchesPreset(sme, 'warm_cv'), false);
  assert.equal(leadMatchesPreset(lead({ score: 69 }), 'hot'), false);
  assert.equal(leadMatchesPreset(lead({ score: 70 }), 'hot'), true);
  assert.equal(leadMatchesPreset(lead(), 'all'), true);
  for (const tier of ['A — ცხელი', 'B — მაღალი', 'C — საშუალო', 'D — დაბალი'] as const) {
    assert.equal(leadMatchesTier(lead({ tier }), tier), true);
    assert.equal(leadMatchesTier(lead({ tier }), tier[0]), true);
    assert.equal(leadMatchesTier(lead({ tier }), 'all'), true);
    assert.equal(leadMatchesTier(lead({ tier }), tier[0] === 'A' ? 'B' : 'A'), false);
  }
});

void test('duplicate phone warnings carry the other company call history and DNC', () => {
  const lastCallAt = '2026-12-08T08:00:00Z';
  const result = computePhoneDuplicates([
    lead(), lead({ employerKey: 'other', company: 'სხვა', work: work({ outcome: 'აღარ დავუკავშირდეთ', assignedActorLabel: 'ნინო', lastCallAt, doNotContact: true }) }),
  ]);
  assert.deepEqual(result.get('test-company'), [{ employerKey: 'other', company: 'სხვა', match: 'phone', phone: '555112233', outcome: 'აღარ დავუკავშირდეთ', assignedActorLabel: 'ნინო', assignedOperatorId: null, assignedIsAdmin: false, calledBy: '', note: '', lastCallAt, doNotContact: true }]);
  assert.equal(result.get('other')?.[0].outcome, null);
  assert.equal(result.get('other')?.[0].doNotContact, false);
});

void test('a shared e-mail is shown with who called and what was said; a phone match is listed once', () => {
  const lastCallAt = '2026-12-08T08:00:00Z';
  const events = [{ id: '1', employerKey: 'other', actorType: 'operator' as const, actorOperatorId: null, actorName: 'ანა', eventType: 'outcome_saved' as const, outcome: 'უარი' as const, rejectionReason: 'ძვირია', followupAt: null, nextStep: '', note: 'ძვირია', meta: {}, createdAt: lastCallAt }];
  const byMail = computePhoneDuplicates([
    lead({ phones: ['599000001'], emails: ['hr@shared.ge'] }),
    lead({ employerKey: 'other', company: 'სხვა', phones: ['599000002'], emails: ['HR@shared.ge'], events, work: work({ outcome: 'უარი', note: 'ძვირია', lastCallAt }) }),
  ]).get('test-company')!;
  assert.equal(byMail.length, 1);
  assert.deepEqual([byMail[0].match, byMail[0].phone, byMail[0].calledBy, byMail[0].note], ['email', '', 'ანა', 'ძვირია']);
  const both = computePhoneDuplicates([
    lead({ emails: ['hr@shared.ge'] }), lead({ employerKey: 'other', emails: ['hr@shared.ge'] }),
  ]).get('test-company')!;
  assert.deepEqual(both.map(d => d.match), ['phone']);
});

void test('self-posted, stuck and just posted companies are called first, the rest by newest vacancy', () => {
  const now = new Date('2026-12-08T22:00:00Z'); // 9 December in Tbilisi
  const order = callFirst([
    lead({ employerKey: 'old', latestDatePosted: '2026-11-20' }),
    lead({ employerKey: 'week', latestDatePosted: '2026-12-05' }),
    lead({ employerKey: 'yesterday', latestDatePosted: '2026-12-08' }),
    lead({ employerKey: 'today', latestDatePosted: '2026-12-09' }),
    lead({ employerKey: 'invoice', latestDatePosted: '2026-11-01', unpaidInvoice: 'vip' }),
    lead({ employerKey: 'account', latestDatePosted: '2026-11-02', accountUnverified: true }),
    lead({ employerKey: 'self', latestDatePosted: '2026-11-03', directSubmissionsCount: 1 }),
  ], now);
  assert.deepEqual(order.map(l => l.employerKey), ['self', 'account', 'invoice', 'today', 'yesterday', 'week', 'old']);
  assert.deepEqual(order.map(l => leadImportance(l, now)), ['self_posted', 'waiting', 'waiting', 'just_posted', 'just_posted', null, null]);
});

void test('email source, date, entity, tier and sent-status filters compose', () => {
  const fixtures = [
    lead({ employerKey: 'sent', emails: ['sent@examplecorp.ge'], sources: ['jobs'], sourceLabels: ['jobs.ge'], latestDatePosted: '2026-12-09', tier: 'A — ცხელი', work: work({ emailOutreachSentAt: '2026-12-08T21:00:00Z' }) }),
    lead({ employerKey: 'unsent', emails: ['unsent@examplecorp.ge'], sources: ['joob'], latestDatePosted: '2026-12-08', entityType: 'unknown' }),
  ];
  const options = { now: new Date('2026-12-08T22:00:00Z') };
  for (const filter of [{ source: 'jobs' }, { source: 'jobs.ge' }, { dateFilter: 'today' as const }, { entityType: 'company' as const }, { tier: 'A' as const }, { emailStatus: 'sent' as const }])
    assert.deepEqual(buildCallEmailSegments(fixtures, { ...options, ...filter }).bySegment.all_eligible.map((r) => r.employerKey), ['sent']);
  for (const filter of [{ source: 'joob' }, { dateFilter: 'yesterday' as const }, { entityType: 'unknown' as const }, { emailStatus: 'unsent' as const }])
    assert.deepEqual(buildCallEmailSegments(fixtures, { ...options, ...filter }).bySegment.all_eligible.map((r) => r.employerKey), ['unsent']);
  assert.equal(buildCallEmailSegments(fixtures, { ...options, emailStatus: 'all' }).counts.all_eligible, 2);
  assert.equal(buildCallEmailSegments(fixtures, { ...options, source: 'jobs', emailStatus: 'unsent' }).counts.all_eligible, 0);
});

void test('email query schema defaults, trims and limits query length', () => {
  assert.equal(callEmailFiltersSchema.parse({}).q, '');
  assert.equal(callEmailFiltersSchema.parse({ q: '  კომპანია  ' }).q, 'კომპანია');
  assert.equal(callEmailFiltersSchema.parse({ q: ' '.repeat(5) }).q, '');
  assert.equal(callEmailFiltersSchema.parse({ q: 'x'.repeat(200) }).q.length, 200);
  for (const q of ['x'.repeat(201), null, 123]) {
    assert.equal(callEmailFiltersSchema.safeParse({ q }).success, false);
  }
});

void test('email query matches company, email, contact name, role and phone', () => {
  const row = { company: 'ქართული კომპანია', email: 'HR@ExampleCorp.ge', contactName: 'ნინო ბერიძე', contactRole: 'მენეჯერი', phone: '+995 555 123456' };
  for (const query of ['', '   ', ' ქართული ', 'hr@examplecorp.GE', 'ნინო', 'მენეჯერი', '555 123456', '555-12-34-56', '+995555123456', '0555123456', '123']) {
    assert.equal(emailRowMatchesQuery(row, query), true, query);
  }
  assert.equal(emailRowMatchesQuery(row, 'არარსებული'), false);
  assert.equal(emailRowMatchesQuery(row, '555999'), false);
});

void test('email query filters each deduplicated segment exactly like client rows and CSV', () => {
  const fixtures = [
    lead({ employerKey: 'winner', company: 'ქართული კომპანია', score: 55, segment: 'CV გაგზავნილი (JOBX)', phones: [], work: work({ contactEmail: 'shared@examplecorp.ge', contactName: 'ნინო', contactRole: 'მენეჯერი', extraPhone: '555123456', outcome: 'პრეზენტაცია უნდა' }) }),
    lead({ employerKey: 'duplicate', company: 'დუბლიკატისსახელი', emails: ['shared@examplecorp.ge'], score: 55, segment: 'CV გაგზავნილი (JOBX)', phones: [], work: work({ contactName: 'დუბლიკატისკონტაქტი', outcome: 'პრეზენტაცია უნდა' }) }),
    lead({ employerKey: 'other', company: 'სხვა კომპანია', emails: ['other@examplecorp.ge'] }),
    lead({ employerKey: 'interested', emails: ['interested@examplecorp.ge'], work: work({ outcome: 'დაინტერესდა' }) }),
    lead({ employerKey: 'no-answer', emails: ['no-answer@examplecorp.ge'], work: work({ outcome: 'არ უპასუხა' }) }),
  ];
  for (const leads of [fixtures, [...fixtures].reverse()]) {
    const original = buildCallEmailSegments(leads);
    for (const q of ['', '   ', 'ქართული', ' SHARED@ExampleCorp.ge ', 'ნინო', 'მენეჯერი', '555123456', 'დუბლიკატისსახელი', 'დუბლიკატისკონტაქტი', 'არარსებული']) {
      const filtered = buildCallEmailSegments(leads, { q });
      for (const segment of CALL_EMAIL_SEGMENTS) {
        const expected = original.bySegment[segment].filter(row => emailRowMatchesQuery(row, q));
        assert.deepEqual(filtered.bySegment[segment], expected, `${segment}: ${q}`);
        assert.equal(filtered.counts[segment], expected.length);
      }
    }
    assert.equal(buildCallEmailSegments(leads, { q: 'დუბლიკატისსახელი' }).counts.all_eligible, 0);
    const csv = callEmailLeadsToCsv(buildCallEmailSegments(leads, { q: 'ქართული' }).bySegment.all_eligible);
    assert.equal(csv[0], '\uFEFF');
    assert.equal(csv.split('\r\n').length, 3);
    assert.ok(csv.includes('shared@examplecorp.ge'));
    assert.ok(csv.includes('ქართული კომპანია'));
    assert.ok(!csv.includes('other@examplecorp.ge'));
    assert.ok(!csv.includes('დუბლიკატისსახელი'));
    assert.equal(callEmailLeadsToCsv(buildCallEmailSegments(leads, { q: 'არარსებული' }).bySegment.all_eligible).split('\r\n').length, 2);
  }
});
