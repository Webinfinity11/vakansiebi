import type { PaidPlacement } from './placement';
import { z } from 'zod';
import {
  type SalesLeadSegment,
  type SalesLeadTier,
  isUsableLeadEmail,
} from './sales-leads';

export const CALL_ENTITY_TYPES = ['company', 'individual', 'unknown'] as const;
export type CallLeadEntityType = (typeof CALL_ENTITY_TYPES)[number];
export const CALL_CONTACT_CHANNELS = [
  'phone_and_email',
  'phone_only',
  'email_only',
  'none',
] as const;
export type CallLeadContactChannel = (typeof CALL_CONTACT_CHANNELS)[number];
export const CALL_DATE_FILTERS = [
  'all',
  'today',
  'yesterday',
  'last7d',
] as const;
export type CallDateFilter = (typeof CALL_DATE_FILTERS)[number];
export const CALL_FOLLOWUP_FILTERS = [
  'all',
  'overdue',
  'today',
  'tomorrow',
] as const;
export type CallFollowupFilter = (typeof CALL_FOLLOWUP_FILTERS)[number];
export const CALL_QUEUE_PRESETS = [
  'all',
  'quick_sme',
  'warm_cv',
  'hot',
] as const;
export type CallQueuePreset = (typeof CALL_QUEUE_PRESETS)[number];
export const CALL_EMAIL_STATUS_FILTERS = ['all', 'unsent', 'sent'] as const;
export type CallEmailStatusFilter = (typeof CALL_EMAIL_STATUS_FILTERS)[number];

export const CALL_OUTCOMES = [
  'არ უპასუხა',
  'გადასარეკია',
  'დაინტერესდა',
  'პრეზენტაცია უნდა',
  'შეკვეთა / დათანხმდა',
  'უარი',
  'არასწორი ნომერი',
  'აღარ დავუკავშირდეთ',
] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];
export const CLOSED_OUTCOMES = new Set<CallOutcome>([
  'შეკვეთა / დათანხმდა',
  'უარი',
  'არასწორი ნომერი',
  'აღარ დავუკავშირდეთ',
]);
export const CALL_REJECTION_REASONS = [
  'ძვირია',
  'ახლა არ ეძებენ',
  'უკვე იპოვეს კადრი',
  'სხვა საიტს იყენებენ',
  'სხვა მიზეზი',
] as const;
export type CallRejectionReason = (typeof CALL_REJECTION_REASONS)[number];
export const CALL_TABS = ['new', 'working', 'today', 'all'] as const;
export type CallTab = (typeof CALL_TABS)[number];
export const CALL_OPERATOR_ROLES = ['operator', 'supervisor'] as const;
export type CallOperatorRole = (typeof CALL_OPERATOR_ROLES)[number];
export type CallActor = {
  id: string | null;
  username: string;
  displayName: string;
  role: CallOperatorRole | 'admin';
  mustChangePassword: boolean;
};
export type CallOperatorSummary = {
  id: string;
  displayName: string;
  role: CallOperatorRole;
  enabled: boolean;
};
export type CallOperatorPublic = CallOperatorSummary & {
  username: string;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  version: number;
  createdAt: string;
};
export type CallLeadVacancy = {
  id: string;
  title: string;
  datePosted: string;
  publishedAt: string | null;
  deadline: string;
  city: string;
  source: string;
  url: string;
  active: boolean;
};
export type CallLeadEvent = {
  id: string;
  employerKey: string;
  actorType: 'operator' | 'admin' | 'system';
  actorOperatorId: string | null;
  actorName: string;
  eventType:
    | 'claimed'
    | 'reassigned'
    | 'released'
    | 'outcome_saved'
    | 'note_updated'
    | 'urgent_toggled'
    | 'dnc_toggled'
    | 'email_outreach_marked';
  outcome: CallOutcome | null;
  rejectionReason: string;
  followupAt: string | null;
  nextStep: string;
  note: string;
  meta: Record<string, unknown>;
  createdAt: string;
};
export type CallLeadWork = {
  emailOutreachSentAt: string | null;
  emailOutreachSentBy: string;
  emailOutreachCount: number;
  attemptCount: number;
  noAnswerCount: number;
  contactName: string;
  contactRole: string;
  contactEmail: string;
  extraPhone: string;
  employerKey: string;
  assignedOperatorId: string | null;
  assignedActorLabel: string;
  assignedIsAdmin: boolean;
  claimedAt: string | null;
  status: 'in_progress' | 'closed';
  outcome: CallOutcome | null;
  rejectionReason: string;
  nextStep: string;
  followupAt: string | null;
  note: string;
  isUrgent: boolean;
  doNotContact: boolean;
  lastCallAt: string | null;
  version: number;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
};
export type CallLeadPriorityKind =
  | 'overdue'
  | 'due_today'
  | 'urgent_marked'
  | 'deadline_soon'
  | 'cv_traction'
  | 'recent'
  | 'active'
  | 'closed_vacancies';
/** Another record of what looks like the same employer. Shown to the operator; it never blocks a call. */
export type CallLeadDuplicate = {
  match: 'phone' | 'email';
  /** Who saved the last call result there, and what was written down. */
  calledBy: string;
  note: string;
  outcome: CallOutcome | null;
  assignedActorLabel: string;
  /** Who holds it, so the page can say "you" instead of the holder's name. */
  assignedOperatorId?: string | null;
  assignedIsAdmin?: boolean;
  lastCallAt: string | null;
  doNotContact: boolean;
  employerKey: string;
  company: string;
  phone: string;
};
export type CallLeadItem = {
  entityType: CallLeadEntityType;
  contactChannel: CallLeadContactChannel;
  score: number;
  tier: SalesLeadTier;
  segment: SalesLeadSegment;
  views30d: number;
  actions30d: number;
  paidInvoices: number;
  categories: string[];
  sourceLabels: string[];
  duplicatePhoneContacted: boolean;
  paidBoardNames: string[];
  cities: string[];
  hasCompanyAccount: boolean;
  accountUnverified?: boolean;
  unpaidInvoice?: PaidPlacement | null;
  mainVacancy?: string;
  directSubmissionsCount: number;
  employerKey: string;
  company: string;
  phones: string[];
  emails: string[];
  sources: string[];
  vacancies: CallLeadVacancy[];
  vacanciesLoaded?: boolean;
  vacancySearchText?: string;
  activeJobsCount: number;
  totalJobsCount: number;
  sentCvs: number;
  latestDatePosted: string | null;
  latestPublishedAt: string | null;
  nearestDeadline: string | null;
  isRecent: boolean;
  priorityKind: CallLeadPriorityKind;
  priorityLabel: string;
  isUrgent: boolean;
  duplicatePhoneCompanies: CallLeadDuplicate[];
  work: CallLeadWork | null;
  events: CallLeadEvent[];
};
/** Employers whose vacancies have all ended; their contacts stay in the directory. */
export type PastEmployer = {
  employerKey: string;
  company: string;
  phones: string[];
  emails: string[];
  cities: string[];
  sourceLabels: string[];
  lastTitle: string;
  lastPosted: string;
};
export type PastEmployersResponse = {
  total: number;
  page: number;
  /** Every past employer, whatever is searched or filtered. */
  all: number;
  sources: { id: string; label: string; count: number }[];
  rows: PastEmployer[];
};
export type CallQueueSettings = {
  defaultRecentDays: number;
  requirePhoneForNew: boolean;
  callScriptHint: string;
  version: number;
  updatedAt: string;
};
export type CallQueueResponse = {
  actor: CallActor;
  leads: CallLeadItem[];
  counts: {
    new: number;
    working: number;
    today: number;
    all: number;
    mine: number;
    overdue: number;
    tomorrow: number;
    callbacks: number;
    withPhone: number;
    emailOnly: number;
    noContact: number;
    emailsEligible: number;
    emailsUnsent: number;
    companies: number;
    individuals: number;
    unknownEntity: number;
  };
  operators: CallOperatorSummary[];
  settings: CallQueueSettings;
  /** The signed-in person's own calls today. */
  today: { calls: number; answered: number; interested: number; won: number };
  generatedAt: string;
};
export type AdminCallsOverviewResponse = {
  stats: CallQueueResponse['counts'] & {
    callsToday: number;
    answeredToday: number;
    interestedToday: number;
    closed: number;
    won: number;
    operators: number;
  };
  operatorStats: Array<
    CallOperatorSummary & {
      assigned: number;
      callsToday: number;
      answeredToday: number;
      interestedToday: number;
      wonToday: number;
      callbacksDue: number;
      lastActivityAt: string | null;
    }
  >;
  operators: CallOperatorPublic[];
  leads: CallLeadItem[];
  sourceLabels: string[];
  settings: CallQueueSettings;
  generatedAt: string;
};

export const callUsernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9._-]*$/);
export const callPasswordSchema = z.string().min(8).max(128);
export const callDisplayNameSchema = z.string().trim().min(2).max(80);
export const callLoginSchema = z.object({
  // Any text may be tried here: a name that cannot exist gets the same answer as a wrong password.
  username: z.string().trim().toLowerCase().min(1).max(64),
  password: z.string().min(1).max(128),
});
export const callChangePasswordSchema = z.object({
  currentPassword: z.string().max(128).default(''),
  nextPassword: callPasswordSchema,
});
const expectedVersion = z.number().int().min(0);
export const claimCallLeadSchema = z.object({
  expectedVersion,
  force: z.boolean().default(false),
});
export const claimNextLeadSchema = z.object({
  /** Companies the operator already skipped in this session. */
  skip: z.array(z.string().min(1).max(500)).max(200).default([]),
  recentOnly: z.boolean().default(false),
  phoneOnly: z.boolean().default(true),
  dateFilter: z.enum(CALL_DATE_FILTERS).default('all'),
  source: z.string().trim().max(100).default('all'),
  entityType: z.enum(['all', ...CALL_ENTITY_TYPES]).default('all'),
  preset: z.enum(CALL_QUEUE_PRESETS).default('all'),
  tier: z
    .enum([
      'all',
      'A',
      'B',
      'C',
      'D',
      'A — ცხელი',
      'B — მაღალი',
      'C — საშუალო',
      'D — დაბალი',
    ])
    .default('all'),
});
export const markEmailOutreachSchema = z.object({
  employerKeys: z.array(z.string().min(1).max(500)).min(1).max(500),
  sent: z.boolean().default(true),
  note: z.string().trim().max(1000).optional(),
});
// Explicitly distinguish an empty follow-up from an invalid date.
const followupAt = z
  .union([
    z.literal(''),
    z.null(),
    z.string().refine((v) => tbilisiLocalInputToIso(v) !== null),
  ])
  .transform((v) => (v ? tbilisiLocalInputToIso(v) : null));
export const saveCallWorkSchema = z.object({
  rejectionReason: z.string().trim().max(120).optional(),
  contactName: z.string().trim().max(120).optional(),
  contactRole: z.string().trim().max(120).optional(),
  contactEmail: z.string().trim().max(254).optional(),
  extraPhone: z.string().trim().max(40).optional(),
  expectedVersion,
  outcome: z.enum(CALL_OUTCOMES).nullable().optional(),
  nextStep: z.string().trim().max(2000).optional(),
  followupAt: followupAt.optional(),
  note: z.string().trim().max(10000).optional(),
  isUrgent: z.boolean().optional(),
  doNotContact: z.boolean().optional(),
  /** The promised step was carried out: the history names the step. */
  done: z.boolean().optional(),
  // Fixes the last saved result; it is not counted as another call.
  correction: z.boolean().optional(),
});
export const adminCreateOperatorSchema = z.object({
  username: callUsernameSchema,
  displayName: callDisplayNameSchema,
  role: z.enum(CALL_OPERATOR_ROLES).default('operator'),
});
export const adminUpdateOperatorSchema = z.object({
  id: z.uuid(),
  displayName: callDisplayNameSchema,
  role: z.enum(CALL_OPERATOR_ROLES),
  enabled: z.boolean(),
  expectedVersion,
});
export const adminResetPasswordSchema = z.object({
  id: z.uuid(),
  expectedVersion,
});
export const adminReassignLeadSchema = z.object({
  employerKey: z.string().min(1).max(500),
  operatorId: z.uuid().nullable(),
  expectedVersion,
  note: z.string().trim().max(10000).optional(),
});
export const adminUpdateSettingsSchema = z.object({
  defaultRecentDays: z.number().int().min(1).max(90),
  requirePhoneForNew: z.boolean(),
  callScriptHint: z.string().trim().max(10000),
  expectedVersion,
});

export const CALL_ACTIVITY_KINDS = [
  'all',
  'calls',
  'taken',
  'emails',
  'notes',
] as const;
export type CallActivityKind = (typeof CALL_ACTIVITY_KINDS)[number];
export const CALL_ACTIVITY_PAGE = 50;
export const callActivityFiltersSchema = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    operator: z.union([z.enum(['all', 'admin']), z.uuid()]).default('all'),
    outcome: z
      .enum(['all', 'answered', 'interested', ...CALL_OUTCOMES])
      .default('all'),
    kind: z.enum(CALL_ACTIVITY_KINDS).default('all'),
    page: z.coerce.number().int().min(0).max(10000).default(0),
  })
  .refine(({ from, to }) => from <= to, {
    message: 'საწყისი თარიღი საბოლოოზე გვიანია.',
    path: ['from'],
  });
/** The results a filter stands for: the same groups the team's figures count. */
export function activityOutcomes(
  outcome: CallActivityFilters['outcome'],
): readonly CallOutcome[] {
  if (outcome === 'all') return CALL_OUTCOMES;
  if (outcome === 'answered')
    return CALL_OUTCOMES.filter(
      (item) => item !== 'არ უპასუხა' && item !== 'არასწორი ნომერი',
    );
  if (outcome === 'interested') return ['დაინტერესდა', 'პრეზენტაცია უნდა'];
  return [outcome];
}
export const countOutcomes = (
  outcomes: Partial<Record<CallOutcome, number>>,
  outcome: CallActivityFilters['outcome'],
) =>
  activityOutcomes(outcome).reduce((sum, item) => sum + (outcomes[item] ?? 0), 0);
export type CallActivityFilters = z.infer<typeof callActivityFiltersSchema>;
/** One action in the history. A corrected call carries the corrected result. */
export type CallActivityEvent = CallLeadEvent & {
  company: string;
  firstOutcome: CallOutcome | null;
};
export type CallActivityPerson = {
  /** The operator's id, or "admin". */
  id: string;
  name: string;
  /** Calls by their final result. */
  outcomes: Partial<Record<CallOutcome, number>>;
  /** Different companies called. */
  companies: number;
  actions: number;
  lastAt: string;
};
export type CallActivityResponse = {
  filters: CallActivityFilters;
  people: CallActivityPerson[];
  events: CallActivityEvent[];
  total: number;
};

// Made once: creating a formatter is slow, and the list asks for the day thousands of times.
const tbilisiTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Tbilisi',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const timeParts = (date: Date) =>
  Object.fromEntries(
    tbilisiTime.formatToParts(date).map((p) => [p.type, p.value]),
  );
export function tbilisiDateString(now = new Date()): string {
  const p = timeParts(now);
  return `${p.year}-${p.month}-${p.day}`;
}
export function offsetTbilisiDate(days: number, now = new Date()): string {
  return new Date(
    Date.parse(tbilisiDateString(now) + 'T00:00:00Z') + days * 86400000,
  )
    .toISOString()
    .slice(0, 10);
}
export function suggestNoAnswerFollowup(now = new Date()): string {
  return Number(timeParts(now).hour) < 15
    ? isoToTbilisiLocalInput(
        new Date(now.getTime() + 3 * 3600000).toISOString(),
      )
    : offsetTbilisiDate(1, now) + 'T10:00';
}
export function daysBetweenYmd(fromYmd: string, toYmd: string): number {
  return Math.round(
    (Date.parse(toYmd + 'T00:00:00Z') - Date.parse(fromYmd + 'T00:00:00Z')) /
      86400000,
  );
}
export function tbilisiLocalInputToIso(input: string): string | null {
  const local = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input);
  if (
    !local &&
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      input,
    )
  )
    return null;
  const date = new Date(local ? input + ':00+04:00' : input);
  if (!Number.isFinite(date.getTime())) return null;
  if (local && isoToTbilisiLocalInput(date.toISOString()) !== input)
    return null;
  return date.toISOString();
}
export function isoToTbilisiLocalInput(iso: string | null): string {
  if (!iso || !Number.isFinite(Date.parse(iso))) return '';
  const p = timeParts(new Date(iso));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export function normalizePhoneKey(phone: string): string {
  return phone.replace(/\D/g, '').replace(/^995/, '').replace(/^0/, '');
}
/** The digits of a typed number: a whole one in any format, or a few of its digits as they are. */
export function phoneQuery(query: string): string {
  if (/\p{L}|@/u.test(query)) return '';
  const digits = query.replace(/\D/g, '');
  return digits.length > 8 ? normalizePhoneKey(digits) : digits;
}
export function hasCallActivity(work: CallLeadWork | null): boolean {
  return (
    !!work &&
    (!!work.assignedOperatorId ||
      !!work.assignedIsAdmin ||
      !!work.outcome ||
      !!work.lastCallAt ||
      !!work.followupAt ||
      !!work.note ||
      !!work.nextStep ||
      work.isUrgent ||
      work.doNotContact ||
      work.status === 'closed')
  );
}
/** The owner of this number asked, on another company's record, not to be called again. */
export function isPhoneBlocked(lead: CallLeadItem, phone: string): boolean {
  const key = normalizePhoneKey(phone);
  return lead.duplicatePhoneCompanies.some(
    (other) => other.match === 'phone' && other.doNotContact && other.phone === key,
  );
}
export function isLeadNewCallable(lead: CallLeadItem): boolean {
  return (
    lead.activeJobsCount > 0 &&
    lead.phones.some((phone) => !isPhoneBlocked(lead, phone)) &&
    !hasCallActivity(lead.work)
  );
}
export function isLeadWorkPending(work: CallLeadWork | null): boolean {
  return (
    !!work &&
    work.status === 'in_progress' &&
    !CLOSED_OUTCOMES.has(work.outcome as CallOutcome) &&
    hasCallActivity(work)
  );
}
export function isFollowupOverdue(
  work: CallLeadWork | null,
  now = new Date(),
): boolean {
  return (
    isLeadWorkPending(work) &&
    !!work?.followupAt &&
    Date.parse(work.followupAt) < now.getTime()
  );
}
export function isFollowupDueToday(
  work: CallLeadWork | null,
  now = new Date(),
): boolean {
  return (
    isLeadWorkPending(work) &&
    !!work?.followupAt &&
    tbilisiDateString(new Date(work.followupAt)) <= tbilisiDateString(now)
  );
}
export function computeLeadPriority({
  work,
  activeJobsCount,
  nearestDeadline,
  sentCvs,
  isRecent,
  recentDays,
  now = new Date(),
}: {
  work: CallLeadWork | null;
  activeJobsCount: number;
  nearestDeadline: string | null;
  sentCvs: number;
  isRecent: boolean;
  recentDays: number;
  now?: Date;
}): { kind: CallLeadPriorityKind; label: string; isUrgent: boolean } {
  if (isFollowupOverdue(work, now))
    return { kind: 'overdue', label: 'გადაცილებული გადარეკვა', isUrgent: true };
  if (isFollowupDueToday(work, now))
    return { kind: 'due_today', label: 'დღეს გადასარეკია', isUrgent: true };
  if (work?.isUrgent)
    return { kind: 'urgent_marked', label: 'სასწრაფო', isUrgent: true };
  const days = nearestDeadline
    ? daysBetweenYmd(tbilisiDateString(now), nearestDeadline)
    : Infinity;
  if (activeJobsCount > 0 && days >= 0 && days <= 3)
    return {
      kind: 'deadline_soon',
      label: 'ვადა მალე იწურება',
      isUrgent: true,
    };
  if (!activeJobsCount)
    return {
      kind: 'closed_vacancies',
      label: 'აქტიური ვაკანსიის გარეშე',
      isUrgent: false,
    };
  if (sentCvs > 0)
    return {
      kind: 'cv_traction',
      label: 'რეზიუმეები გაგზავნილია',
      isUrgent: false,
    };
  if (isRecent)
    return {
      kind: 'recent',
      label: `ბოლო ${recentDays} დღის განცხადება`,
      isUrgent: false,
    };
  return { kind: 'active', label: 'აქტიური ვაკანსია', isUrgent: false };
}
/** Records sharing a phone number or an e-mail, the already called ones first. */
export function computePhoneDuplicates(
  leads: Array<{
    employerKey: string;
    company: string;
    phones: string[];
    emails?: string[];
    work?: CallLeadWork | null;
    events?: CallLeadEvent[];
  }>,
): Map<string, CallLeadDuplicate[]> {
  const contactsOf = (lead: (typeof leads)[number]) => [
    ...new Set([
      ...lead.phones
        .map(normalizePhoneKey)
        .filter(Boolean)
        .map((phone) => 'phone:' + phone),
      ...(lead.emails ?? []).map((email) => 'email:' + email.toLowerCase()),
    ]),
  ];
  const byContact = new Map<string, CallLeadDuplicate[]>(),
    result = new Map<string, CallLeadDuplicate[]>();
  for (const lead of leads) {
    const last = lead.work?.lastCallAt
      ? lead.events?.find((event) => event.eventType === 'outcome_saved')
      : undefined;
    for (const contact of contactsOf(lead)) {
      const entries = byContact.get(contact) ?? [];
      entries.push({
        employerKey: lead.employerKey,
        company: lead.company,
        match: contact.startsWith('phone:') ? 'phone' : 'email',
        phone: contact.startsWith('phone:') ? contact.slice(6) : '',
        outcome: lead.work?.outcome ?? null,
        assignedActorLabel: lead.work?.assignedActorLabel ?? '',
        assignedOperatorId: lead.work?.assignedOperatorId ?? null,
        assignedIsAdmin: lead.work?.assignedIsAdmin ?? false,
        calledBy: last?.actorName ?? '',
        note: lead.work?.note ?? '',
        lastCallAt: lead.work?.lastCallAt ?? null,
        doNotContact: lead.work?.doNotContact ?? false,
      });
      byContact.set(contact, entries);
    }
  }
  for (const lead of leads) {
    const duplicates: CallLeadDuplicate[] = [];
    // Phones come first, so an employer matching by both is listed by its number.
    for (const contact of contactsOf(lead))
      for (const other of byContact.get(contact) ?? [])
        if (
          other.employerKey !== lead.employerKey &&
          !duplicates.some(
            (known) =>
              known.employerKey === other.employerKey &&
              (other.match === 'email' || known.phone === other.phone),
          )
        )
          duplicates.push(other);
    result.set(
      lead.employerKey,
      duplicates.sort((a, b) =>
        (b.lastCallAt ?? '').localeCompare(a.lastCallAt ?? ''),
      ),
    );
  }
  return result;
}
/** Posted on another board today or yesterday, by the Tbilisi calendar. */
export function leadPostedAgo(
  lead: CallLeadItem,
  now = new Date(),
): 'today' | 'yesterday' | null {
  return leadMatchesDateFilter(lead, 'today', now)
    ? 'today'
    : leadMatchesDateFilter(lead, 'yesterday', now)
      ? 'yesterday'
      : null;
}
/** Why a new company is called before the others: it posted on JOBX itself, it is stuck on
    registration or payment, or it posted a vacancy today or yesterday. */
export function leadImportance(
  lead: CallLeadItem,
  now = new Date(),
): 'self_posted' | 'waiting' | 'just_posted' | null {
  if (lead.directSubmissionsCount > 0) return 'self_posted';
  if (lead.accountUnverified || lead.unpaidInvoice) return 'waiting';
  return leadPostedAgo(lead, now) ? 'just_posted' : null;
}
/** Important companies first, in the order above; within each group the newest vacancy leads. */
export function callFirst(
  leads: CallLeadItem[],
  now = new Date(),
): CallLeadItem[] {
  const order = ['self_posted', 'waiting', 'just_posted', null];
  return leads
    .map((lead) => ({
      lead,
      rank: order.indexOf(leadImportance(lead, now)),
      date: leadPublishedDateYmd(lead) ?? '',
    }))
    .sort((a, b) => a.rank - b.rank || b.date.localeCompare(a.date))
    .map(({ lead }) => lead);
}
export function leadMatchesTab(
  lead: CallLeadItem,
  tab: CallTab,
  now = new Date(),
): boolean {
  return tab === 'new'
    ? isLeadNewCallable(lead)
    : tab === 'working'
      ? isLeadWorkPending(lead.work)
      : tab === 'today'
        ? isFollowupDueToday(lead.work, now)
        : true;
}

export function isFollowupDueTomorrow(
  work: CallLeadWork | null,
  now = new Date(),
): boolean {
  return (
    isLeadWorkPending(work) &&
    !!work?.followupAt &&
    tbilisiDateString(new Date(work.followupAt)) === offsetTbilisiDate(1, now)
  );
}
export function leadPublishedDateYmd(lead: CallLeadItem): string | null {
  return (
    lead.latestDatePosted ||
    (lead.latestPublishedAt
      ? tbilisiDateString(new Date(lead.latestPublishedAt))
      : null)
  );
}
export function leadMatchesDateFilter(
  lead: CallLeadItem,
  filter: CallDateFilter,
  now = new Date(),
): boolean {
  if (filter === 'all') return true;
  const date = leadPublishedDateYmd(lead);
  if (!date) return false;
  if (filter === 'last7d')
    return date >= offsetTbilisiDate(-6, now) && date <= tbilisiDateString(now);
  return date === offsetTbilisiDate(filter === 'yesterday' ? -1 : 0, now);
}
export function leadMatchesFollowupFilter(
  work: CallLeadWork | null,
  filter: CallFollowupFilter,
  now = new Date(),
): boolean {
  if (filter === 'overdue') return isFollowupOverdue(work, now);
  if (filter === 'tomorrow') return isFollowupDueTomorrow(work, now);
  if (filter === 'today')
    return (
      isLeadWorkPending(work) &&
      !!work?.followupAt &&
      tbilisiDateString(new Date(work.followupAt)) === tbilisiDateString(now)
    );
  return isLeadWorkPending(work) && !!work?.followupAt;
}
export function leadMatchesPreset(
  lead: CallLeadItem,
  preset: CallQueuePreset,
): boolean {
  if (preset === 'quick_sme')
    return (
      lead.entityType === 'company' &&
      lead.phones.some((p) => /^5\d{8}$/.test(normalizePhoneKey(p))) &&
      lead.activeJobsCount >= 2 &&
      lead.activeJobsCount <= 15 &&
      lead.score >= 55
    );
  if (preset === 'warm_cv')
    return [
      'არსებული კლიენტი',
      'თბილი ლიდი (JOBX)',
      'CV გაგზავნილი (JOBX)',
    ].includes(lead.segment);
  return preset === 'hot' ? lead.score >= 70 : true;
}
export function leadMatchesTier(
  lead: Pick<CallLeadItem, 'tier'>,
  tier: string,
): boolean {
  return (
    tier === 'all' || lead.tier === tier || lead.tier.startsWith(tier + ' —')
  );
}

export const CALL_EMAIL_SEGMENTS = [
  'all_eligible',
  'hot_email',
  'warm_cv_email',
  'email_only',
  'presentation',
  'interested',
  'no_answer',
  'new_with_email',
] as const;
export type CallEmailSegment = (typeof CALL_EMAIL_SEGMENTS)[number];
export type CallEmailLeadRow = {
  entityType: CallLeadEntityType;
  tier: SalesLeadTier;
  segment: SalesLeadSegment;
  score: number;
  views30d: number;
  latestDatePosted: string | null;
  emailOutreachSentAt: string | null;
  emailOutreachSentBy: string;
  emailOutreachCount: number;
  email: string;
  employerKey: string;
  company: string;
  contactName: string;
  contactRole: string;
  phone: string;
  outcome: CallOutcome | null;
  activeJobsCount: number;
  sources: string[];
  sentCvs: number;
  nextStep: string;
  note: string;
};
export function emailRowMatchesQuery(
  row: Pick<CallEmailLeadRow, 'email' | 'company' | 'contactName' | 'contactRole' | 'phone'>,
  query: string,
): boolean {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return true;
  // A number is found however it is written: with +995, a leading zero, spaces or dashes.
  const digits = phoneQuery(q);
  if (digits.length > 2 && normalizePhoneKey(row.phone).includes(digits)) return true;
  return [row.email, row.company, row.contactName, row.contactRole, row.phone]
    .join(' ')
    .toLocaleLowerCase()
    .includes(q);
}

export const callEmailFiltersSchema = claimNextLeadSchema
  .pick({ source: true, dateFilter: true, entityType: true, tier: true })
  .extend({
    q: z.string().trim().max(200).default(''),
    segment: z.enum(CALL_EMAIL_SEGMENTS).default('all_eligible'),
    emailStatus: z.enum(CALL_EMAIL_STATUS_FILTERS).default('all'),
  });
export type CallEmailFilters = z.infer<typeof callEmailFiltersSchema>;
export type AdminCallEmailsResponse = {
  filters: Omit<CallEmailFilters, 'segment'>;
  segment: CallEmailSegment;
  counts: Record<CallEmailSegment, number>;
  excludedDncOrRejected: number;
  excludedSuppressed: number;
  rows: CallEmailLeadRow[];
  generatedAt: string;
};

export function buildCallEmailSegments(
  leads: readonly CallLeadItem[],
  options?: Partial<CallEmailFilters> & {
    now?: Date;
    suppressedKeys?: ReadonlySet<string>;
    suppressedEmails?: ReadonlySet<string>;
    suppressedNames?: ReadonlySet<string>;
  },
): {
  bySegment: Record<CallEmailSegment, CallEmailLeadRow[]>;
  counts: Record<CallEmailSegment, number>;
  excludedDncOrRejected: number;
  excludedSuppressed: number;
} {
  const bySegment: Record<CallEmailSegment, CallEmailLeadRow[]> = {
    all_eligible: [],
    hot_email: [],
    warm_cv_email: [],
    email_only: [],
    presentation: [],
    interested: [],
    no_answer: [],
    new_with_email: [],
  };
  const seen = new Map<CallEmailSegment, Set<string>>(
    CALL_EMAIL_SEGMENTS.map((segment) => [segment, new Set<string>()]),
  );
  let excludedDncOrRejected = 0,
    excludedSuppressed = 0;
  const sorted = [...leads].sort(
    (a, b) =>
      Number(!!b.work?.contactEmail?.trim()) -
        Number(!!a.work?.contactEmail?.trim()) ||
      Number(!!b.work) - Number(!!a.work) ||
      b.activeJobsCount - a.activeJobsCount ||
      a.company.localeCompare(b.company, 'ka') ||
      a.employerKey.localeCompare(b.employerKey),
  );
  for (const lead of sorted) {
    if (
      options?.source &&
      options.source !== 'all' &&
      !lead.sources.includes(options.source) &&
      !lead.sourceLabels?.includes(options.source)
    )
      continue;
    if (
      !leadMatchesDateFilter(lead, options?.dateFilter ?? 'all', options?.now)
    )
      continue;
    if (
      options?.entityType &&
      options.entityType !== 'all' &&
      lead.entityType !== options.entityType
    )
      continue;
    if (!leadMatchesTier(lead, options?.tier ?? 'all')) continue;
    if (options?.emailStatus === 'sent' && !lead.work?.emailOutreachSentAt)
      continue;
    if (options?.emailStatus === 'unsent' && lead.work?.emailOutreachSentAt)
      continue;
    if (
      options?.suppressedKeys?.has(lead.employerKey) ||
      options?.suppressedNames?.has(lead.company.trim().toLowerCase())
    ) {
      excludedSuppressed++;
      continue;
    }
    const work = lead.work;
    if (
      work?.doNotContact ||
      work?.outcome === 'აღარ დავუკავშირდეთ' ||
      work?.outcome === 'უარი'
    ) {
      excludedDncOrRejected++;
      continue;
    }
    let email: string | undefined;
    let hadSuppressedEmail = false;
    for (const raw of [work?.contactEmail ?? '', ...lead.emails]) {
      const normalized = isUsableLeadEmail(raw);
      if (
        options?.suppressedEmails?.has(normalized ?? raw.trim().toLowerCase())
      ) {
        hadSuppressedEmail = true;
        continue;
      }
      if (normalized) {
        email = normalized;
        break;
      }
    }
    if (!email) {
      if (hadSuppressedEmail) excludedSuppressed++;
      continue;
    }
    const row: CallEmailLeadRow = {
      entityType: lead.entityType,
      tier: lead.tier,
      segment: lead.segment,
      score: lead.score,
      views30d: lead.views30d,
      latestDatePosted: leadPublishedDateYmd(lead),
      emailOutreachSentAt: work?.emailOutreachSentAt ?? null,
      emailOutreachSentBy: work?.emailOutreachSentBy ?? '',
      emailOutreachCount: work?.emailOutreachCount ?? 0,
      email,
      employerKey: lead.employerKey,
      company: lead.company,
      contactName: work?.contactName ?? '',
      contactRole: work?.contactRole ?? '',
      phone: work?.extraPhone || lead.phones[0] || '',
      outcome: work?.outcome ?? null,
      activeJobsCount: lead.activeJobsCount,
      sources: [...(lead.sourceLabels ?? lead.sources)],
      sentCvs: lead.sentCvs,
      nextStep: work?.nextStep ?? '',
      note: work?.note ?? '',
    };
    const segments: CallEmailSegment[] = ['all_eligible'];
    if (work?.outcome === 'პრეზენტაცია უნდა') segments.push('presentation');
    if (work?.outcome === 'დაინტერესდა') segments.push('interested');
    if (work?.outcome === 'არ უპასუხა') segments.push('no_answer');
    if (lead.score >= 50) segments.push('hot_email');
    if (leadMatchesPreset(lead, 'warm_cv')) segments.push('warm_cv_email');
    if (!lead.phones.length) segments.push('email_only');
    if (!hasCallActivity(work) && lead.activeJobsCount > 0)
      segments.push('new_with_email');
    for (const segment of segments) {
      if (seen.get(segment)!.has(email)) continue;
      seen.get(segment)!.add(email);
      bySegment[segment].push(row);
    }
  }
  if (options?.q?.trim()) {
    for (const segment of CALL_EMAIL_SEGMENTS) {
      bySegment[segment] = bySegment[segment].filter((row) => emailRowMatchesQuery(row, options.q!));
    }
  }
  const counts = Object.fromEntries(
    CALL_EMAIL_SEGMENTS.map((segment) => [segment, bySegment[segment].length]),
  ) as Record<CallEmailSegment, number>;
  return { bySegment, counts, excludedDncOrRejected, excludedSuppressed };
}

export function callEmailLeadsToCsv(rows: readonly CallEmailLeadRow[]): string {
  const escapeCell = (value: string | number | null): string => {
    const raw = value == null ? '' : String(value);
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const headers = [
    'ელფოსტა',
    'განმთავსებელი',
    'ტიპი',
    'პრიორიტეტი',
    'სეგმენტი',
    'წყაროები',
    'გამოქვეყნების თარიღი',
    'აქტიური ვაკანსია',
    'ნახვა (30დ)',
    'გაგზავნილი CV',
    'ტელეფონი',
    'საკონტაქტო პირი',
    'პოზიცია',
    'ზარის შედეგი',
    'შეთავაზება გაგზავნილია',
    'შემდეგი ნაბიჯი',
    'შენიშვნა',
  ];
  const lines = [
    headers,
    ...rows.map((row) => [
      row.email,
      row.company,
      {
        company: 'კომპანია',
        individual: 'კერძო პირი',
        unknown: 'დაუზუსტებელი',
      }[row.entityType],
      row.tier,
      row.segment,
      row.sources.join(', '),
      row.latestDatePosted,
      row.activeJobsCount,
      row.views30d,
      row.sentCvs,
      row.phone,
      row.contactName,
      row.contactRole,
      row.outcome,
      row.emailOutreachSentAt,
      row.nextStep,
      row.note,
    ]),
  ].map((row) => row.map(escapeCell).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
