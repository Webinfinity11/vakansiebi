import { placementLabels } from '@/lib/placement';
import { Ban, CalendarClock, Check, PencilLine, Phone, PhoneMissed, PhoneOff, Presentation, Star, X, type LucideIcon } from 'lucide-react';
import { adminTime } from '@/lib/admin-format';
import { daysBetweenYmd, isFollowupOverdue, leadPostedAgo, tbilisiDateString, isLeadNewCallable, normalizePhoneKey, offsetTbilisiDate, type CallActor, type CallLeadDuplicate, type CallLeadItem, type CallOutcome } from '@/lib/call-center';

/** How each result looks. The stored values stay as they are; only the labels here are shorter. */
export const outcomeLooks: Record<CallOutcome, { label: string; tone: string; icon: LucideIcon }> = {
  'არ უპასუხა': { label: 'არ უპასუხა', tone: 'off', icon: PhoneMissed },
  'გადასარეკია': { label: 'გადასარეკია', tone: 'plan', icon: CalendarClock },
  'დაინტერესდა': { label: 'დაინტერესდა', tone: 'warm', icon: Star },
  'პრეზენტაცია უნდა': { label: 'პრეზენტაცია', tone: 'warm', icon: Presentation },
  'შეკვეთა / დათანხმდა': { label: 'დათანხმდა', tone: 'won', icon: Check },
  'უარი': { label: 'უარი', tone: 'off', icon: X },
  'არასწორი ნომერი': { label: 'არასწორი ნომერი', tone: 'stop', icon: PhoneOff },
  'აღარ დავუკავშირდეთ': { label: 'აღარ დაურეკოთ', tone: 'stop', icon: Ban },
};
export const outcomeLabel = (outcome: CallOutcome) => outcomeLooks[outcome].label;
export const entityNames = { company: 'კომპანია', individual: 'კერძო პირი', unknown: 'დაუზუსტებელი' };
export const placementNames = placementLabels;
export const owned = (lead: CallLeadItem, actor: CallActor) => actor.role === 'admin' ? !!lead.work?.assignedIsAdmin : !!actor.id && lead.work?.assignedOperatorId === actor.id;
export const assigned = (lead: CallLeadItem) => !!(lead.work?.assignedOperatorId || lead.work?.assignedIsAdmin);
/** Dialled with the country code, so an internet phone or a phone abroad reaches it too. */
export const telHref = (phone: string) => { const key = normalizePhoneKey(phone); return `tel:${/^\d{9}$/.test(key) ? `+995${key}` : phone.replace(/[^+\d]/g, '')}`; };
export const atHour = (days: number, hour: number) => `${offsetTbilisiDate(days)}T${String(hour).padStart(2, '0')}:00`;

export function showPhone(phone: string) {
  const key = normalizePhoneKey(phone);
  return key.length === 9 ? `${key.slice(0, 3)} ${key.slice(3, 5)} ${key.slice(5, 7)} ${key.slice(7)}` : phone;
}
/** Days in plain words, in Tbilisi time. */
export function nearTime(value: string) {
  const text = adminTime(value), day = text.slice(0, text.lastIndexOf(','));
  const of = (days: number) => adminTime(`${offsetTbilisiDate(days)}T12:00:00+04:00`).split(',')[0];
  const name = day === of(0) ? 'დღეს' : day === of(1) ? 'ხვალ' : day === of(-1) ? 'გუშინ' : day;
  return name + text.slice(text.lastIndexOf(','));
}
/** Whether another record of the same employer is held by the person looking at it. */
const heldByMe = (other: CallLeadDuplicate, actor: CallActor) => actor.role === 'admin' ? !!other.assignedIsAdmin : !!actor.id && other.assignedOperatorId === actor.id;
/** Someone else is on that record now, or the employer said no there: worth stopping for. */
export const duplicateAlarm = (other: CallLeadDuplicate, actor: CallActor) => other.doNotContact || other.outcome === 'უარი' || other.outcome === 'არასწორი ნომერი' || (!!other.assignedActorLabel && !other.lastCallAt && !heldByMe(other, actor));
/** What is known about another record of the same employer, in one sentence. */
export function duplicateText(other: CallLeadDuplicate, actor: CallActor) {
  return [
    other.doNotContact ? 'ითხოვეს, აღარ დავურეკოთ' : other.outcome && outcomeLabel(other.outcome),
    other.lastCallAt && nearTime(other.lastCallAt),
    other.calledBy && `დარეკა: ${other.calledBy}`,
    !other.lastCallAt && other.assignedActorLabel && (heldByMe(other, actor) ? 'თქვენ გაქვთ აღებული' : `ახლა მუშაობს: ${other.assignedActorLabel}`),
  ].filter(Boolean).join(' · ') || 'ზარი არ ჩანიშნულა';
}
const noun = (all: CallLeadDuplicate[]) => all.every(item => item.match === 'phone') ? 'ნომერი' : all.every(item => item.match === 'email') ? 'ელფოსტა' : 'კონტაქტი';
/** The heading above the list of the other records: the list itself says what happened there. */
export const duplicateHeading = (all: CallLeadDuplicate[]) => all.length === 1 ? `ეს ${noun(all)} სხვა კომპანიასაც აქვს` : `ეს ${noun(all)} კიდევ ${all.length} კომპანიას აქვს`;
/** One line in the list on the left. */
export function duplicateTitle(all: CallLeadDuplicate[], actor: CallActor) {
  const stop = all.find(item => item.doNotContact);
  const busy = all.find(item => !item.outcome && duplicateAlarm(item, actor));
  const refused = all.find(item => item.outcome === 'უარი' || item.outcome === 'არასწორი ნომერი');
  const called = all.find(item => item.lastCallAt);
  const phone = (item: CallLeadDuplicate) => item.match === 'phone';
  if (stop) return phone(stop) ? 'ამ ნომრიდან ითხოვეს, აღარ დავურეკოთ' : 'ამ ელფოსტის მფლობელებმა ითხოვეს, აღარ დავურეკოთ';
  if (refused) return refused.outcome === 'უარი' ? (phone(refused) ? 'ამ ნომერზე უარი უკვე თქვეს' : 'ამ ელფოსტის კომპანიამ უარი უკვე თქვა') : phone(refused) ? 'ეს ნომერი სხვა კომპანიაზე არასწორად მოინიშნა' : 'ამ ელფოსტის კომპანიაზე ნომერი არასწორი აღმოჩნდა';
  if (busy) return `ამავე ${phone(busy) ? 'ნომერზე' : 'კომპანიაზე'} ახლა მუშაობს ${busy.assignedActorLabel}`;
  if (called) return phone(called) ? 'ამ ნომერზე უკვე დარეკეს' : 'ამ ელფოსტის კომპანიას უკვე დაურეკეს';
  return duplicateHeading(all);
}
/** One state, one colour, everywhere on the page. */
export function leadMark(lead: CallLeadItem): { label: string; tone: string; icon: LucideIcon } {
  const work = lead.work;
  if (work?.doNotContact) return outcomeLooks['აღარ დავუკავშირდეთ'];
  if (isFollowupOverdue(work)) return { label: 'გადასარეკია ახლა', tone: 'plan', icon: CalendarClock };
  if (work?.outcome) return outcomeLooks[work.outcome];
  if (assigned(lead)) return { label: 'აღებულია, შედეგი არ ჩაწერილა', tone: 'fresh', icon: PencilLine };
  if (isLeadNewCallable(lead)) return { label: 'ახალი კომპანია', tone: 'fresh', icon: Phone };
  return { label: !lead.phones.length ? 'ტელეფონი არ აქვს' : lead.activeJobsCount ? 'დასარეკი' : 'ძველი კომპანია', tone: 'off', icon: lead.phones.length ? Phone : PhoneOff };
}
export type CallsMode = 'calls' | 'base' | 'past' | 'emails';
export const callsMode = (value: unknown): CallsMode => value === 'base' || value === 'past' || value === 'emails' ? value : 'calls';
/** The address of a call-centre page, with the open company when there is one. */
export function callsHref(mode: CallsMode, company?: string | null) {
  const params = new URLSearchParams({ ...(mode === 'calls' ? {} : { view: mode }), ...(company ? { company } : {}) });
  return params.size ? `/calls?${params}` : '/calls';
}
/** What stands out about a company, apart from its vacancy: why it is worth a call now. */
export function leadWhy(lead: CallLeadItem) {
  if (lead.accountUnverified) return 'ელფოსტა დაუდასტურებელია';
  if (lead.unpaidInvoice) return `გადაუხდელი ინვოისი: ${placementNames[lead.unpaidInvoice]}`;
  const posted = leadPostedAgo(lead);
  const left = lead.activeJobsCount && lead.nearestDeadline ? daysBetweenYmd(tbilisiDateString(), lead.nearestDeadline) : null;
  return [
    lead.work?.isUrgent && 'სასწრაფოდ ეძებს',
    lead.directSubmissionsCount > 0 ? 'თავად დადო JOBX-ზე' : posted && (posted === 'today' ? 'დღეს დადო' : 'გუშინ დადო'),
    left !== null && left >= 0 && left <= 3 && (left > 1 ? `ვადა ${left} დღეში იწურება` : left ? 'ვადა ხვალ იწურება' : 'ვადა დღეს იწურება'),
  ].filter(Boolean).join(' · ');
}
/** Labelled, so a job title such as „ოპერატორი“ is not read as a person's role. */
export const leadVacancy = (lead: CallLeadItem) => lead.mainVacancy ? `ვაკანსია: ${lead.mainVacancy}` : lead.sourceLabels.join(', ');
export function leadReason(lead: CallLeadItem) {
  const why = leadWhy(lead);
  return lead.accountUnverified || lead.unpaidInvoice ? why : [why, leadVacancy(lead)].filter(Boolean).join(' · ');
}
/** What to say first, from what the company already has on JOBX. */
export function openingLine(lead: CallLeadItem) {
  const job = lead.mainVacancy;
  const seen = lead.views30d > 9 ? ` და ბოლო 30 დღეში ${lead.views30d}-ჯერ ნახეს` : '';
  if (lead.accountUnverified) return 'JOBX-ზე დარეგისტრირდით, მაგრამ ელფოსტა ჯერ არ დაგიდასტურებიათ. დადასტურების წერილი მოგივიდათ?';
  if (lead.unpaidInvoice) return `ვაკანსიისთვის ${placementNames[lead.unpaidInvoice]} აირჩიეთ, გადახდა კი ჯერ არ ჩარიცხულა. ხომ არ შეგექმნათ რაიმე სირთულე?`;
  if (!lead.activeJobsCount || !job) return 'ადრე თქვენი ვაკანსია გვქონდა. ახლა ხომ არ ეძებთ თანამშრომელს? განთავსება უფასოა.';
  if (lead.hasCompanyAccount) return `თქვენი ვაკანსია „${job}“ JOBX-ზეა${seen}. VIP განთავსებით საერთო სიაში უფრო წინ გამოჩნდება.`;
  if (lead.sentCvs) return `თქვენი ვაკანსია „${job}“ JOBX-ზეა და უკვე ${lead.sentCvs} კანდიდატის CV გამოგიგზავნეთ. უფასო ანგარიშში ყველა კანდიდატს ერთად ნახავთ.`;
  return `თქვენი ვაკანსია „${job}“ JOBX-ზე უფასოდაა გამოქვეყნებული${seen}. უფასო ანგარიშიდან ვაკანსიას თავად მართავთ.`;
}
const repeated: Partial<Record<CallOutcome, string>> = {
  'გადასარეკია': 'გირეკავთ, როგორც შევთანხმდით.',
  'დაინტერესდა': 'წინა საუბრისას დაინტერესდით და ამიტომ გირეკავთ.',
  'პრეზენტაცია უნდა': 'პრეზენტაცია მოითხოვეთ. ნახვა მოასწარით?',
};
export const repeatedLine = (outcome: CallOutcome | null | undefined) => outcome ? repeated[outcome] ?? '' : '';
