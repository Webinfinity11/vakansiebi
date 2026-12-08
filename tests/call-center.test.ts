import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CALL_OUTCOMES,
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
  leadMatchesTab,
  callUsernameSchema,
  callLoginSchema,
  saveCallWorkSchema,
  type CallLeadWork,
  type CallLeadItem,
} from '../lib/call-center';
const work = (patch: Partial<CallLeadWork> = {}): CallLeadWork => ({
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
  paidBoardNames: [],
  cities: [],
  hasCompanyAccount: false,
  directSubmissionsCount: 0,
  phones: [],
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
    recentOnly: false,
    phoneOnly: false,
  });
  for (const recentOnly of [false, true]) {
    for (const phoneOnly of [false, true]) {
      assert.deepEqual(claimNextLeadSchema.parse({ recentOnly, phoneOnly }), {
        recentOnly,
        phoneOnly,
      });
    }
  }
  for (const field of ['recentOnly', 'phoneOnly']) {
    for (const invalid of ['true', 1, null]) {
      assert.equal(claimNextLeadSchema.safeParse({ [field]: invalid }).success, false);
    }
  }
});

void test('email segments classify eligible leads and count all five segments', () => {
  const fixtures = [
    lead({ employerKey: 'presentation', emails: ['presentation@examplecorp.ge'], work: work({ outcome: 'პრეზენტაცია უნდა' }) }),
    lead({ employerKey: 'interested', emails: ['interested@examplecorp.ge'], work: work({ outcome: 'დაინტერესდა' }) }),
    lead({ employerKey: 'no-answer', emails: ['no-answer@examplecorp.ge'], work: work({ outcome: 'არ უპასუხა' }) }),
    lead({ employerKey: 'new', emails: ['new@examplecorp.ge'] }),
    lead({ employerKey: 'pending', emails: ['pending@examplecorp.ge'], work: work() }),
    lead({ employerKey: 'empty' }),
    lead({ employerKey: 'invalid', emails: ['bad-email', 'noreply@jobx.ge'] }),
  ];
  const result = buildCallEmailSegments(fixtures);
  assert.deepEqual(result.counts, {
    all_eligible: 5, presentation: 1, interested: 1, no_answer: 1, new_with_email: 1,
  });
  assert.deepEqual(result.bySegment.all_eligible.map((row) => row.employerKey).sort(),
    ['interested', 'new', 'no-answer', 'pending', 'presentation']);
  for (const [segment, key] of [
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
    all_eligible: 1, presentation: 0, interested: 0, no_answer: 0, new_with_email: 1,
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
    company: '=CMD', emails: ['hr@examplecorp.ge'], sources: ['jobs.ge', 'hr.ge'],
    work: work({ contactName: '+1', contactRole: '-2', nextStep: '@SUM', note: 'ტექსტი, "ციტატა"' }),
  })]);
  const csv = callEmailLeadsToCsv(bySegment.all_eligible);
  assert.equal(csv[0], '\uFEFF');
  assert.deepEqual([...Buffer.from(csv).subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.ok(csv.endsWith('\r\n'));
  assert.equal(csv.replaceAll('\r\n', '').includes('\n'), false);
  const [header, row, trailing] = csv.slice(1).split('\r\n');
  assert.ok(header.split(',').includes('წყაროები'));
  assert.ok(!header.includes('იხდის'));
  for (const value of ['=CMD', '+1', '-2', '@SUM']) {
    assert.ok(row.split(',').includes(`'${value}`), value);
    assert.ok(!row.split(',').includes(value), value);
  }
  assert.ok(row.includes('"jobs.ge, hr.ge"'));
  assert.ok(row.includes('"ტექსტი, ""ციტატა"""'));
  assert.equal(trailing, '');
});
