import { mailtoAddress, safeEmail } from './application-contact';
import { premiumDays, premiumPriceGEL, vipDays, vipPriceGEL } from './billing';
import { employerKey } from './employer-identity';
import { telephoneNumber } from './vacancy-details';

export type SalesLeadTier =
  | 'A — ცხელი'
  | 'B — მაღალი'
  | 'C — საშუალო'
  | 'D — დაბალი';

export type SalesLeadSegment =
  | 'არსებული კლიენტი'
  | 'თბილი ლიდი (JOBX)'
  | 'CV გაგზავნილი (JOBX)'
  | 'მცირე და საშუალო (SME)'
  | 'მსხვილი კომპანია (Enterprise)'
  | 'სტანდარტული კომერციული';

export type RawJobLeadFact = { label?: string; value?: string };
export type RawJobLeadLink = { href?: string; label?: string };

export type SalesLeadScoreBreakdown = {
  paidBoards: number;
  jobxTraction: number;
  hiringUrgency: number;
  reachability: number;
  relationship: number;
};

export type SalesLeadInput = {
  key: string;
  company: string;
  aliases: string[];
  activeJobs: number;
  totalJobs: number;
  jobsLast30d: number;
  latestJobAt: Date | null;
  sources: string[];
  emails: string[];
  phones: string[];
  categories: string[];
  cities: string[];
  views30d: number;
  viewsTotal: number;
  actions30d: number;
  actionsTotal: number;
  sentCvs: number;
  directSubmissions: number;
  paidInvoices: number;
  hasCompanyAccount: boolean;
  sampleJobUrls: string[];
  sampleSourceUrls: string[];
  employerPageUrl: string;
};

export type SalesLeadProjection = {
  avgViewsPerJob: number;
  recommendedOffer: string;
  vipViewsForecast: string;
  superVipViewsForecast: string;
  expectedResponsesForecast: string;
  upliftLabel: string;
  whatsappUrl: string;
  outreachMessage: string;
};

export type SalesLead = SalesLeadInput & {
  score: number;
  tier: SalesLeadTier;
  segment: SalesLeadSegment;
  paidBoardNames: string[];
  breakdown: SalesLeadScoreBreakdown;
  reasons: string[];
  pitchHook: string;
  projection: SalesLeadProjection;
};

export const TIER1_PAID_SOURCES = new Set(['jobs', 'hr', 'awork']);
export const TIER2_PAID_SOURCES = new Set([
  'ss',
  'myjobs',
  'joob',
  'dk',
  'infobatumi',
  'gancxadebebi',
]);
export const PUBLIC_ONLY_SOURCES = new Set(['hrgov', 'worknet']);

export const SOURCE_LABELS: Record<string, string> = {
  jobs: 'jobs.ge',
  hr: 'hr.ge',
  ss: 'jobs.ss.ge',
  awork: 'awork.ge',
  myjobs: 'myjobs.ge',
  joob: 'joob.ge',
  gancxadebebi: 'gancxadebebi.ge',
  dk: 'v.dk.ge',
  infobatumi: 'infobatumi.ge',
  worknet: 'worknet.moh.gov.ge',
  hrgov: 'vacancy.hr.gov.ge',
  liberty: 'libertybank.ge',
  mushebi: 'mushebi.ge',
  jobx: 'jobx.ge',
};

const HIGH_CONVERSION_CATEGORIES = new Set([
  'გაყიდვები',
  'ლოჯისტიკა',
  'მარკეტინგი',
  'ადმინისტრაცია',
  'მომსახურება',
  'კვება და სტუმარმასპინძლობა',
  'სტუმარმასპინძლობა',
  'ფარმაცია',
  'მედიცინა',
  'მშენებლობა',
  'ტექნოლოგიები',
  'წარმოება',
  'ფინანსები',
]);

const AGGREGATOR_EMAIL_DOMAINS = new Set([
  'jobx.ge',
  'jobs.ge',
  'hr.ge',
  'hr.com.ge',
  'cv.ge',
  'ss.ge',
  'awork.ge',
  'myjobs.ge',
  'joob.ge',
  'gancxadebebi.ge',
  'worknet.moh.gov.ge',
  'hr.gov.ge',
  'example.com',
  'example.ge',
  'test.ge',
  'test.com',
]);

const IGNORED_EMAIL_LOCAL =
  /^(no-?reply|donotreply|privacy|personaldata|dpo|gdpr|abuse|unsubscribe|mailer-daemon|postmaster|support@wix|sentry)/i;

const PUBLIC_SECTOR_RE =
  /(სამინისტრო|სსიპ|ს\.?\s*ს\.?\s*ი\.?\s*პ|მუნიციპალიტეტ|საკრებულო|მერია|გამგეობა|სასამართლო|პროკურატურა|პარლამენტ|სახალხო დამცველ|საჯარო რეესტრ|შემოსავლების სამსახურ|საპატრულო|სასჯელაღსრულებ|ეროვნული ბანკი|საქსტატ|საარჩევნო კომისია|ცესკო|საქართველოს ფოსტა|თბილისის სატრანსპორტო|მუნიციპალური|საჯარო სკოლა|ბაგა-?ბაღების მართვის|ministry of|municipality|parliament of georgia|court of georgia)/iu;

const TEST_COMPANY_RE =
  /(^|\s)(jobx(\s|$)|სატესტო|ტესტი|test(\s|$)|testing|dummy|sample company|demo company)/iu;

const GENERIC_PLACEHOLDER_RE =
  /^(სამშენებლო კომპანია|სადისტრიბუციო კომპანია|დეველოპერული კომპანია|ტურისტული კომპანია|სატრანსპორტო კომპანია|სავაჭრო კომპანია|კომპანია|კაფე|რესტორანი|მარკეტი|მაღაზია|სასტუმრო|კლინიკა|სალონი|საკონდიტრო|საწყობი|ოფისი|კერძო პირი|დამსაქმებელი|company|restaurant|cafe|hotel|market|shop)$/iu;

const PHONE_IN_TEXT_RE =
  /(?:\+?995[\s.-]?)?(?:\(?5\d{2}\)?[\s.-]?\d{2}[\s.-]?\d{2}[\s.-]?\d{2}|\(?5\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{3}|\(?0?32\)?[\s.-]?2\d{2}[\s.-]?\d{2}[\s.-]?\d{2})/g;

const EMAIL_IN_TEXT_RE =
  /[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+/gi;

export function isUsableLeadEmail(raw: string): string | null {
  const cleaned = raw.trim().replace(/[.,;:)>\]"']+$/, '');
  const email = safeEmail(cleaned);
  if (!email) return null;
  const lower = email.toLowerCase();
  const [local, domain] = lower.split('@');
  if (!local || !domain) return null;
  if (IGNORED_EMAIL_LOCAL.test(lower)) return null;
  if (AGGREGATOR_EMAIL_DOMAINS.has(domain)) return null;
  if (/\.(png|jpg|jpeg|svg|webp|gif|pdf|doc|docx)$/i.test(domain)) return null;
  return lower;
}

export function normalizeGeorgianPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;

  let local = digits;
  if (local.startsWith('995') && local.length === 12) {
    local = local.slice(3);
  } else if (local.startsWith('0') && local.length === 10 && local.startsWith('05')) {
    local = local.slice(1);
  } else if (local.startsWith('032') && local.length === 10) {
    local = local.slice(1); // 322XXXXXX
  }

  // Georgian mobile: 5XX XX XX XX (9 digits starting with 5)
  if (local.length === 9 && local.startsWith('5')) {
    return `${local.slice(0, 3)} ${local.slice(3, 5)} ${local.slice(5, 7)} ${local.slice(7, 9)}`;
  }
  // Tbilisi landline: 32 2XX XX XX (9 digits starting with 322)
  if (local.length === 9 && local.startsWith('322')) {
    return `032 ${local.slice(2, 5)} ${local.slice(5, 7)} ${local.slice(7, 9)}`;
  }
  // Short Tbilisi landline: 2XX XX XX (7 digits starting with 2)
  if (local.length === 7 && local.startsWith('2')) {
    return `032 ${local.slice(0, 3)} ${local.slice(3, 5)} ${local.slice(5, 7)}`;
  }

  // Fallback to project telephoneNumber for other valid regional numbers
  const fallback = telephoneNumber(raw);
  if (!fallback) return null;
  const fallbackDigits = fallback.replace(/\D/g, '');
  if (fallbackDigits.length < 7 || fallbackDigits.length > 13) return null;
  return fallback;
}

export function extractContactsFromJob(job: {
  description?: string | null;
  facts?: RawJobLeadFact[] | null;
  applicationLinks?: RawJobLeadLink[] | null;
  extraEmails?: (string | null | undefined)[];
  extraPhones?: (string | null | undefined)[];
}) {
  const emails = new Set<string>();
  const phones = new Set<string>();

  const addEmail = (val?: string | null) => {
    if (!val) return;
    const normalized = isUsableLeadEmail(val);
    if (normalized) emails.add(normalized);
  };

  const addPhone = (val?: string | null) => {
    if (!val) return;
    const normalized = normalizeGeorgianPhone(val);
    if (normalized) phones.add(normalized);
  };

  for (const e of job.extraEmails || []) addEmail(e);
  for (const p of job.extraPhones || []) addPhone(p);

  for (const fact of job.facts || []) {
    const label = (fact.label || '').toLowerCase();
    const value = fact.value || '';
    if (!value) continue;
    if (label.includes('ელფოსტ') || label.includes('email') || label.includes('მეილ')) {
      for (const m of value.matchAll(EMAIL_IN_TEXT_RE)) addEmail(m[0]);
      addEmail(value);
    }
    if (label.includes('ტელეფონ') || label.includes('phone') || label.includes('ნომერ')) {
      const parts = value.split(/[,;/|]+/);
      for (const part of parts) addPhone(part);
    }
  }

  for (const link of job.applicationLinks || []) {
    if (!link.href) continue;
    const m = mailtoAddress(link.href);
    if (m) addEmail(m);
    if (/^tel:/i.test(link.href)) addPhone(link.href.slice(4));
  }

  const desc = job.description || '';
  if (desc) {
    for (const m of desc.matchAll(EMAIL_IN_TEXT_RE)) {
      addEmail(m[0]);
    }
    for (const m of desc.matchAll(PHONE_IN_TEXT_RE)) {
      addPhone(m[0]);
    }
  }

  // Sort emails so HR/recruitment/career addresses appear first
  const sortedEmails = [...emails].sort((a, b) => emailPriority(b) - emailPriority(a));
  // Sort phones so mobile (5XX) appears before landlines
  const sortedPhones = [...phones].sort((a, b) => phonePriority(b) - phonePriority(a));

  return { emails: sortedEmails, phones: sortedPhones };
}

function emailPriority(email: string): number {
  const local = email.split('@')[0] || '';
  if (/^(hr|career|careers|jobs|vacancy|vacancies|recruit|recruiting|talent|cv)/i.test(local))
    return 3;
  if (/^(info|office|contact|sales|admin)/i.test(local)) return 1;
  return 2; // likely personal HR/manager email
}

function phonePriority(phone: string): number {
  return phone.startsWith('5') ? 2 : 1;
}

export function isPublicSectorEmployer(name: string, sources: readonly string[]): boolean {
  if (PUBLIC_SECTOR_RE.test(name)) return true;
  if (sources.length > 0 && sources.every((s) => PUBLIC_ONLY_SOURCES.has(s))) return true;
  return false;
}

export function isTestEmployer(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;
  if (TEST_COMPANY_RE.test(trimmed)) return true;
  if (GENERIC_PLACEHOLDER_RE.test(trimmed)) return true;
  if (trimmed.length > 90 && /აცხადებს ვაკანსიას|ხელფასი:|სრული აღწერა/i.test(trimmed)) return true;
  return false;
}

export function isSuppressedEmployer(
  names: readonly string[],
  emails: readonly string[],
  suppressedKeys: ReadonlySet<string>,
  suppressedEmails: ReadonlySet<string>,
): boolean {
  for (const name of names) {
    const key = employerKey(name);
    if (key && suppressedKeys.has(key)) return true;
    const rawLower = name.trim().toLowerCase();
    if (rawLower && suppressedKeys.has(rawLower)) return true;
  }
  for (const email of emails) {
    if (suppressedEmails.has(email.toLowerCase())) return true;
  }
  return false;
}

const MASS_HIRING_CATEGORIES = new Set([
  'გაყიდვები',
  'მომსახურება',
  'ლოჯისტიკა',
  'ადმინისტრაცია',
  'კვება და სტუმარმასპინძლობა',
  'სტუმარმასპინძლობა',
  'მარკეტინგი',
  'ფარმაცია',
  'წარმოება',
]);

const NICHE_SPECIALIST_CATEGORIES = new Set([
  'ტექნოლოგიები',
  'ფინანსები',
  'იურიდიული',
  'მედიცინა',
  'განათლება',
  'მენეჯმენტი',
]);

export function buildWhatsappLink(mobilePhone: string | undefined, message: string): string {
  if (!mobilePhone) return '';
  const digits = mobilePhone.replace(/\D/g, '');
  let full = '';
  if (digits.length === 9 && digits.startsWith('5')) full = `995${digits}`;
  else if (digits.length === 12 && digits.startsWith('9955')) full = digits;
  else return '';
  return `https://wa.me/${full}?text=${encodeURIComponent(message)}`;
}

export function buildSalesProjection(
  input: SalesLeadInput,
  paidBoardNames: readonly string[],
): SalesLeadProjection {
  const activeDenom = Math.max(1, input.activeJobs);
  const avgViewsPerJob = Math.round((input.views30d / activeDenom) * 10) / 10;
  const effectiveViews = Math.max(input.views30d, input.viewsTotal);
  const effectiveActions = Math.max(input.actions30d, input.actionsTotal);

  const isMassCategory = input.categories.some((c) => MASS_HIRING_CATEGORIES.has(c));
  const isNicheOnly =
    !isMassCategory && input.categories.some((c) => NICHE_SPECIALIST_CATEGORIES.has(c));

  // Anchored to JOBX empirical 30d data:
  // standard scraped vacancy avg = 9.9 views (median 3)
  // real paid Super VIP (50 GEL) avg = 210 views (median 138, p75 = 362, max = 566)
  let vipLow = 80;
  let vipHigh = 160;
  let svipLow = 170;
  let svipHigh = 340;
  let respLow = 5;
  let respHigh = 12;

  if (avgViewsPerJob >= 25 || (isMassCategory && (effectiveViews >= 100 || input.activeJobs >= 5))) {
    vipLow = 120;
    vipHigh = 240;
    svipLow = 240;
    svipHigh = 480;
    respLow = 8;
    respHigh = 20;
  } else if (isMassCategory) {
    vipLow = 100;
    vipHigh = 190;
    svipLow = 190;
    svipHigh = 380;
    respLow = 7;
    respHigh = 16;
  } else if (isNicheOnly) {
    vipLow = 60;
    vipHigh = 130;
    svipLow = 130;
    svipHigh = 260;
    respLow = 3;
    respHigh = 8;
  }

  // Honest uplift ratio compared to their current unboosted per-vacancy baseline (floor at JOBX std avg ~10)
  const baseline = Math.max(10, avgViewsPerJob);
  const ratioLow = Math.max(3, Math.min(12, Math.round(svipLow / baseline)));
  const ratioHigh = Math.max(ratioLow + 2, Math.min(20, Math.round(svipHigh / baseline)));
  const upliftLabel = `~${ratioLow}x–${ratioHigh}x მეტი ნახვა`;

  let recommendedOffer: string;
  if (input.paidInvoices > 0) {
    recommendedOffer =
      input.activeJobs >= 5
        ? `განმეორებითი პაკეტი (3–5 სუპერ VIP · ${premiumPriceGEL} ₾/ვაკ.)`
        : `სუპერ VIP განახლება (${premiumPriceGEL} ₾ / ${premiumDays} დღე)`;
  } else if (input.activeJobs >= 15) {
    recommendedOffer = `2 სუპერ VIP სატესტოდ (${premiumPriceGEL} ₾) → თვიური პაკეტი`;
  } else if (input.activeJobs >= 3) {
    recommendedOffer = `სუპერ VIP (${premiumPriceGEL} ₾) მთავარ პოზიციაზე + VIP (${vipPriceGEL} ₾)`;
  } else {
    recommendedOffer = `VIP (${vipPriceGEL} ₾ / ${vipDays} დღე) ან სუპერ VIP (${premiumPriceGEL} ₾)`;
  }

  const vipViewsForecast = `${vipLow}–${vipHigh} ნახვა / 30 დღე`;
  const superVipViewsForecast = `${svipLow}–${svipHigh} ნახვა / 30 დღე`;
  const expectedResponsesForecast = isNicheOnly
    ? `${respLow}–${respHigh} მიზნობრივი CV`
    : `${respLow}–${respHigh} გამოხმაურება/CV`;

  // Concise, natural Georgian outreach script ready for call or WhatsApp
  const statParts: string[] = [];
  if (effectiveViews >= 10) statParts.push(`${effectiveViews} ნახვა`);
  if (input.sentCvs > 0) statParts.push(`${input.sentCvs} გაგზავნილი CV`);
  else if (effectiveActions >= 1) statParts.push(`${effectiveActions} გამოხმაურება`);

  const openingProof =
    statParts.length > 0
      ? `ჩვეულებრივი განთავსებითაც კი JOBX.ge-ზე თქვენს ვაკანსიებს უკვე აქვს ${statParts.join(' და ')}.`
      : paidBoardNames.length > 0
        ? `ვნახეთ, რომ აქტიურად ეძებთ კადრებს (${input.activeJobs} ვაკანსია ${paidBoardNames.slice(0, 2).join(', ')}-ზე).`
        : `ვნახეთ, რომ ახლა ${input.activeJobs} აქტიური ვაკანსია გაქვთ.`;

  const outreachMessage =
    `გამარჯობა, JOBX.ge-დან გწერთ. ${openingProof} ` +
    `სუპერ VIP განთავსების (${premiumPriceGEL} ₾ / ${vipDays} დღე) თანხა 100%-ით სრულად თქვენი ვაკანსიის მიზნობრივ რეკლამას მოხმარდება (VIP — ${vipPriceGEL} ₾), ხოლო საიტის თავში ფიქსაცია, კომპანიის კაბინეტი და CV ბაზა დამატებითი გადასახადის გარეშე გრჩებათ — საშუალოდ ${superVipViewsForecast} და ${expectedResponsesForecast} 1 პოზიციაზე. ` +
    `თუ გსურთ, 1 მთავარ პოზიციაზე ვცადოთ და შედეგს თვითონ ნახავთ?`;

  const mainMobile = input.phones.find((p) => p.startsWith('5'));
  const whatsappUrl = buildWhatsappLink(mainMobile, outreachMessage);

  return {
    avgViewsPerJob,
    recommendedOffer,
    vipViewsForecast,
    superVipViewsForecast,
    expectedResponsesForecast,
    upliftLabel,
    whatsappUrl,
    outreachMessage,
  };
}

export function scoreSalesLead(
  input: SalesLeadInput,
  now: Date = new Date(),
): SalesLead {
  const tier1Paid = input.sources.filter((s) => TIER1_PAID_SOURCES.has(s));
  const tier2Paid = input.sources.filter((s) => TIER2_PAID_SOURCES.has(s));
  const allPaidSources = [...new Set([...tier1Paid, ...tier2Paid])];
  const paidBoardNames = allPaidSources.map((s) => SOURCE_LABELS[s] || s);

  // 1. Paid competitor boards (0–24 pts): proves active recruitment budget
  let paidBoards = 0;
  if (allPaidSources.length >= 3) paidBoards = 24;
  else if (allPaidSources.length === 2) paidBoards = 20;
  else if (tier1Paid.length === 1) paidBoards = 14;
  else if (tier2Paid.length === 1) paidBoards = 9;

  // 2. Proven JOBX.ge traction (0–22 pts): strongest B2B closing argument
  let jobxTraction = 0;
  const effectiveActions = Math.max(input.actions30d, input.actionsTotal);
  const effectiveViews = Math.max(input.views30d, input.viewsTotal);

  if (input.sentCvs >= 3) jobxTraction += 14;
  else if (input.sentCvs >= 1) jobxTraction += 11;
  else if (effectiveActions >= 10) jobxTraction += 14;
  else if (effectiveActions >= 3) jobxTraction += 10;
  else if (effectiveActions >= 1) jobxTraction += 6;

  if (effectiveViews >= 200) jobxTraction += 8;
  else if (effectiveViews >= 60) jobxTraction += 5;
  else if (effectiveViews >= 15) jobxTraction += 3;
  jobxTraction = Math.min(22, jobxTraction);

  // 3. Active hiring urgency & sweet-spot volume (0–22 pts)
  let hiringUrgency = 0;
  if (input.activeJobs >= 3 && input.activeJobs <= 25) hiringUrgency += 14;
  else if (input.activeJobs === 2) hiringUrgency += 11;
  else if (input.activeJobs >= 26) hiringUrgency += 10;
  else if (input.activeJobs === 1) hiringUrgency += 6;
  else if (input.jobsLast30d >= 1) hiringUrgency += 3;

  const daysSinceLatest = input.latestJobAt
    ? Math.max(0, (now.getTime() - input.latestJobAt.getTime()) / (1000 * 60 * 60 * 24))
    : 999;

  if (daysSinceLatest <= 7) hiringUrgency += 8;
  else if (daysSinceLatest <= 14) hiringUrgency += 6;
  else if (daysSinceLatest <= 30) hiringUrgency += 3;
  hiringUrgency = Math.min(22, hiringUrgency);

  // 4. Direct reachability (0–18 pts)
  let reachability = 0;
  const hasPhone = input.phones.length > 0;
  const hasEmail = input.emails.length > 0;
  if (hasPhone && hasEmail) reachability = 18;
  else if (hasPhone) reachability = 14;
  else if (hasEmail) reachability = 10;

  // 5. Warm relationship / high-converting category (0–14 pts)
  let relationship = 0;
  if (input.paidInvoices > 0) relationship += 14;
  else if (input.directSubmissions > 0 || input.hasCompanyAccount) relationship += 14;
  else if (input.sentCvs > 0) relationship += 10;

  const hasHotCategory = input.categories.some((c) => HIGH_CONVERSION_CATEGORIES.has(c));
  if (hasHotCategory) relationship = Math.min(14, relationship + 4);

  const score = Math.min(
    100,
    paidBoards + jobxTraction + hiringUrgency + reachability + relationship,
  );

  const tier: SalesLeadTier =
    score >= 70
      ? 'A — ცხელი'
      : score >= 50
        ? 'B — მაღალი'
        : score >= 30
          ? 'C — საშუალო'
          : 'D — დაბალი';

  let segment: SalesLeadSegment;
  if (input.paidInvoices > 0) {
    segment = 'არსებული კლიენტი';
  } else if (input.directSubmissions > 0 || input.hasCompanyAccount) {
    segment = 'თბილი ლიდი (JOBX)';
  } else if (input.sentCvs > 0) {
    segment = 'CV გაგზავნილი (JOBX)';
  } else if (input.activeJobs >= 26) {
    segment = 'მსხვილი კომპანია (Enterprise)';
  } else if (input.activeJobs >= 2 && allPaidSources.length >= 1) {
    segment = 'მცირე და საშუალო (SME)';
  } else {
    segment = 'სტანდარტული კომერციული';
  }

  const reasons: string[] = [];
  if (input.paidInvoices > 0) {
    reasons.push(`უკვე გადახდილი აქვს JOBX-ზე (${input.paidInvoices}x)`);
  } else if (input.directSubmissions > 0 || input.hasCompanyAccount) {
    reasons.push('უკვე გამოიყენა JOBX-ი (თბილი კონტაქტი)');
  }
  if (input.sentCvs > 0) {
    reasons.push(`JOBX-დან გაეგზავნა ${input.sentCvs} CV`);
  }
  if (allPaidSources.length >= 2) {
    reasons.push(`იხდის ${allPaidSources.length} საიტზე (${paidBoardNames.join(', ')})`);
  } else if (paidBoardNames.length === 1) {
    reasons.push(`განათავსებს ${paidBoardNames[0]}-ზე`);
  }
  if (input.activeJobs >= 2) {
    reasons.push(`${input.activeJobs} აქტიური ვაკანსია`);
  }
  if (effectiveViews >= 15 || effectiveActions >= 1) {
    const parts: string[] = [];
    if (effectiveViews > 0) parts.push(`${effectiveViews} ნახვა`);
    if (effectiveActions > 0) parts.push(`${effectiveActions} გამოხმაურება`);
    reasons.push(`JOBX-ზე: ${parts.join(' და ')}`);
  }
  if (hasPhone && hasEmail) {
    reasons.push('აქვს ტელეფონიც და ელფოსტაც');
  } else if (hasPhone) {
    reasons.push('აქვს პირდაპირი ტელეფონი');
  } else if (hasEmail) {
    reasons.push('აქვს პირდაპირი ელფოსტა');
  }

  const pitchHook = buildSalesPitchHook(input, paidBoardNames, effectiveViews, effectiveActions);
  const projection = buildSalesProjection(input, paidBoardNames);

  return {
    ...input,
    score,
    tier,
    segment,
    paidBoardNames,
    breakdown: {
      paidBoards,
      jobxTraction,
      hiringUrgency,
      reachability,
      relationship,
    },
    reasons,
    pitchHook,
    projection,
  };
}

function buildSalesPitchHook(
  input: SalesLeadInput,
  paidBoardNames: string[],
  views: number,
  actions: number,
): string {
  if (input.paidInvoices > 0) {
    return `უკვე იყიდა პრემიუმი JOBX-ზე (${input.paidInvoices}x) და ახლა ${input.activeJobs} აქტიური ვაკანსია აქვს — შეთავაზეთ პაკეტი ან განახლება.`;
  }
  if (input.sentCvs > 0) {
    return `JOBX.ge-დან უკვე მიიღო ${input.sentCvs} კანდიდატის CV${views > 0 ? ` და ${views} ნახვა` : ''} — შეთავაზეთ VIP/პრემიუმი მეტი გამოხმაურებისთვის.`;
  }
  if (input.directSubmissions > 0 || input.hasCompanyAccount) {
    return `უკვე გამოაქვეყნა JOBX.ge-ზე უფასოდ${views > 0 ? ` (${views} ნახვა)` : ''} — იცნობს პლატფორმას, მარტივია პრემიუმზე გადაყვანა.`;
  }
  if (paidBoardNames.length >= 2 && (views >= 20 || actions >= 1)) {
    return `უკვე იხდის ${paidBoardNames.join(', ')}-ზე; JOBX.ge-ზეც უკვე აქვს ${views} ნახვა${actions > 0 ? ` და ${actions} გამოხმაურება` : ''} — მზა არგუმენტი ფასიანი განთავსებისთვის.`;
  }
  if (paidBoardNames.length >= 2) {
    return `აქტიურად იხდის ${paidBoardNames.length} საიტზე (${paidBoardNames.join(', ')}) და ეძებს ${input.activeJobs} პოზიციაზე — აშკარა რეკრუტინგის ბიუჯეტი აქვს.`;
  }
  if (views >= 30 || actions >= 2) {
    return `JOBX.ge-ზე უკვე დაუგროვდა ${views} ნახვა${actions > 0 ? ` და ${actions} გამოხმაურება` : ''} — დაუკავშირდით კონკრეტული სტატისტიკით.`;
  }
  return `აქტიურად ეძებს კადრებს (${input.activeJobs} ვაკანსია${paidBoardNames[0] ? `, ${paidBoardNames[0]}` : ''}) — შეთავაზეთ პირველი ფასიანი განთავსება JOBX.ge-ზე.`;
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const raw = value == null ? '' : String(value);
  // Protect spreadsheet users from formula injection if cell starts with =, +, -, @
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function salesLeadsToCsv(leads: readonly SalesLead[]): string {
  const headers = [
    'რიგი',
    'ქულა (0-100)',
    'პრიორიტეტი',
    'სეგმენტი',
    'კომპანია',
    'ტელეფონი (მთავარი)',
    'WhatsApp ბმული',
    'ყველა ტელეფონი',
    'ელფოსტა (მთავარი)',
    'ყველა ელფოსტა',
    'აქტიური ვაკანსია',
    'ბოლო 30 დღეში',
    'სულ ვაკანსია',
    'ბოლო განცხადება',
    'ფასიანი საიტების რაოდენობა',
    'წყაროები (სად იხდის)',
    'JOBX ნახვები (30 დღე)',
    'საშ. ნახვა / 1 ვაკ.',
    'JOBX ნახვები (სულ)',
    'JOBX გამოხმაურება (30 დღე)',
    'JOBX გამოხმაურება (სულ)',
    'გაგზავნილი CV (JOBX)',
    'რეკომენდებული პაკეტი',
    'პროგნოზი VIP (20₾) — 1 ვაკ.',
    'პროგნოზი სუპერ VIP (50₾) — 1 ვაკ.',
    'მოსალოდნელი CV / გამოხმაურება',
    'ზრდა მიმდინარეზე',
    'პირდაპირი განთავსება JOBX-ზე',
    'გადახდილი ინვოისები',
    'ქალაქები',
    'კატეგორიები',
    'რატომ არის პრიორიტეტული',
    'გაყიდვის არგუმენტი (Pitch)',
    'მზა ტექსტი (ზარი / WhatsApp)',
    'კომპანიის გვერდი JOBX-ზე',
    'მაგალითი ვაკანსია',
    'სტატუსი (CRM)',
    'ბოლო კონტაქტი',
    'შემდეგი ნაბიჯი',
    'შენიშვნა',
  ];

  const rows = leads.map((lead, idx) => [
    idx + 1,
    lead.score,
    lead.tier,
    lead.segment,
    lead.company,
    lead.phones[0] || '',
    lead.projection.whatsappUrl,
    lead.phones.join(' | '),
    lead.emails[0] || '',
    lead.emails.join(' | '),
    lead.activeJobs,
    lead.jobsLast30d,
    lead.totalJobs,
    lead.latestJobAt ? lead.latestJobAt.toISOString().slice(0, 10) : '',
    lead.paidBoardNames.length,
    lead.paidBoardNames.join(', '),
    lead.views30d,
    lead.projection.avgViewsPerJob,
    lead.viewsTotal,
    lead.actions30d,
    lead.actionsTotal,
    lead.sentCvs,
    lead.projection.recommendedOffer,
    lead.projection.vipViewsForecast,
    lead.projection.superVipViewsForecast,
    lead.projection.expectedResponsesForecast,
    lead.projection.upliftLabel,
    lead.directSubmissions,
    lead.paidInvoices,
    lead.cities.slice(0, 4).join(', '),
    lead.categories.slice(0, 4).join(', '),
    lead.reasons.join(' · '),
    lead.pitchHook,
    lead.projection.outreachMessage,
    lead.employerPageUrl,
    lead.sampleJobUrls[0] || '',
    '',
    '',
    '',
    '',
  ]);

  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];

  // UTF-8 BOM so Microsoft Excel on macOS/Windows renders Georgian text flawlessly
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
