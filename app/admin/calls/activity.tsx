'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { writeUrl } from '../url-state';
import DateField from '../date-field';
import { adminClock, adminDay, adminTime } from '@/lib/admin-format';
import { callsHref, outcomeLooks } from '@/app/calls/call-format';
import {
  CALL_ACTIVITY_KINDS,
  CALL_ACTIVITY_PAGE,
  CALL_OUTCOMES,
  callActivityFiltersSchema,
  countOutcomes,
  offsetTbilisiDate,
  tbilisiDateString,
  type CallActivityEvent,
  type CallActivityFilters,
  type CallActivityKind,
  type CallActivityResponse,
  type CallLeadEvent,
  type CallOperatorPublic,
  type CallOutcome,
} from '@/lib/call-center';

export const PAGE_SIZE = 100;
export function Pagination({ total, page, onPage, size = PAGE_SIZE }: { total: number; page: number; onPage: (page: number) => void; size?: number }) {
  const totalPages = Math.ceil(total / size);
  if (total <= size) return null;
  return <nav className="ac-pagination" aria-label="გვერდები">
    <button type="button" disabled={page === 0} onClick={() => onPage(page - 1)}>წინა</button>
    <span>გვერდი {page + 1} / {totalPages} ({page * size + 1}–{Math.min((page + 1) * size, total)} / {total})</span>
    <button type="button" disabled={page >= totalPages - 1} onClick={() => onPage(page + 1)}>შემდეგი</button>
  </nav>;
}
export const outcomeName = (outcome: CallOutcome | null | undefined) => outcome ? outcomeLooks[outcome]?.label ?? outcome : '';
export const eventNames: Record<CallLeadEvent['eventType'], string> = {
  email_outreach_marked: 'წერილი მონიშნა გაგზავნილად',
  claimed: 'კომპანია აიღო', reassigned: 'კომპანია სხვას გადასცა', released: 'კომპანია დატოვა',
  outcome_saved: 'ზარის შედეგი ჩაწერა', note_updated: 'შენიშვნა შეცვალა',
  urgent_toggled: 'სასწრაფოობა შეცვალა', dnc_toggled: '„აღარ დაურეკოთ“ შეცვალა',
};
/** What was done, in the words of the log: the same event can mean opposite things. */
function actionName(event: CallActivityEvent) {
  const { eventType, meta } = event;
  if (eventType === 'outcome_saved') return 'დარეკა';
  if (eventType === 'email_outreach_marked' && meta.sent === false) return 'წერილის მონიშვნა მოხსნა';
  if (eventType === 'note_updated' && meta.correction) return 'ზარის შედეგი გაასწორა';
  if (eventType === 'note_updated' && typeof meta.done === 'string') return `შეასრულა „${meta.done}“`;
  if (eventType === 'urgent_toggled') return meta.isUrgent ? 'სასწრაფოდ მონიშნა' : 'სასწრაფო მოხსნა';
  if (eventType === 'dnc_toggled') return meta.doNotContact ? 'მონიშნა „აღარ დაურეკოთ“' : 'მოხსნა „აღარ დაურეკოთ“';
  if (eventType === 'reassigned') return event.actorType === 'admin' ? 'კომპანია ოპერატორს გადასცა' : 'კომპანია თავის თავზე გადაიყვანა';
  return eventNames[eventType];
}

const periods = { today: 'დღეს', yesterday: 'გუშინ', last7: 'ბოლო 7 დღე', month: 'ეს თვე', last30: 'ბოლო 30 დღე', custom: 'სხვა თარიღები' };
type Period = keyof typeof periods;
const kindNames: Record<CallActivityKind, string> = { all: 'ყველა', calls: 'ზარი', taken: 'კომპანიის აღება ან დატოვება', emails: 'წერილი', notes: 'შენიშვნა და მონიშვნა' };
type Outcome = CallActivityFilters['outcome'];
type Choice = { period: Period; from: string; to: string; operator: string; outcome: Outcome; kind: CallActivityKind; page: number };

function periodDays(choice: Pick<Choice, 'period' | 'from' | 'to'>) {
  const today = tbilisiDateString();
  switch (choice.period) {
    case 'today': return { from: today, to: today };
    case 'yesterday': return { from: offsetTbilisiDate(-1), to: offsetTbilisiDate(-1) };
    case 'last7': return { from: offsetTbilisiDate(-6), to: today };
    case 'month': return { from: today.slice(0, 8) + '01', to: today };
    case 'last30': return { from: offsetTbilisiDate(-29), to: today };
    // Whichever end is picked first, the days stay in order.
    case 'custom': return choice.from <= choice.to ? { from: choice.from, to: choice.to } : { from: choice.to, to: choice.from };
  }
}
/** The choice kept in the address, so a refresh or a saved link opens the same view. */
function readChoice(params: { get: (key: string) => string | null }): Choice {
  const today = tbilisiDateString();
  const period = (Object.keys(periods) as Period[]).find(item => item === params.get('period')) ?? 'today';
  const parsed = callActivityFiltersSchema.safeParse({ from: params.get('from') ?? today, to: params.get('to') ?? today, operator: params.get('operator') ?? 'all', outcome: params.get('result') ?? 'all', kind: params.get('action') ?? 'all' });
  const { from, to, operator, outcome, kind } = parsed.success ? parsed.data : { from: today, to: today, operator: 'all', outcome: 'all' as const, kind: 'all' as const };
  return { period, from, to, operator, outcome, kind, page: 0 };
}

const seen = new Map<string, CallActivityResponse>();
export function useCallActivity() {
  const params = useSearchParams();
  const [choice, setChoice] = useState<Choice>(() => readChoice(params));
  const [loaded, setLoaded] = useState<{ key: string; data: CallActivityResponse } | null>(null);
  const [failed, setFailed] = useState('');
  const [version, setVersion] = useState(0);
  const days = periodDays(choice);
  const query = new URLSearchParams({ ...days, operator: choice.operator, outcome: choice.outcome, kind: choice.kind, page: String(choice.page) }).toString();
  const key = `${query}#${version}`;
  const shown = useRef('');
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const before = await Promise.resolve(seen.get(query));
      // Days already looked at show at once; otherwise the old figures stay, dimmed, until the new ones come.
      if (before && shown.current !== query && !controller.signal.aborted) { shown.current = query; setLoaded({ key: '', data: before }); }
      try {
        const response = await fetch(`/api/admin/calls/activity?${query}`, { cache: 'no-store', signal: controller.signal });
        if (response.status === 401) { window.location.assign('/admin'); return; }
        if (!response.ok) throw new Error('activity');
        const data = await response.json() as CallActivityResponse;
        if (controller.signal.aborted) return;
        if (seen.size > 40) seen.clear();
        seen.set(query, data); shown.current = query;
        setLoaded({ key, data }); setFailed('');
      } catch { if (!controller.signal.aborted) setFailed(key); }
    })();
    return () => controller.abort();
  }, [query, key]);
  const change = (fields: Partial<Choice>) => {
    const next = { ...choice, page: 0, ...fields };
    const custom = next.period === 'custom';
    writeUrl({
      period: next.period === 'today' ? null : next.period, from: custom ? next.from : null, to: custom ? next.to : null,
      operator: next.operator === 'all' ? null : next.operator, result: next.outcome === 'all' ? null : next.outcome, action: next.kind === 'all' ? null : next.kind,
    });
    setChoice(next);
  };
  const reload = useCallback(() => setVersion(value => value + 1), []);
  return { choice, days, data: loaded?.data ?? null, loading: loaded?.key !== key && failed !== key, failed: failed === key, change, reload };
}
type Activity = ReturnType<typeof useCallActivity>;

export function ActivityPeriod({ activity: { choice, days, change } }: { activity: Activity }) {
  return <div className="ac-period">
    <fieldset className="ac-segments" aria-label="პერიოდი">
      {(Object.entries(periods) as [Period, string][]).map(([period, label]) => <button type="button" key={period} aria-pressed={choice.period === period} onClick={() => change({ period, ...days })}>{label}</button>)}
    </fieldset>
    {choice.period === 'custom' && <div className="ac-days">
      <label className="ac-field" htmlFor="ac-from"><span>დან</span><DateField id="ac-from" clearable={false} value={choice.from} onChange={from => change({ from })} /></label>
      <label className="ac-field" htmlFor="ac-to"><span>ჩათვლით</span><DateField id="ac-to" clearable={false} value={choice.to} onChange={to => change({ to })} /></label>
    </div>}
  </div>;
}

export function ActivityLog({ activity, operators }: { activity: Activity; operators: CallOperatorPublic[] }) {
  const { choice, data, loading, failed, change, reload } = activity;
  const counted = data?.people.filter(person => choice.operator === 'all' || person.id === choice.operator) ?? [];
  const count = (outcome: Outcome) => counted.reduce((sum, person) => sum + countOutcomes(person.outcomes, outcome), 0);
  // One company can be called by two people, so a sum is right for one person only.
  const companies = counted.length === 1 ? counted[0].companies : 0;
  const active = [choice.operator, choice.outcome, choice.kind].filter(value => value !== 'all').length;
  const resultNames: [Outcome, string][] = [['all', 'ყველა'], ['answered', 'უპასუხა (ყველა)'], ['interested', 'დაინტერესდა ან პრეზენტაცია'], ...CALL_OUTCOMES.map((outcome): [Outcome, string] => [outcome, outcomeName(outcome)])];
  return <section className="ac-card ac-log" id="ac-log" aria-label="ვინ რა გააკეთა">
    <header className="ac-section-head"><h2>ვინ რა გააკეთა <span className="ac-muted">{choice.period === 'custom' ? '' : periods[choice.period]}</span></h2></header>
    <div className="ac-log-filters">
      <div className="ac-filters">
        <label className="ac-field"><span>ოპერატორი</span><select value={choice.operator} onChange={event => change({ operator: event.target.value })}>
          <option value="all">ყველა</option>
          {operators.map(operator => <option key={operator.id} value={operator.id}>{operator.displayName}{operator.enabled ? '' : ' (გათიშულია)'}</option>)}
          <option value="admin">ადმინისტრატორი</option>
        </select></label>
        <label className="ac-field"><span>მოქმედება</span><select value={choice.outcome === 'all' ? choice.kind : 'calls'} onChange={event => change({ kind: event.target.value as CallActivityKind, outcome: event.target.value === 'calls' ? choice.outcome : 'all' })}>
          {CALL_ACTIVITY_KINDS.map(kind => <option key={kind} value={kind}>{kindNames[kind]}</option>)}
        </select></label>
        <label className="ac-field"><span>ზარის შედეგი</span><select value={choice.outcome} onChange={event => change({ outcome: event.target.value as Outcome, kind: event.target.value === 'all' ? choice.kind : 'calls' })}>
          {resultNames.map(([outcome, label]) => <option key={outcome} value={outcome}>{label}{data ? ` — ${count(outcome)}` : ''}</option>)}
        </select></label>
      </div>
      <div className="ac-count-line">
        <span>{data ? <>ნაპოვნია: <strong>{data.total}</strong>{count('all') > 0 && ` · სულ ${count('all')} ზარი${companies ? `, ${companies} კომპანია` : ''}`}</> : !failed && 'იტვირთება…'}</span>
        {active > 0 && <button type="button" className="ac-link" onClick={() => change({ operator: 'all', outcome: 'all', kind: 'all' })}>ფილტრების მოხსნა ({active})</button>}
      </div>
    </div>
    {failed && <p className="ac-error" role="alert">მოქმედებები ვერ ჩაიტვირთა. <button type="button" onClick={reload}>ხელახლა ცდა</button></p>}
    {data && !data.events.length && <p className="ac-log-empty">ამ დღეებში და ამ ფილტრებით მოქმედება არ არის.</p>}
    {data && data.events.length > 0 && <ol className="ac-actions" aria-busy={loading}>{data.events.map((event, index) => {
      const heading = adminDay(event.createdAt), first = !index || adminDay(data.events[index - 1].createdAt) !== heading;
      const look = event.eventType === 'outcome_saved' && event.outcome ? outcomeLooks[event.outcome] : null;
      const Icon = look?.icon;
      const corrected = event.firstOutcome && event.firstOutcome !== event.outcome;
      // A reason for refusing says nothing once the result was corrected to something else.
      const reason = event.outcome === 'უარი' ? event.rejectionReason : '';
      return <li key={event.id}>
        {first && <h3>{heading}</h3>}
        <div className="ac-action">
          <time dateTime={event.createdAt}>{adminClock(event.createdAt)}</time>
          <strong>{event.actorName}</strong>
          <div>
            <p>{actionName(event)}: <a href={callsHref('base', event.employerKey)} target="_blank" rel="noreferrer">{event.company || 'უსახელო კომპანია'}</a></p>
            {event.note && <p className="ac-note">{event.note}</p>}
            {(event.followupAt || event.nextStep) && <p className="ac-muted">{[event.followupAt && `გადარეკვა: ${adminTime(event.followupAt)}`, event.nextStep && `შემდეგი ნაბიჯი: ${event.nextStep}`].filter(Boolean).join(' · ')}</p>}
          </div>
          <div className="ac-action-result">
            {look && Icon && <p className={`ac-state ac-tone-${look.tone}`}><i><Icon size={14} aria-hidden="true" /></i>{look.label}</p>}
            {(reason || corrected) && <p className="ac-muted">{[reason, corrected && `გასწორდა, იყო: ${outcomeName(event.firstOutcome)}`].filter(Boolean).join(' · ')}</p>}
          </div>
        </div>
      </li>;
    })}</ol>}
    <Pagination total={data?.total ?? 0} page={choice.page} size={CALL_ACTIVITY_PAGE} onPage={page => change({ page })} />
  </section>;
}
