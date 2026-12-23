'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type SyntheticEvent } from 'react';
import { useUrlState } from '../url-state';
import { adminDate, adminTime } from '@/lib/admin-format';
import { ActivityLog, ActivityPeriod, eventNames, outcomeName, Pagination, PAGE_SIZE, useCallActivity } from './activity';
import { callsHref, leadMark, entityNames } from '@/app/calls/call-format';
import {
  emailRowMatchesQuery,
  CALL_OPERATOR_ROLES,
  CALL_EMAIL_SEGMENTS,
  type CallEmailSegment,
  type AdminCallEmailsResponse,
  isFollowupDueToday,
  isFollowupDueTomorrow,
  isLeadNewCallable,
  leadMatchesDateFilter,
  leadMatchesPreset,
  leadMatchesTier,
  type CallDateFilter,
  isLeadWorkPending,
  type AdminCallsOverviewResponse,
  type CallActivityFilters,
  type CallActivityPerson,
  countOutcomes,
  type CallLeadEvent,
  type CallLeadItem,
  type CallOperatorPublic,
  type CallOperatorRole,
  type CallOutcome,
  type CallQueueSettings,
} from '@/lib/call-center';
import './admin-calls.css';

type Mutation = (body: Record<string, unknown>) => Promise<boolean>;
type Tab = 'operators' | 'leads' | 'settings' | 'emails';
type OperatorStats = AdminCallsOverviewResponse['operatorStats'][number];

/** The same names the operators see on their own screen. */
const emailSegmentNames: Record<CallEmailSegment, string> = {
  all_eligible: 'ყველა', hot_email: 'მაღალი პრიორიტეტი', warm_cv_email: 'CV უკვე მიიღეს', email_only: 'ტელეფონი არ აქვს',
  presentation: 'პრეზენტაცია ითხოვეს', interested: 'დაინტერესდა', no_answer: 'არ უპასუხა', new_with_email: 'ჯერ არ დაგვირეკავს',
};
const roleNames: Record<CallOperatorRole, string> = { operator: 'ოპერატორი', supervisor: 'ზედამხედველი' };
const dates = { all: 'ყველა', today: 'დღეს', yesterday: 'გუშინ', last7d: 'ბოლო 7 დღე' };
const tiers = { all: 'ყველა', A: 'ცხელი', B: 'მაღალი', C: 'საშუალო', D: 'დაბალი' };
const tierName = (tier: string) => tiers[tier.charAt(0) as keyof typeof tiers] ?? tier;
const statusNames = { all: 'ყველა', new: 'დასარეკი', working: 'მუშაობაში', today: 'დღეს გადასარეკი', tomorrow: 'ხვალ გადასარეკი', closed: 'დასრულებული', won: 'დათანხმდა' };
const channelNames = { all: 'ყველა', phone: 'ტელეფონით', email_only: 'მხოლოდ ელფოსტა', none: 'კონტაქტი არ აქვს' };
const tabNames: [Tab, string][] = [['operators', 'გუნდი'], ['leads', 'კომპანიები'], ['emails', 'წერილები'], ['settings', 'პარამეტრები']];

function Options({ values }: { values: Record<string, string> }) {
  return Object.entries(values).map(([value, label]) => <option key={value} value={value}>{label}</option>);
}
function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={wide ? 'ac-field ac-field-wide' : 'ac-field'}><span>{label}</span>{children}</label>;
}
function Roles() {
  return CALL_OPERATOR_ROLES.map(role => <option key={role} value={role}>{roleNames[role]}</option>);
}

function Events({ events }: { events: CallLeadEvent[] }) {
  if (!events.length) return <p className="ac-muted">მოქმედებები ჯერ არ არის.</p>;
  return <ol className="ac-events">{events.map(event => <li key={event.id}>
    <div className="ac-event-line"><time dateTime={event.createdAt}>{adminTime(event.createdAt)}</time><strong>{event.actorName}</strong><span>{eventNames[event.eventType]}</span></div>
    {(event.outcome || event.rejectionReason) && <p>{[outcomeName(event.outcome), event.rejectionReason].filter(Boolean).join(' · ')}</p>}
    {event.followupAt && <p>გადარეკვა: {adminTime(event.followupAt)}</p>}
    {event.nextStep && <p>შემდეგი ნაბიჯი: {event.nextStep}</p>}
    {event.note && <p className="ac-note">{event.note}</p>}
  </li>)}</ol>;
}

const results = [['all', 'ზარი'], ['answered', 'უპასუხა'], ['interested', 'დაინტერესდა'], ['შეკვეთა / დათანხმდა', 'დათანხმდა'], ['უარი', 'უარი']] as const;
const columns = [...results.map(([, label]) => label), 'დღეს გადასარეკი', 'მასზე კომპანია', 'ბოლო აქტივობა'];

/** Calls in the chosen days; a figure opens the calls behind it. */
function ResultCells({ outcomes, name, onResult }: { outcomes: CallActivityPerson['outcomes']; name: string; onResult?: (outcome: CallActivityFilters['outcome']) => void }) {
  return results.map(([outcome, label]) => {
    const value = countOutcomes(outcomes, outcome);
    return <td key={outcome} data-label={label} className="ac-num">
      {value > 0 && onResult ? <button type="button" className="ac-link" title={`ამ ზარების ნახვა: ${name}, ${label}`} onClick={() => onResult(outcome)}>{value}</button> : value}
    </td>;
  });
}

function OperatorRow({ operator, stats, outcomes, onResult, open, onToggle, onDone, onCompanies, busy, mutate }: {
  operator: CallOperatorPublic;
  stats: OperatorStats | undefined;
  outcomes: CallActivityPerson['outcomes'];
  onResult: (outcome: CallActivityFilters['outcome']) => void;
  open: boolean;
  onToggle: () => void;
  onDone: () => void;
  onCompanies: () => void;
  busy: boolean;
  mutate: Mutation;
}) {
  const [name, setName] = useState(operator.displayName);
  const [role, setRole] = useState(operator.role);
  const panelId = `ac-op-${operator.id}`;
  const state = !operator.enabled ? 'გათიშულია' : !operator.lastLoginAt ? 'ჯერ არ შესულა' : operator.mustChangePassword ? 'პაროლი ჯერ არ შეუცვლია' : '';
  const run = async (body: Record<string, unknown>) => { if (await mutate(body)) onDone(); };
  const save = (fields: Record<string, unknown>) => run({ action: 'update-operator', id: operator.id, displayName: operator.displayName, role: operator.role, enabled: operator.enabled, expectedVersion: operator.version, ...fields });
  return <>
    <tr className={operator.enabled ? 'ac-op' : 'ac-op ac-off'}>
      <th scope="row">
        <strong>{operator.displayName}</strong>
        <small>{operator.username} · {roleNames[operator.role]}{state && <> · <span className={operator.enabled ? '' : 'ac-off-label'}>{state}</span></>}</small>
      </th>
      <ResultCells outcomes={outcomes} name={operator.displayName} onResult={onResult} />
      <td data-label="დღეს გადასარეკი" className="ac-num">{stats?.callbacksDue ?? 0}</td>
      <td data-label="მასზე კომპანია" className="ac-num">
        {(stats?.assigned ?? 0) > 0 ? <button type="button" className="ac-link" title="ამ ოპერატორის კომპანიების ნახვა" onClick={onCompanies}>{stats?.assigned}</button> : 0}
      </td>
      <td data-label="ბოლო აქტივობა" className="ac-when">{stats?.lastActivityAt ? adminTime(stats.lastActivityAt) : '—'}</td>
      <td className="ac-row-action">
        <button type="button" aria-expanded={open} aria-controls={panelId} onClick={onToggle}>{open ? 'დახურვა' : 'მართვა'}</button>
      </td>
    </tr>
    {open && <tr className="ac-op-panel" id={panelId}><td colSpan={columns.length + 2}>
      <form className="ac-op-form" onSubmit={event => {
        event.preventDefault();
        void save({ displayName: name, role });
      }}>
        <Field label="სახელი და გვარი"><input required minLength={2} maxLength={80} value={name} onChange={event => setName(event.target.value)} /></Field>
        <Field label="როლი"><select value={role} onChange={event => setRole(event.target.value as CallOperatorRole)}><Roles /></select></Field>
        <button className="ac-primary" disabled={busy || (name.trim() === operator.displayName && role === operator.role)} type="submit">შენახვა</button>
      </form>
      <p className="ac-muted">ბოლო შესვლა: {operator.lastLoginAt ? adminTime(operator.lastLoginAt) : 'ჯერ არ შესულა'} · დამატებულია: {adminDate(operator.createdAt)}</p>
      <div className="ac-op-danger">
        <button type="button" disabled={busy} onClick={() => {
          if (window.confirm(`შევუცვალოთ პაროლი: ${operator.displayName}?\n\nძველი პაროლი აღარ იმუშავებს და ის სისტემიდან გამოვა. ახალ დროებით პაროლს აქვე ნახავთ.`))
            void run({ action: 'reset-password', id: operator.id, expectedVersion: operator.version });
        }}>ახალი პაროლი</button>
        {operator.enabled
          ? <button type="button" className="ac-danger-btn" disabled={busy} onClick={() => {
            if (window.confirm(`გავთიშოთ ${operator.displayName}?\n\nმაშინვე გამოვა სისტემიდან და ვეღარ შევა, სანამ ისევ არ ჩართავთ.${(stats?.assigned ?? 0) > 0 ? ` მასზე ${stats?.assigned} კომპანიაა: საჭიროების შემთხვევაში სხვას გადაეცით.` : ''}`))
              void save({ enabled: false });
          }}>გათიშვა</button>
          : <button type="button" disabled={busy} onClick={() => void save({ enabled: true })}>ისევ ჩართვა</button>}
      </div>
    </td></tr>}
  </>;
}

function LeadRow({ lead, operators, busy, mutate }: { lead: CallLeadItem; operators: CallOperatorPublic[]; busy: boolean; mutate: Mutation }) {
  // An admin-held company shows as such, so choosing "free" is a real change.
  const initial = lead.work?.assignedIsAdmin ? 'admin' : lead.work?.assignedOperatorId ?? '';
  const [assignee, setAssignee] = useState(initial);
  const current = operators.find(operator => operator.id === lead.work?.assignedOperatorId);
  const change = (fields: Record<string, unknown>) => mutate({ action: 'update-lead', employerKey: lead.employerKey, expectedVersion: lead.work?.version ?? 0, ...fields });
  const owner = lead.work?.assignedIsAdmin ? lead.work.assignedActorLabel || 'ადმინი' : (current?.displayName ?? lead.work?.assignedActorLabel) || 'თავისუფალია';
  const mark = leadMark(lead), MarkIcon = mark.icon;
  const contact = lead.phones.length ? lead.phones.join(' · ') : lead.contactChannel === 'email_only' ? 'ტელეფონი არ აქვს, მხოლოდ ელფოსტა' : 'კონტაქტი არ აქვს';
  const result = [
    lead.work?.outcome ? outcomeName(lead.work.outcome) : 'ჯერ არ დაურეკავთ',
    lead.work?.rejectionReason,
    lead.work?.followupAt && `გადარეკვა: ${adminTime(lead.work.followupAt)}`,
    (lead.work?.attemptCount ?? 0) > 0 && `მცდელობა: ${lead.work?.attemptCount}${(lead.work?.noAnswerCount ?? 0) >= 3 ? `, უპასუხო: ${lead.work?.noAnswerCount}` : ''}`,
    lead.work?.emailOutreachSentAt ? 'წერილი გაგზავნილია' : null,
  ].filter(Boolean).join(' · ');
  return <article className="ac-lead">
    <div className="ac-lead-main">
      <h3><a href={callsHref('base', lead.employerKey)} target="_blank" rel="noreferrer" title="კომპანიის გახსნა ქოლცენტრში">{lead.company}</a></h3>
      <p>
        {lead.work?.isUrgent && <><span className="ac-alert">სასწრაფო</span> · </>}
        {lead.work?.doNotContact && <><span className="ac-alert">აღარ დაურეკოთ</span> · </>}
        {[lead.priorityLabel, `${tierName(lead.tier)} (${lead.score})`, lead.entityType !== 'company' ? entityNames[lead.entityType] : null, lead.activeJobsCount ? `${lead.activeJobsCount} აქტიური ვაკანსია` : 'ვაკანსია დახურულია'].filter(Boolean).join(' · ')}
      </p>
      <p>{contact}</p>
      <p className={`ac-state ac-tone-${mark.tone}`}><i><MarkIcon size={14} aria-hidden="true" /></i>{mark.label}</p>
      <p className="ac-muted">{result}</p>
      {lead.duplicatePhoneCompanies.length > 0 && <div className="ac-dup">
        <strong>{lead.duplicatePhoneContacted ? 'ამ კონტაქტზე უკვე დარეკეს' : 'კონტაქტი სხვა კომპანიასაც აქვს'}</strong>
        {lead.duplicatePhoneCompanies.map(other => <p key={`${other.employerKey}:${other.phone}`}>{other.company} · {other.phone || 'იგივე ელფოსტა'} · {outcomeName(other.outcome) || 'შედეგი არ არის'}{other.lastCallAt && ` · ${adminTime(other.lastCallAt)}`}{other.assignedActorLabel && ` · ${other.assignedActorLabel}`}{other.doNotContact && ' · აღარ დაურეკოთ'}</p>)}
      </div>}
      <details>
        <summary>დეტალები და ისტორია</summary>
        <div className="ac-lead-more">
          <p>წყარო: {lead.sourceLabels.join(', ') || '—'} · ნახვა 30 დღეში: {lead.views30d} · CV: {lead.sentCvs} · გადახდილი ინვოისი: {lead.paidInvoices}</p>
          <p>ბოლოს გამოქვეყნდა: {lead.latestDatePosted ? adminDate(lead.latestDatePosted) : '—'}{lead.emails.length > 0 && ` · ${lead.emails.join(' · ')}`}</p>
          {(lead.work?.contactName || lead.work?.contactRole || lead.work?.contactEmail?.trim()) && <p>საკონტაქტო პირი: {[lead.work.contactName, lead.work.contactRole, lead.work.contactEmail?.trim()].filter(Boolean).join(' · ')}</p>}
          <div className="ac-row-buttons">
            <button type="button" disabled={busy} aria-pressed={!!lead.work?.isUrgent} onClick={() => void change({ isUrgent: !lead.work?.isUrgent })}>{lead.work?.isUrgent ? 'სასწრაფოს მოხსნა' : 'სასწრაფოდ მონიშვნა'}</button>
            <button type="button" disabled={busy} aria-pressed={!!lead.work?.doNotContact} onClick={() => {
              if (lead.work?.doNotContact || window.confirm(`${lead.company}: მოვნიშნოთ „აღარ დაურეკოთ“? კომპანია ზარების და წერილების სიებიდან გაქრება.`))
                void change({ doNotContact: !lead.work?.doNotContact });
            }}>{lead.work?.doNotContact ? '„აღარ დაურეკოთ“-ის მოხსნა' : 'აღარ დაურეკოთ'}</button>
          </div>
          <Events events={lead.events} />
        </div>
      </details>
    </div>
    <form className="ac-assign" onSubmit={event => {
      event.preventDefault();
      void mutate({ action: 'reassign-lead', employerKey: lead.employerKey, operatorId: assignee || null, expectedVersion: lead.work?.version ?? 0 });
    }}>
      <span className="ac-muted">ახლა: {owner}</span>
      <label className="ac-sr" htmlFor={`ac-assign-${lead.employerKey}`}>ვის გადაეცეს</label>
      <div className="ac-assign-line">
        <select id={`ac-assign-${lead.employerKey}`} value={assignee} onChange={event => setAssignee(event.target.value)}>
          {lead.work?.assignedIsAdmin && <option value="admin" disabled>{owner}</option>}
          <option value="">თავისუფალი</option>
          {current && !current.enabled && <option value={current.id} disabled>{current.displayName} (გათიშულია)</option>}
          {operators.filter(operator => operator.enabled).map(operator => <option key={operator.id} value={operator.id}>{operator.displayName}</option>)}
        </select>
        <button type="submit" disabled={busy || assignee === initial || assignee === 'admin' || (!!assignee && !operators.some(operator => operator.id === assignee && operator.enabled))}>გადაცემა</button>
      </div>
    </form>
  </article>;
}

function Settings({ settings, busy, mutate }: { settings: CallQueueSettings; busy: boolean; mutate: Mutation }) {
  const [days, setDays] = useState(settings.defaultRecentDays);
  const [phone, setPhone] = useState(settings.requirePhoneForNew);
  const [hint, setHint] = useState(settings.callScriptHint);
  return <form className="ac-card ac-stack" onSubmit={event => {
    event.preventDefault();
    void mutate({ action: 'update-settings', defaultRecentDays: days, requirePhoneForNew: phone, callScriptHint: hint, expectedVersion: settings.version });
  }}>
    <h2>პარამეტრები</h2>
    <Field label="რამდენი დღის ვაკანსია ჩაითვალოს ახლად"><input className="ac-short" required type="number" min={1} max={90} step={1} value={days} onChange={event => setDays(Number(event.target.value))} /></Field>
    <label className="ac-check"><input type="checkbox" checked={phone} onChange={event => setPhone(event.target.checked)} />ახალი კომპანია ტელეფონის გარეშე დასარეკებში არ გამოჩნდეს</label>
    <Field label="მინიშნება ოპერატორებს ზარისთვის"><textarea rows={4} maxLength={10000} value={hint} onChange={event => setHint(event.target.value)} /></Field>
    <div><button className="ac-primary" disabled={busy} type="submit">შენახვა</button></div>
  </form>;
}

/* The last seen lists, so coming back to the page does not start from an empty screen. The
   companies stay in memory only; the small summary also survives a full page load in this tab. */
const KEPT = 'jobx-admin-calls';
let memory: AdminCallsOverviewResponse | null = null;
function keptOverview(): AdminCallsOverviewResponse | null {
  if (memory) return memory;
  try { return JSON.parse(window.sessionStorage.getItem(KEPT) ?? 'null') as AdminCallsOverviewResponse | null; } catch { return null; }
}
function keepOverview(overview: AdminCallsOverviewResponse) {
  memory = overview;
  try { window.sessionStorage.setItem(KEPT, JSON.stringify({ ...overview, leads: [] })); } catch { /* The page works without it. */ }
}
/** Null when the admin has been signed out: the page is already leaving. */
async function fetchOverview(query: string) {
  const response = await fetch(`/api/admin/calls${query}`, { cache: 'no-store' });
  if (response.status === 401) { forget(); window.location.assign('/admin'); return null; }
  if (!response.ok) throw new Error('მონაცემები ვერ ჩაიტვირთა.');
  return await response.json() as AdminCallsOverviewResponse;
}
function forget() {
  memory = null;
  try { window.sessionStorage.removeItem(KEPT); } catch { /* Nothing was kept. */ }
}

export function AdminCalls() {
  const activity = useCallActivity();
  const [data, setData] = useState<AdminCallsOverviewResponse | null>(null);
  const [tab, setTab] = useUrlState('tab', 'operators', ['operators', 'leads', 'settings', 'emails']);
  const [emailSegment, setEmailSegment] = useState<CallEmailSegment>('all_eligible');
  const [emailsData, setEmailsData] = useState<AdminCallEmailsResponse | null>(null);
  const [emailSearch, setEmailSearch] = useState('');
  const [emailError, setEmailError] = useState('');
  const [emailReload, setEmailReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const url = useSyncExternalStore(() => () => {}, () => `${window.location.origin}/calls`, () => '/calls');
  const [copied, setCopied] = useState('');
  const [credentials, setCredentials] = useState<{ username: string; password: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [owner, setOwner] = useState('all');
  const [channel, setChannel] = useState('all');
  const [entity, setEntity] = useState('all');
  const [date, setDate] = useState<CallDateFilter>('all');
  const [source, setSource] = useState('all');
  const [heat, setHeat] = useState('all');
  const [emailFilters, setEmailFilters] = useState({ source: 'all', dateFilter: 'all', entityType: 'all', tier: 'all', emailStatus: 'unsent' });
  const [page, setPage] = useState(0);
  const [emailPage, setEmailPage] = useState(0);
  const filterKey = JSON.stringify([tab, search, status, owner, channel, entity, date, source, heat, emailSegment, emailSearch, emailFilters]);
  const [previousFilterKey, setPreviousFilterKey] = useState(filterKey);
  if (previousFilterKey !== filterKey) {
    setPreviousFilterKey(filterKey); setPage(0); setEmailPage(0);
  }
  const moreLeadFilters = [channel, entity, date, source, heat].filter(value => value !== 'all').length;
  const activeLeadFilters = [search.trim(), status !== 'all', owner !== 'all'].filter(Boolean).length + moreLeadFilters;
  const moreEmailFilters = [emailFilters.source, emailFilters.dateFilter, emailFilters.entityType, emailFilters.tier].filter(value => value !== 'all').length;
  const activeEmailFilters = [emailSearch.trim(), emailSegment !== 'all_eligible', emailFilters.emailStatus !== 'unsent'].filter(Boolean).length + moreEmailFilters;

  const emailQuery = new URLSearchParams({ segment: emailSegment, ...emailFilters }).toString();
  const changeEmailFilter = (key: keyof typeof emailFilters, value: string) => {
    setEmailFilters(previous => ({ ...previous, [key]: value }));
    setEmailsData(null); setEmailError(''); setCopied('');
  };
  const [leadsReady, setLeadsReady] = useState(false);
  const [updating, setUpdating] = useState(true);
  const latest = useRef(0);
  const refresh = useCallback(async () => {
    const mine = ++latest.current;
    setUpdating(true);
    try {
      const overview = await fetchOverview('');
      if (!overview || mine !== latest.current) return;
      keepOverview(overview);
      setData(overview); setLeadsReady(true);
    } finally { if (mine === latest.current) setUpdating(false); }
  }, []);
  /* What was seen last shows at once; the figures and then the companies replace it. */
  useEffect(() => {
    const mine = ++latest.current;
    const current = () => mine === latest.current;
    void (async () => {
      const kept = await Promise.resolve(keptOverview());
      if (kept && current()) { setData(kept); setLeadsReady(kept.leads.length > 0); }
      try {
        const summary = await fetchOverview('?view=summary');
        if (!summary || !current()) return;
        setData(previous => ({ ...summary, leads: previous?.leads ?? [] }));
        const overview = await fetchOverview('');
        if (!overview || !current()) return;
        keepOverview(overview);
        setData(overview); setLeadsReady(true);
      } catch {
        if (current()) setError('მონაცემები ვერ ჩაიტვირთა. სცადეთ ხელახლა.');
      } finally { if (current()) setUpdating(false); }
    })();
    const counter = latest;
    return () => { counter.current++; };
  }, []);
  useEffect(() => {
    if (tab !== 'emails') return;
    const controller = new AbortController();
    void fetch(`/api/admin/calls/emails?${emailQuery}`, { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (controller.signal.aborted) return;
        if (response.status === 401) { window.location.assign('/admin'); return; }
        if (!response.ok) throw new Error('წერილების სია ვერ ჩაიტვირთა.');
        const result = await response.json() as AdminCallEmailsResponse;
        if (!controller.signal.aborted) setEmailsData(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setEmailError('წერილების სია ვერ ჩაიტვირთა. დააჭირეთ განახლებას.');
      });
    return () => controller.abort();
  }, [tab, emailQuery, emailReload]);
  const reload = async () => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    if (tab === 'emails') { setEmailsData(null); setEmailError(''); setCopied(''); setEmailReload(value => value + 1); }
    activity.reload();
    try { await refresh(); } catch { setError('მონაცემები ვერ განახლდა. სცადეთ ხელახლა.'); }
    finally { lock.current = false; setBusy(false); }
  };
  const mutate: Mutation = async body => {
    if (lock.current) return false;
    lock.current = true; setBusy(true); setError(''); setMessage('');
    let saved = false;
    try {
      const response = await fetch('/api/admin/calls', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (response.status === 401) { window.location.assign('/admin'); return false; }
      if (!response.ok) {
        const failure: unknown = await response.json().catch(() => null);
        const serverError = failure && typeof failure === 'object' && 'error' in failure && typeof failure.error === 'string'
          ? failure.error.trim() : '';
        const feedback = serverError || (response.status === 409
          ? 'მონაცემები უკვე შეიცვალა. განახლებული ჩანაწერი გადაამოწმეთ და სცადეთ ხელახლა.'
          : 'ცვლილება ვერ შეინახა. გადაამოწმეთ ველები და სცადეთ ხელახლა.');
        setError(feedback);
        if (response.status === 409) {
          try { await refresh(); }
          catch { setError(`${feedback} სია ვერ განახლდა. დააჭირეთ განახლებას.`); }
        }
        return false;
      }
      const result = await response.json() as { operator?: CallOperatorPublic; temporaryPassword?: string };
      saved = true;
      if (result.operator && result.temporaryPassword) {
        setCopied('');
        setCredentials({ username: result.operator.username, password: result.temporaryPassword });
      }
      setMessage('შენახულია.');
      activity.reload();
      await refresh();
      return true;
    } catch {
      setError(saved ? 'შენახულია, მაგრამ სია ვერ განახლდა. დააჭირეთ განახლებას.' : 'მოქმედება ვერ დასრულდა. განაახლეთ სია და შედეგი გადაამოწმეთ, სანამ ხელახლა სცდით.');
      return saved;
    } finally { lock.current = false; setBusy(false); }
  };
  const markEmails = async (employerKeys: string[], sent: boolean) => {
    if (lock.current || !employerKeys.length) return;
    lock.current = true; setBusy(true); setError(''); setMessage('');
    let saved = false;
    try {
      const uniqueKeys = [...new Set(employerKeys)];
      for (let offset = 0; offset < uniqueKeys.length; offset += 500) {
        const response = await fetch('/api/admin/calls/emails', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: sent ? 'mark-sent' : 'unmark-sent', employerKeys: uniqueKeys.slice(offset, offset + 500) }),
        });
        if (response.status === 401) { window.location.assign('/admin'); return; }
        if (!response.ok) throw new Error('აღრიცხვა ვერ დასრულდა.');
        saved = true;
      }
      setMessage(sent ? 'მოინიშნა, რომ წერილი გაიგზავნა. სისტემა წერილს თვითონ არ აგზავნის.' : 'მონიშვნა მოიხსნა.');
      activity.reload();
      await refresh();
    } catch {
      setError(saved ? 'ნაწილი შენახულია. განახლებული სია გადაამოწმეთ.' : 'მონიშვნა ვერ შეინახა. განაახლეთ სია და შედეგი გადაამოწმეთ.');
    } finally {
      setEmailsData(null); setEmailError(''); setEmailReload(value => value + 1);
      lock.current = false; setBusy(false);
    }
  };
  const copy = async (text: string, kind: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(kind); }
    catch { setError('კოპირება ვერ მოხერხდა. მონიშნეთ ტექსტი და დააკოპირეთ ხელით.'); }
  };
  const create = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    if (await mutate({ action: 'create-operator', displayName: fields.get('displayName'), username: fields.get('username'), role: fields.get('role') })) { form.reset(); setAdding(false); }
  };
  const openTab = (value: Tab) => {
    if (value !== tab) { setEmailsData(null); setEmailError(''); setCopied(''); setTab(value); }
  };
  const showLeads = (filters: { status?: string; owner?: string }) => {
    setStatus(filters.status ?? 'all'); setOwner(filters.owner ?? 'all');
    openTab('leads');
  };
  const clearLeadFilters = () => { setSearch(''); setStatus('all'); setOwner('all'); setChannel('all'); setEntity('all'); setDate('all'); setSource('all'); setHeat('all'); };
  const leads = data?.leads.filter(lead => {
    const matchesSearch = `${lead.company} ${lead.phones.join(' ')} ${lead.emails.join(' ')} ${lead.work?.contactEmail ?? ''} ${lead.work?.contactName ?? ''}`.toLowerCase().includes(search.trim().toLowerCase());
    const matchesStatus = status === 'all' || (status === 'new' && isLeadNewCallable(lead)) || (status === 'working' && isLeadWorkPending(lead.work)) || (status === 'today' && isFollowupDueToday(lead.work)) || (status === 'tomorrow' && isFollowupDueTomorrow(lead.work)) || (status === 'closed' && lead.work?.status === 'closed') || (status === 'won' && lead.work?.outcome === 'შეკვეთა / დათანხმდა');
    const matchesOwner = owner === 'all' || (owner === 'free' ? !lead.work?.assignedOperatorId && !lead.work?.assignedIsAdmin : owner === 'admin' ? lead.work?.assignedIsAdmin : lead.work?.assignedOperatorId === owner);
    const matchesChannel = channel === 'all' || (channel === 'phone' ? ['phone_only', 'phone_and_email'].includes(lead.contactChannel) : lead.contactChannel === channel);
    const matchesHeat = heat === 'quick_sme' || heat === 'warm_cv' ? leadMatchesPreset(lead, heat) : leadMatchesTier(lead, heat);
    return matchesSearch && matchesStatus && matchesOwner && matchesChannel && matchesHeat
      && (entity === 'all' || lead.entityType === entity) && leadMatchesDateFilter(lead, date)
      && (source === 'all' || lead.sourceLabels.includes(source));
  }) ?? [];
  const emailRows = emailsData?.rows.filter(row => emailRowMatchesQuery(row, emailSearch)) ?? [];
  const safePage = Math.min(page, Math.max(0, Math.ceil(leads.length / PAGE_SIZE) - 1));
  const safeEmailPage = Math.min(emailPage, Math.max(0, Math.ceil(emailRows.length / PAGE_SIZE) - 1));
  const emailCsvParams = new URLSearchParams(emailQuery);
  if (emailSearch.trim()) emailCsvParams.set('q', emailSearch.trim());
  emailCsvParams.set('format', 'csv');
  const sourceOptions = Object.fromEntries(['all', ...(data?.sourceLabels ?? [])].map(value => [value, value === 'all' ? 'ყველა' : value]));
  const unsentKeys = [...new Set(emailRows.filter(row => !row.emailOutreachSentAt).map(row => row.employerKey))];
  const stats = data?.stats;
  const people = activity.data?.people ?? [];
  const admin = people.find(person => person.id === 'admin');
  const total: CallActivityPerson['outcomes'] = {};
  for (const person of people) for (const [outcome, count] of Object.entries(person.outcomes) as [CallOutcome, number][]) total[outcome] = (total[outcome] ?? 0) + count;
  const showCalls = (operator: string, outcome: CallActivityFilters['outcome']) => {
    activity.change({ operator, outcome, kind: 'calls' });
    document.getElementById('ac-log')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  const enabledCount = data?.operators.filter(operator => operator.enabled).length ?? 0;

  return <div className="admin-calls" aria-busy={busy}>
    <div className="ac-topbar">
      <p className="ac-link-line">
        <span>ოპერატორების გვერდი:</span>
        <a href="/calls" target="_blank" rel="noreferrer">{url.replace(/^https?:\/\//, '')} ↗</a>
        <button type="button" className="ac-link" onClick={() => void copy(url, 'link')}>{copied === 'link' ? 'დაკოპირდა' : 'ბმულის კოპირება'}</button>
      </p>
      <p className="ac-refresh">
        <span className="ac-muted">{!data ? (error ? '' : 'იტვირთება…') : updating ? 'ახლდება…' : `განახლდა ${adminTime(data.generatedAt)}`}</span>
        <button type="button" disabled={busy} onClick={() => void reload()}>განახლება</button>
      </p>
    </div>
    {error && <p className="ac-error" role="alert">{error}</p>}
    <output className="ac-live">{message}</output>
    {stats && data && <>
      <section className="ac-kpis" aria-label="დღის მაჩვენებლები">
        <button type="button" onClick={() => { activity.change({ period: 'today', operator: 'all', outcome: 'all', kind: 'calls' }); openTab('operators'); }}>
          <span>ზარი დღეს</span><strong>{stats.callsToday}</strong>
          <small>უპასუხა {stats.answeredToday} · დაინტერესდა {stats.interestedToday}</small>
        </button>
        <button type="button" onClick={() => showLeads({ status: 'today' })}>
          <span>გადასარეკი დღეს</span><strong>{stats.today}</strong>
          {stats.overdue > 0 ? <small className="ac-alert">ვადაგასული: {stats.overdue}</small> : <small>ხვალ: {stats.tomorrow}</small>}
        </button>
        <button type="button" onClick={() => showLeads({ status: 'new' })}>
          <span>დასარეკი</span><strong>{stats.new}</strong><small>ახალი, ტელეფონით</small>
        </button>
        <button type="button" onClick={() => showLeads({ status: 'working' })}>
          <span>მუშაობაში</span><strong>{stats.working}</strong><small>ოპერატორებზე</small>
        </button>
        <button type="button" onClick={() => showLeads({ status: 'won' })}>
          <span>დათანხმდა</span><strong>{stats.won}</strong><small>სულ</small>
        </button>
        <button type="button" onClick={() => openTab('emails')}>
          <span>წერილი</span><strong>{stats.emailsUnsent}</strong><small>გასაგზავნი</small>
        </button>
      </section>

      <nav className="ac-tabs" aria-label="განყოფილებები">{tabNames.map(([value, label]) => <button type="button" key={value} aria-pressed={tab === value} onClick={() => openTab(value)}>{label}</button>)}</nav>

      <section hidden={tab !== 'operators'} className="ac-stack" aria-label="გუნდი">
        {credentials && <section className="ac-credentials" aria-label="შესვლის მონაცემები">
          <h2>შესვლის მონაცემები: {credentials.username}</h2>
          <dl>
            <div><dt>მომხმარებელი</dt><dd><code>{credentials.username}</code></dd></div>
            <div><dt>დროებითი პაროლი</dt><dd><code>{credentials.password}</code></dd></div>
            <div><dt>ბმული</dt><dd><code>{url}</code></dd></div>
          </dl>
          <p>პაროლი მხოლოდ ახლა ჩანს. პირველივე შესვლისას ოპერატორი მას შეცვლის.</p>
          <div className="ac-row-buttons">
            <button type="button" className="ac-primary" onClick={() => void copy(`მომხმარებელი: ${credentials.username}\nდროებითი პაროლი: ${credentials.password}\nბმული: ${url}`, 'credentials')}>{copied === 'credentials' ? 'დაკოპირდა' : 'კოპირება'}</button>
            <button type="button" onClick={() => setCredentials(null)}>დახურვა</button>
          </div>
        </section>}
        <section className="ac-card ac-team">
          <header className="ac-section-head">
            <h2>გუნდი <span className="ac-muted">{enabledCount} აქტიური{data.operators.length > enabledCount ? `, ${data.operators.length - enabledCount} გათიშული` : ''}</span></h2>
            {!adding && <button type="button" className="ac-primary" onClick={() => setAdding(true)}>ოპერატორის დამატება</button>}
          </header>
          {adding && <form className="ac-add" onSubmit={event => void create(event)}>
            <Field label="სახელი და გვარი"><input name="displayName" required minLength={2} maxLength={80} autoComplete="off" /></Field>
            <label className="ac-field">
              <span>შესვლის სახელი</span>
              <input name="username" required minLength={3} maxLength={64} pattern={'[a-z0-9][a-z0-9._\\-]*'} title="ლათინური პატარა ასოები და ციფრები; შეიძლება . _ - (მინიმუმ 3 სიმბოლო)" autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="მაგ.: nino" />
              <small>ლათინური პატარა ასოები და ციფრები, მინიმუმ 3</small>
            </label>
            <Field label="როლი"><select name="role"><Roles /></select></Field>
            <div className="ac-add-actions">
              <button type="submit" className="ac-primary" disabled={busy}>დამატება</button>
              <button type="button" onClick={() => setAdding(false)}>გაუქმება</button>
            </div>
          </form>}
          <ActivityPeriod activity={activity} />
          {data.operators.length || admin
            ? <table className="ac-table" aria-busy={activity.loading}>
              <thead><tr><th scope="col">ოპერატორი</th>{columns.map(column => <th scope="col" key={column}>{column}</th>)}<th scope="col"><span className="ac-sr">მოქმედება</span></th></tr></thead>
              <tbody>{data.operators.map(operator => <OperatorRow
                key={`${operator.id}:${operator.version}`}
                operator={operator}
                stats={data.operatorStats.find(item => item.id === operator.id)}
                outcomes={people.find(person => person.id === operator.id)?.outcomes ?? {}}
                onResult={outcome => showCalls(operator.id, outcome)}
                open={editing === operator.id}
                onToggle={() => setEditing(editing === operator.id ? null : operator.id)}
                onDone={() => setEditing(null)}
                onCompanies={() => showLeads({ owner: operator.id })}
                busy={busy}
                mutate={mutate}
              />)}
              {admin && <tr className="ac-op">
                <th scope="row"><strong>{admin.name}</strong><small>ადმინის გვერდიდან</small></th>
                <ResultCells outcomes={admin.outcomes} name={admin.name} onResult={outcome => showCalls('admin', outcome)} />
                <td data-label="დღეს გადასარეკი" className="ac-num">—</td><td data-label="მასზე კომპანია" className="ac-num">—</td>
                <td data-label="ბოლო აქტივობა" className="ac-when">{adminTime(admin.lastAt)}</td><td><span className="ac-sr">—</span></td>
              </tr>}</tbody>
              {data.operators.length + (admin ? 1 : 0) > 1 && <tfoot><tr className="ac-op">
                <th scope="row"><strong>სულ</strong></th>
                <ResultCells outcomes={total} name="ყველა" onResult={outcome => showCalls('all', outcome)} />
                <td colSpan={4}><span className="ac-sr">—</span></td>
              </tr></tfoot>}
            </table>
            : <p className="ac-muted">ოპერატორი ჯერ არ დამატებულა.</p>}
          <p className="ac-muted ac-foot">რიცხვები ითვლის მხოლოდ იმ ზარებს, რომლებიც ოპერატორმა სისტემაში ჩაწერა. რიცხვზე დაჭერით ქვემოთ სწორედ ის ზარები გამოჩნდება.</p>
        </section>
        <ActivityLog activity={activity} operators={data.operators} />
      </section>

      <section hidden={tab !== 'leads'} className="ac-stack" aria-label="კომპანიები">
        <div className="ac-filters">
          <Field label="ძებნა" wide><input type="search" placeholder="კომპანია, ნომერი, ელფოსტა ან საკონტაქტო პირი" value={search} onChange={event => setSearch(event.target.value)} /></Field>
          <Field label="მდგომარეობა"><select value={status} onChange={event => setStatus(event.target.value)}><Options values={statusNames} /></select></Field>
          <Field label="ოპერატორი"><select value={owner} onChange={event => setOwner(event.target.value)}><option value="all">ყველა</option><option value="free">თავისუფალი</option><option value="admin">ადმინი</option>{data.operators.map(operator => <option key={operator.id} value={operator.id}>{operator.displayName}{!operator.enabled ? ' (გათიშულია)' : ''}</option>)}</select></Field>
        </div>
        <details className="ac-more" open={moreLeadFilters > 0 || undefined}>
          <summary>სხვა ფილტრები{moreLeadFilters > 0 && <b>{moreLeadFilters}</b>}</summary>
          <div className="ac-filters">
            <Field label="კონტაქტი"><select value={channel} onChange={event => setChannel(event.target.value)}><Options values={channelNames} /></select></Field>
            <Field label="ტიპი"><select value={entity} onChange={event => setEntity(event.target.value)}><Options values={{ all: 'ყველა', ...entityNames }} /></select></Field>
            <Field label="გამოქვეყნდა"><select value={date} onChange={event => setDate(event.target.value as CallDateFilter)}><Options values={dates} /></select></Field>
            <Field label="წყარო"><select value={source} onChange={event => setSource(event.target.value)}><Options values={sourceOptions} /></select></Field>
            <Field label="პრიორიტეტი"><select value={heat} onChange={event => setHeat(event.target.value)}><Options values={{ all: 'ყველა', quick_sme: 'მცირე ბიზნესი, მობილურით', warm_cv: 'CV უკვე მიიღეს', ...Object.fromEntries(Object.entries(tiers).filter(([key]) => key !== 'all')) }} /></select></Field>
          </div>
        </details>
        <div className="ac-count-line">
          <span>{leadsReady ? <>ნაპოვნია: <strong>{leads.length}</strong></> : 'კომპანიები იტვირთება…'}</span>
          {activeLeadFilters > 0 && <button type="button" className="ac-link" onClick={clearLeadFilters}>ფილტრების მოხსნა ({activeLeadFilters})</button>}
        </div>
        {leadsReady && !leads.length && <p className="ac-empty">ამ ფილტრებით კომპანია ვერ მოიძებნა.</p>}
        {leads.length > 0 && <div className="ac-card ac-list">{leads.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE).map(lead => <LeadRow key={`${lead.employerKey}:${lead.work?.version ?? 0}`} lead={lead} operators={data.operators} busy={busy} mutate={mutate} />)}</div>}
        <Pagination total={leads.length} page={safePage} onPage={setPage} />
      </section>

      {tab === 'emails' && <section className="ac-stack" aria-label="წერილები" aria-busy={!emailsData && !emailError}>
        <div className="ac-segments" aria-label="ვის მივწეროთ">
          {CALL_EMAIL_SEGMENTS.map(segment => <button type="button" key={segment} aria-pressed={emailSegment === segment} onClick={() => {
            if (segment !== emailSegment) { setEmailSegment(segment); setEmailsData(null); setEmailError(''); setCopied(''); }
          }}>{emailSegmentNames[segment]} <span>{emailsData?.counts[segment] ?? '…'}</span></button>)}
        </div>
        <div className="ac-filters">
          <Field label="ძებნა" wide><input type="search" placeholder="კომპანია, ელფოსტა ან საკონტაქტო პირი" value={emailSearch} onChange={event => { setEmailSearch(event.target.value); setCopied(''); }} /></Field>
          <Field label="წერილი"><select value={emailFilters.emailStatus} onChange={event => changeEmailFilter('emailStatus', event.target.value)}><Options values={{ unsent: 'ჯერ არ გაგზავნილა', sent: 'გაგზავნილია', all: 'ყველა' }} /></select></Field>
        </div>
        <details className="ac-more" open={moreEmailFilters > 0 || undefined}>
          <summary>სხვა ფილტრები{moreEmailFilters > 0 && <b>{moreEmailFilters}</b>}</summary>
          <div className="ac-filters">
            <Field label="გამოქვეყნდა"><select value={emailFilters.dateFilter} onChange={event => changeEmailFilter('dateFilter', event.target.value)}><Options values={dates} /></select></Field>
            <Field label="წყარო"><select value={emailFilters.source} onChange={event => changeEmailFilter('source', event.target.value)}><Options values={sourceOptions} /></select></Field>
            <Field label="ტიპი"><select value={emailFilters.entityType} onChange={event => changeEmailFilter('entityType', event.target.value)}><Options values={{ all: 'ყველა', ...entityNames }} /></select></Field>
            <Field label="პრიორიტეტი"><select value={emailFilters.tier} onChange={event => changeEmailFilter('tier', event.target.value)}><Options values={tiers} /></select></Field>
          </div>
        </details>
        <div className="ac-count-line">
          <span>{emailsData ? <>ნაპოვნია: <strong>{emailRows.length}</strong></> : !emailError && 'იტვირთება…'}</span>
          {activeEmailFilters > 0 && <button type="button" className="ac-link" onClick={() => { setEmailSearch(''); setEmailSegment('all_eligible'); setEmailFilters({ source: 'all', dateFilter: 'all', entityType: 'all', tier: 'all', emailStatus: 'unsent' }); setEmailReload(value => value + 1); setEmailsData(null); setEmailError(''); setCopied(''); }}>ფილტრების მოხსნა ({activeEmailFilters})</button>}
          <span className="ac-count-actions">
            {emailRows.length > 0
              ? <a className="ac-button" href={`/api/admin/calls/emails?${emailCsvParams}`} download>CSV ფაილი</a>
              : <button type="button" disabled>CSV ფაილი</button>}
            <button type="button" disabled={!emailRows.length} onClick={() => void copy([...new Set(emailRows.map(row => row.email.trim().toLowerCase()))].join('\n'), 'emails')}>{copied === 'emails' ? 'დაკოპირდა' : 'მისამართების კოპირება'}</button>
            <button type="button" className="ac-primary" disabled={busy || !unsentKeys.length} onClick={() => {
              if (window.confirm(`მოვნიშნოთ, რომ წერილი გაეგზავნა ${unsentKeys.length} კომპანიას?\n\nსისტემა წერილს თვითონ არ აგზავნის: ეს მხოლოდ აღრიცხავს, რომ თქვენ უკვე გაგზავნეთ.`))
                void markEmails(unsentKeys, true);
            }}>ყველა გაგზავნილად ({unsentKeys.length})</button>
          </span>
        </div>
        {emailError && <p className="ac-error" role="alert">{emailError}</p>}
        {emailsData && <p className="ac-muted">სიაში არ შედის „აღარ დაურეკოთ“ და „უარი“ ({emailsData.excludedDncOrRejected}), დაბლოკილი ან წაშლილი კომპანიები ({emailsData.excludedSuppressed}). ერთი მისამართი ერთხელ ჩანს. CSV-ში მოხვდება ზუსტად ეს სია.</p>}
        {emailsData && !emailRows.length && <p className="ac-empty">ამ ფილტრებით წერილის ადრესატი ვერ მოიძებნა.</p>}
        {emailRows.length > 0 && <ul className="ac-card ac-list ac-mails">{emailRows.slice(safeEmailPage * PAGE_SIZE, (safeEmailPage + 1) * PAGE_SIZE).map(row => <li key={row.email}>
          <div className="ac-mail-who">
            <strong className="ac-email-address">{row.email}</strong>
            <span>{row.company}{(row.contactName || row.contactRole) && ` · ${[row.contactName, row.contactRole].filter(Boolean).join(', ')}`}</span>
          </div>
          <p className="ac-muted">
            {[`${tierName(row.tier)}`, row.entityType !== 'company' ? entityNames[row.entityType] : null, row.outcome ? outcomeName(row.outcome) : null, `${row.activeJobsCount} აქტიური ვაკანსია`, row.sentCvs > 0 ? `CV: ${row.sentCvs}` : null, `გამოქვეყნდა: ${row.latestDatePosted ? adminDate(row.latestDatePosted) : '—'}`, row.sources.length ? row.sources.join(', ') : null].filter(Boolean).join(' · ')}
          </p>
          <div className="ac-mail-state">
            <span>{row.emailOutreachSentAt ? `გაიგზავნა ${adminTime(row.emailOutreachSentAt)}${row.emailOutreachSentBy ? `, ${row.emailOutreachSentBy}` : ''}` : 'არ გაგზავნილა'}</span>
            <button type="button" disabled={busy} aria-label={`${row.company}: ${row.emailOutreachSentAt ? 'მონიშვნის მოხსნა' : 'მონიშვნა, რომ გაიგზავნა'}`} onClick={() => void markEmails([row.employerKey], !row.emailOutreachSentAt)}>{row.emailOutreachSentAt ? 'მოხსნა' : 'გაიგზავნა'}</button>
          </div>
        </li>)}</ul>}
        <Pagination total={emailRows.length} page={safeEmailPage} onPage={setEmailPage} />
      </section>}

      <section hidden={tab !== 'settings'} aria-label="პარამეტრები">
        <Settings key={data.settings.version} settings={data.settings} busy={busy} mutate={mutate} />
      </section>
    </>}
  </div>;
}
