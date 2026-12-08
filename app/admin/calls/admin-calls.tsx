'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type SyntheticEvent } from 'react';
import { adminDate, adminTime } from '@/lib/admin-format';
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
  type CallLeadEvent,
  type CallLeadItem,
  type CallOperatorPublic,
  type CallOperatorRole,
  type CallQueueSettings,
} from '@/lib/call-center';
import './admin-calls.css';

const PAGE_SIZE = 100;
function Pagination({ total, page, onPage }: { total: number; page: number; onPage: (page: number) => void }) {
  const totalPages = Math.ceil(total / PAGE_SIZE);
  if (total <= PAGE_SIZE) return null;
  return <nav className="ac-pagination" aria-label="გვერდები">
    <button type="button" disabled={page === 0} onClick={() => onPage(page - 1)}>წინა</button>
    <span>გვერდი {page + 1} / {totalPages} ({page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} / {total})</span>
    <button type="button" disabled={page >= totalPages - 1} onClick={() => onPage(page + 1)}>შემდეგი</button>
  </nav>;
}

type Mutation = (body: Record<string, unknown>) => Promise<boolean>;
const emailSegmentNames: Record<CallEmailSegment, string> = {
  hot_email: 'ცხელი / მაღალი (50+)', warm_cv_email: 'თბილი და CV', email_only: 'მხოლოდ ელფოსტით',
  all_eligible: 'ყველა დაშვებული', presentation: 'პრეზენტაცია უნდა',
  interested: 'დაინტერესდა', no_answer: 'არ უპასუხა', new_with_email: 'ახალი ელფოსტით',
};
const roleNames: Record<CallOperatorRole, string> = { operator: 'ოპერატორი', supervisor: 'ზედამხედველი' };
const eventNames: Record<CallLeadEvent['eventType'], string> = {
  email_outreach_marked: 'შეთავაზების ელფოსტა აღრიცხა',
  claimed: 'ლიდი აიყვანა', reassigned: 'ლიდი გადაანაწილა', released: 'ლიდი გაათავისუფლა',
  outcome_saved: 'ზარის შედეგი შეინახა', note_updated: 'შენიშვნა განაახლა',
  urgent_toggled: 'სასწრაფო მონიშვნა შეცვალა', dnc_toggled: 'დაკავშირების შეზღუდვა შეცვალა',
};

const entityNames = { company: 'კომპანია', individual: 'კერძო პირი', unknown: 'დაუზუსტებელი' };
const dates = { all: 'ყველა', today: 'დღეს', yesterday: 'გუშინ', last7d: 'ბოლო 7 დღე' };
const tiers = { all: 'ყველა', A: 'A — ცხელი', B: 'B — მაღალი', C: 'C — საშუალო', D: 'D — დაბალი' };
function Options({ values }: { values: Record<string, string> }) {
  return Object.entries(values).map(([value, label]) => <option key={value} value={value}>{label}</option>);
}
function tierClass(tier: string) { return tier.startsWith('A') ? 'ac-danger' : tier.startsWith('B') ? 'ac-warning' : 'ac-blue'; }
function outcomeClass(outcome: string | null | undefined) {
  return ['შეკვეთა / დათანხმდა', 'დაინტერესდა'].includes(outcome ?? '') ? 'ac-success'
    : ['უარი', 'არასწორი ნომერი', 'აღარ დავუკავშირდეთ'].includes(outcome ?? '') ? 'ac-danger' : 'ac-warning';
}

function Roles() {
  return CALL_OPERATOR_ROLES.map(role => <option key={role} value={role}>{roleNames[role]}</option>);
}

function Events({ events }: { events: CallLeadEvent[] }) {
  if (!events.length) return <p className="ac-muted">მოქმედებები ჯერ არ არის.</p>;
  return <ol className="ac-events">{events.map(event => <li key={event.id}>
    <div className="ac-inline"><time dateTime={event.createdAt}>{adminTime(event.createdAt)}</time><strong>{event.actorName}</strong><span>{eventNames[event.eventType]}</span></div>
    {(event.outcome || event.rejectionReason) && <p>{[event.outcome, event.rejectionReason].filter(Boolean).join(" · ")}</p>}
    {event.followupAt && <p>გადარეკვა: {adminTime(event.followupAt)}</p>}
    {event.nextStep && <p>შემდეგი მოქმედება: {event.nextStep}</p>}
    {event.note && <p className="ac-note">{event.note}</p>}
  </li>)}</ol>;
}

function OperatorRow({ operator, stats, busy, mutate }: {
  operator: CallOperatorPublic;
  stats: AdminCallsOverviewResponse['operatorStats'][number] | undefined;
  busy: boolean;
  mutate: Mutation;
}) {
  const [name, setName] = useState(operator.displayName);
  const [role, setRole] = useState(operator.role);
  const [enabled, setEnabled] = useState(operator.enabled);
  return <form className="ac-card ac-stack" onSubmit={event => {
    event.preventDefault();
    void mutate({ action: 'update-operator', id: operator.id, displayName: name, role, enabled, expectedVersion: operator.version });
  }}>
    <div className="ac-inline"><strong>{operator.username}</strong><span className="ac-muted">მიმაგრებული ლიდები: {stats?.assigned ?? 0} · დღევანდელი ზარები: {stats?.callsToday ?? 0}</span></div>
    <div className="ac-fields">
      <label>სახელი და გვარი<input required minLength={2} maxLength={80} value={name} onChange={event => setName(event.target.value)} /></label>
      <label>როლი<select value={role} onChange={event => setRole(event.target.value as CallOperatorRole)}><Roles /></select></label>
      <label className="ac-check"><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} />აქტიურია</label>
    </div>
    <p className="ac-muted">ბოლო შესვლა: {operator.lastLoginAt ? adminTime(operator.lastLoginAt) : 'ჯერ არ შესულა'}. გათიშვის შენახვა მყისიერად წყვეტს აქტიურ სესიას.</p>
    <div className="ac-inline">
      <button disabled={busy} type="submit">შენახვა</button>
      <button disabled={busy} type="button" onClick={() => {
        if (window.confirm(`განვაახლოთ ${operator.displayName}-ის პაროლი? ძველი პაროლი აღარ იმუშავებს და აქტიური სესიები შეწყდება.`))
          void mutate({ action: 'reset-password', id: operator.id, expectedVersion: operator.version });
      }}>პაროლის განახლება</button>
    </div>
  </form>;
}

function LeadRow({ lead, operators, busy, mutate }: { lead: CallLeadItem; operators: CallOperatorPublic[]; busy: boolean; mutate: Mutation }) {
  const [assignee, setAssignee] = useState(lead.work?.assignedOperatorId ?? '');
  const current = operators.find(operator => operator.id === lead.work?.assignedOperatorId);
  const change = (fields: Record<string, unknown>) => mutate({ action: 'update-lead', employerKey: lead.employerKey, expectedVersion: lead.work?.version ?? 0, ...fields });
  return <article className="ac-card ac-stack">
    <div className="ac-inline ac-between"><h3>{lead.company}</h3><span className={lead.isUrgent ? 'ac-badge ac-urgent' : 'ac-badge'}>{lead.priorityLabel}</span></div>
    <p>{lead.phones.length ? lead.phones.join(' · ') : 'ტელეფონი არ არის'} · {lead.activeJobsCount ? `${lead.activeJobsCount} აქტიური ვაკანსია` : 'დახურულია'}</p>
    <div className="ac-inline ac-badges">
      <span className={`ac-badge ${tierClass(lead.tier)}`}>{lead.tier} · {lead.score}</span>
      <span className={`ac-badge ${lead.phones.length ? 'ac-blue' : 'ac-violet'}`}>{lead.phones.length ? 'ტელეფონით' : lead.contactChannel === 'email_only' ? 'მხოლოდ ელფოსტა' : 'უკონტაქტო'}</span>
      {lead.entityType !== 'company' && <span className="ac-badge ac-violet">{entityNames[lead.entityType]}</span>}
      <span className={`ac-badge ${outcomeClass(lead.work?.outcome)}`}>{lead.work?.outcome ?? 'შედეგი ჯერ არ არის'}</span>
      <span className={`ac-badge ${lead.work?.emailOutreachSentAt ? 'ac-success' : 'ac-warning'}`}>{lead.work?.emailOutreachSentAt ? 'ელფოსტა გაგზავნილია' : 'ელფოსტა გაუგზავნელია'}</span>
    </div>
    {lead.duplicatePhoneCompanies.length > 0 && <div className="ac-feedback ac-warning">
      <strong>{lead.duplicatePhoneContacted ? 'ამ ნომერზე ზარი უკვე დაფიქსირებულია' : 'ნომერი სხვა ჩანაწერშიც არის'}</strong>
      {lead.duplicatePhoneCompanies.map(other => <p key={`${other.employerKey}:${other.phone}`}>{other.company} · {other.phone} · {other.outcome ?? 'შედეგი არ არის'}{other.lastCallAt && ` · ${adminTime(other.lastCallAt)}`}{other.assignedActorLabel && ` · ${other.assignedActorLabel}`}{other.doNotContact && ' · აღარ დავუკავშირდეთ'}</p>)}
    </div>}
    <p className="ac-muted">წყაროები: {lead.sourceLabels.join(', ') || '—'} · ნახვა (30დ): {lead.views30d} · CV: {lead.sentCvs} · გადახდილი: {lead.paidInvoices}</p>
    <p className="ac-muted">გამოქვეყნდა: {lead.latestDatePosted ? adminDate(lead.latestDatePosted) : '—'} · {lead.emails.join(' · ')}</p>
    <p className="ac-muted">შედეგი: {lead.work?.outcome ?? 'ჯერ არ არის'}{lead.work?.rejectionReason && ` · ${lead.work.rejectionReason}`}{lead.work?.followupAt && <> · გადარეკვა: {adminTime(lead.work.followupAt)}</>}</p>
    <div className="ac-lead-meta ac-muted">
      {(lead.work?.attemptCount ?? 0) > 0 && <p>მცდელობა: {lead.work?.attemptCount}{(lead.work?.noAnswerCount ?? 0) >= 3 && ` · უპასუხო: ${lead.work?.noAnswerCount}`}</p>}
      {(lead.work?.contactName || lead.work?.contactRole || lead.work?.contactEmail?.trim()) && <p>საკონტაქტო: {[lead.work.contactName, lead.work.contactRole, lead.work.contactEmail?.trim()].filter(Boolean).join(' · ')}</p>}
    </div>
    <p>მიმაგრებულია: {lead.work?.assignedIsAdmin ? lead.work.assignedActorLabel || 'ადმინი' : (current?.displayName ?? lead.work?.assignedActorLabel) || 'თავისუფალია'}</p>
    <form className="ac-inline" onSubmit={event => {
      event.preventDefault();
      void mutate({ action: 'reassign-lead', employerKey: lead.employerKey, operatorId: assignee || null, expectedVersion: lead.work?.version ?? 0 });
    }}>
      <div className="ac-grow ac-assignment"><label htmlFor={`ac-assign-${lead.employerKey}`}>გადანაწილება</label><select id={`ac-assign-${lead.employerKey}`} value={assignee} onChange={event => setAssignee(event.target.value)}>
        <option value="">თავისუფალი</option>
        {current && !current.enabled && <option value={current.id} disabled>{current.displayName} (გათიშულია)</option>}
        {operators.filter(operator => operator.enabled).map(operator => <option key={operator.id} value={operator.id}>{operator.displayName}</option>)}
      </select></div>
      <button type="submit" disabled={busy || (!!assignee && !operators.some(operator => operator.id === assignee && operator.enabled))}>გადანაწილება</button>
    </form>
    <details><summary>ისტორია და სწრაფი მოქმედებები</summary>
      <div className="ac-inline ac-detail-actions">
        <button type="button" disabled={busy} aria-pressed={!!lead.work?.isUrgent} onClick={() => void change({ isUrgent: !lead.work?.isUrgent })}>{lead.work?.isUrgent ? 'სასწრაფო მონიშვნის მოხსნა' : 'სასწრაფოდ მონიშვნა'}</button>
        <button type="button" disabled={busy} aria-pressed={!!lead.work?.doNotContact} onClick={() => void change({ doNotContact: !lead.work?.doNotContact })}>{lead.work?.doNotContact ? 'დაკავშირების შეზღუდვის მოხსნა' : 'აღარ დავუკავშირდეთ'}</button>
      </div>
      <Events events={lead.events} />
    </details>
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
    <h2>რიგის პარამეტრები</h2>
    <label>ახალი ვაკანსიების ფანჯარა (დღეები)<input required type="number" min={1} max={90} step={1} value={days} onChange={event => setDays(Number(event.target.value))} /></label>
    <label className="ac-check"><input type="checkbox" checked={phone} onChange={event => setPhone(event.target.checked)} />ტელეფონის გარეშე ახალი კომპანიების დამალვა</label>
    <label>ოპერატორების ზარის მინიშნება<textarea rows={4} maxLength={10000} value={hint} onChange={event => setHint(event.target.value)} /></label>
    <div><button disabled={busy} type="submit">პარამეტრების შენახვა</button></div>
  </form>;
}

export function AdminCalls() {
  const [data, setData] = useState<AdminCallsOverviewResponse | null>(null);
  const [tab, setTab] = useState('operators');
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
  const activeLeadFilters = [search.trim(), ...[status, owner, channel, entity, date, source, heat].map(value => value !== 'all')].filter(Boolean).length;
  const activeEmailFilters = [emailSearch.trim(), emailSegment !== 'all_eligible', emailFilters.emailStatus !== 'unsent', ...[emailFilters.source, emailFilters.dateFilter, emailFilters.entityType, emailFilters.tier].map(value => value !== 'all')].filter(Boolean).length;

  const emailQuery = new URLSearchParams({ segment: emailSegment, ...emailFilters }).toString();
  const changeEmailFilter = (key: keyof typeof emailFilters, value: string) => {
    setEmailFilters(previous => ({ ...previous, [key]: value }));
    setEmailsData(null); setEmailError(''); setCopied('');
  };
  const refresh = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch('/api/admin/calls', { cache: 'no-store', signal });
    if (response.status === 401) { window.location.assign('/admin'); return; }
    if (!response.ok) throw new Error('მონაცემები ვერ ჩაიტვირთა. სცადეთ ხელახლა.');
    setData(await response.json() as AdminCallsOverviewResponse);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/admin/calls', { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (controller.signal.aborted) return;
        if (response.status === 401) { window.location.assign('/admin'); return; }
        if (!response.ok) throw new Error('მონაცემები ვერ ჩაიტვირთა.');
        const overview = await response.json() as AdminCallsOverviewResponse;
        if (!controller.signal.aborted) setData(overview);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('მონაცემები ვერ ჩაიტვირთა. სცადეთ ხელახლა.');
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (tab !== 'emails') return;
    const controller = new AbortController();
    void fetch(`/api/admin/calls/emails?${emailQuery}`, { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (controller.signal.aborted) return;
        if (response.status === 401) { window.location.assign('/admin'); return; }
        if (!response.ok) throw new Error('ელფოსტები ვერ ჩაიტვირთა.');
        const result = await response.json() as AdminCallEmailsResponse;
        if (!controller.signal.aborted) setEmailsData(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setEmailError('ელფოსტები ვერ ჩაიტვირთა. სცადეთ განახლება.');
      });
    return () => controller.abort();
  }, [tab, emailQuery, emailReload]);
  const reload = async () => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    if (tab === 'emails') { setEmailsData(null); setEmailError(''); setCopied(''); setEmailReload(value => value + 1); }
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
      setMessage('ცვლილება შენახულია.');
      await refresh();
      return true;
    } catch {
      setError(saved ? 'ცვლილება შენახულია, მაგრამ სია ვერ განახლდა. დააჭირეთ განახლებას.' : 'მოქმედება ვერ დასრულდა. განაახლეთ სია და გადაამოწმეთ შედეგი ხელახლა ცდამდე.');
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
        if (!response.ok) throw new Error('აღრიცხვა ვერ დასრულდა. განაახლეთ სია და გადაამოწმეთ შედეგი.');
        saved = true;
      }
      setMessage(sent ? 'შეთავაზების გაგზავნა აღრიცხულია. სისტემა ელფოსტას ავტომატურად არ აგზავნის.' : 'გაგზავნის მონიშვნა მოხსნილია.');
      await refresh();
    } catch {
      setError(saved ? 'ცვლილებები ნაწილობრივ შენახულია. გადაამოწმეთ განახლებული სია.' : 'აღრიცხვა ვერ დასრულდა. განაახლეთ სია და გადაამოწმეთ შედეგი.');
    } finally {
      setEmailsData(null); setEmailError(''); setEmailReload(value => value + 1);
      lock.current = false; setBusy(false);
    }
  };
  const copy = async (text: string, kind: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(kind); }
    catch { setError('კოპირება ვერ მოხერხდა. მონიშნეთ და დააკოპირეთ ტექსტი ხელით.'); }
  };
  const create = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    if (await mutate({ action: 'create-operator', displayName: fields.get('displayName'), username: fields.get('username'), role: fields.get('role') })) form.reset();
  };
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
  const sourceOptions = Object.fromEntries(['all', ...new Set(data?.leads.flatMap(lead => lead.sourceLabels) ?? [])].map(value => [value, value === 'all' ? 'ყველა' : value]));
  const unsentKeys = [...new Set(emailRows.filter(row => !row.emailOutreachSentAt).map(row => row.employerKey))];
  return <div className="admin-calls ac-stack" aria-busy={busy}>
    <section className="ac-card ac-link-banner" aria-label="საერთო სამუშაო ბმული">
      <h2>საერთო სამუშაო ბმული</h2><a className="ac-url" href="/calls" target="_blank" rel="noreferrer">{url}</a>
      <div className="ac-inline"><button type="button" onClick={() => void copy(url, 'link')}>{copied === 'link' ? 'დაკოპირდა' : 'ბმულის კოპირება'}</button><a href="/calls" target="_blank" rel="noreferrer">ზარების რიგის გახსნა ↗</a></div>
    </section>
    <div className="ac-inline ac-between"><span className="ac-muted">{data ? `განახლდა: ${adminTime(data.generatedAt)}` : 'მონაცემების ჩატვირთვა'}</span><button type="button" disabled={busy} onClick={() => void reload()}>განახლება</button></div>
    {error && <p className="ac-feedback ac-error" role="alert">{error}</p>}
    <output className="ac-live">{message}</output>
    {data && <>
      <dl className="ac-stats">
        <div className="ac-blue"><dt>დასარეკები</dt><dd>{data.stats.new}</dd><small>ტელეფონით</small></div>
        <div className="ac-violet"><dt>მუშაობაში</dt><dd>{data.stats.working}</dd></div>
        <div className="ac-warning"><dt>გადასარეკები დღეს / ხვალ</dt><dd>{data.stats.today}</dd><small>ხვალ: {data.stats.tomorrow}</small>{data.stats.overdue > 0 && <span className="ac-badge ac-danger">ვადაგადაცილებული: {data.stats.overdue}</span>}</div>
        <div className="ac-blue"><dt>დაფიქსირებული ზარები დღეს</dt><dd>{data.stats.callsToday}</dd><small>უპასუხა {data.stats.answeredToday} · დაინტერესდა {data.stats.interestedToday}</small></div>
        <div className="ac-violet"><dt>გაუგზავნელი ელფოსტები</dt><dd>{data.stats.emailsUnsent}</dd></div>
        <div className="ac-success"><dt>შეკვეთა</dt><dd>{data.stats.won}</dd></div>
      </dl>
      <div className="ac-tabs" aria-label="მართვის განყოფილებები">{[['operators', 'ოპერატორები'], ['leads', 'ლიდები და გადანაწილება'], ['settings', 'პარამეტრები და ისტორია'], ['emails', 'ელფოსტები და ექსპორტი']].map(([value, label]) => <button type="button" key={value} aria-pressed={tab === value} onClick={() => { if (value !== tab) { setEmailsData(null); setEmailError(''); setCopied(''); setTab(value); } }}>{label}</button>)}</div>
      <section hidden={tab !== 'operators'} className="ac-stack" aria-label="ოპერატორები">
        <section className="ac-card ac-stack" aria-label="თანამშრომლების დღის შეჯამება">
          <h2>თანამშრომლების დღის შეჯამება</h2>
          <p className="ac-muted">მაჩვენებლები ეფუძნება თანამშრომლის მიერ სისტემაში დაფიქსირებულ ზარებს.</p>
          <div className="ac-operator-summary">{data.operatorStats.map(operator => <article className="ac-summary-card" key={operator.id}>
            <h3>{operator.displayName}</h3>
            <dl className="ac-summary-values">
              <div><dt>მიმაგრებული</dt><dd>{operator.assigned}</dd></div>
              <div><dt>დაფიქსირებული ზარი დღეს</dt><dd>{operator.callsToday}</dd></div>
              <div><dt>უპასუხა</dt><dd>{operator.answeredToday}</dd></div>
              <div><dt>დაინტერესდა</dt><dd>{operator.interestedToday}</dd></div>
              <div><dt>შეთანხმდა</dt><dd>{operator.wonToday}</dd></div>
              <div><dt>გადასარეკი დღეს</dt><dd>{operator.callbacksDue}</dd></div>
            </dl>
            <p className="ac-muted">ბოლო აქტივობა: {operator.lastActivityAt ? adminTime(operator.lastActivityAt) : '—'}</p>
          </article>)}</div>
        </section>
        <form className="ac-card ac-stack" onSubmit={event => void create(event)}>
          <h2>ოპერატორის დამატება</h2><div className="ac-fields">
            <label>სახელი და გვარი<input name="displayName" required minLength={2} maxLength={80} autoComplete="off" /></label>
            <label>მომხმარებლის სახელი<input name="username" required minLength={3} maxLength={64} pattern={'[a-z0-9][a-z0-9._\\-]*'} autoCapitalize="none" autoComplete="off" spellCheck={false} /><small>ლათინური პატარა ასოები, ციფრები, ., _, -; დაიწყეთ ასოთი ან ციფრით, მინიმუმ 3 სიმბოლო</small></label>
            <label>როლი<select name="role"><Roles /></select></label>
          </div><div><button type="submit" disabled={busy}>ოპერატორის დამატება</button></div>
        </form>
        {credentials && <section className="ac-card ac-credentials ac-stack" aria-label="ერთჯერადი წვდომის მონაცემები">
          <h2>ერთჯერადი წვდომის მონაცემები</h2><p>მომხმარებელი: <code>{credentials.username}</code></p><p>დროებითი პაროლი: <code>{credentials.password}</code></p><p className="ac-url">{url}</p>
          <p>პაროლი მხოლოდ ამ ბარათში ჩანს. პირველ შესვლაზე ოპერატორმა აუცილებლად უნდა შეცვალოს იგი.</p>
          <div className="ac-inline"><button type="button" onClick={() => void copy(`მომხმარებელი: ${credentials.username}\nდროებითი პაროლი: ${credentials.password}\nბმული: ${url}`, 'credentials')}>{copied === 'credentials' ? 'დაკოპირდა' : 'მონაცემების კოპირება'}</button><button type="button" onClick={() => setCredentials(null)}>დახურვა</button></div>
        </section>}
        {!data.operators.length && <p className="ac-muted">ოპერატორები ჯერ არ დამატებულა.</p>}
        {data.operators.map(operator => <OperatorRow key={`${operator.id}:${operator.version}`} operator={operator} stats={data.operatorStats.find(item => item.id === operator.id)} busy={busy} mutate={mutate} />)}
      </section>
      <section hidden={tab !== 'leads'} className="ac-stack" aria-label="ლიდები და გადანაწილება">
        <h2>სრული ბაზა</h2>
        <div className="ac-fields ac-filters"><label>განმთავსებელი, ნომერი, ელფოსტა, საკონტაქტო პირი<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
          <label>არხი<select value={channel} onChange={event => setChannel(event.target.value)}><Options values={{ all: 'ყველა', phone: 'ტელეფონით', email_only: 'მხოლოდ ელფოსტით', none: 'უკონტაქტო' }} /></select></label>
          <label>ტიპი<select value={entity} onChange={event => setEntity(event.target.value)}><Options values={{ all: 'ყველა', ...entityNames }} /></select></label>
          <label>გამოქვეყნების თარიღი<select value={date} onChange={event => setDate(event.target.value as CallDateFilter)}><Options values={dates} /></select></label>
          <label>წყარო<select value={source} onChange={event => setSource(event.target.value)}><Options values={sourceOptions} /></select></label>
          <label>Excel სიცხე / პრესეტი<select value={heat} onChange={event => setHeat(event.target.value)}><Options values={{ all: 'ყველა', quick_sme: 'სწრაფი SME', warm_cv: 'თბილი და CV', ...Object.fromEntries(Object.entries(tiers).filter(([key]) => key !== 'all')) }} /></select></label>
          <label>სამუშაო სტატუსი<select value={status} onChange={event => setStatus(event.target.value)}><option value="all">ყველა</option><option value="new">დასარეკები</option><option value="working">მუშაობაში</option><option value="today">დღეს გადასარეკი</option><option value="tomorrow">ხვალ გადასარეკი</option><option value="closed">დასრულებული</option><option value="won">შეკვეთა / დათანხმდა</option></select></label>
          <label>ოპერატორი<select value={owner} onChange={event => setOwner(event.target.value)}><option value="all">ყველა</option><option value="free">თავისუფალი</option><option value="admin">ადმინი</option>{data.operators.map(operator => <option key={operator.id} value={operator.id}>{operator.displayName}{!operator.enabled ? ' (გათიშულია)' : ''}</option>)}</select></label>
        </div>
        {activeLeadFilters > 0 && <button className="ac-clear-filters" type="button" onClick={() => { setSearch(''); setStatus('all'); setOwner('all'); setChannel('all'); setEntity('all'); setDate('all'); setSource('all'); setHeat('all'); }}>ფილტრების გასუფთავება ({activeLeadFilters})</button>}
        <p className="ac-muted">ნაპოვნია: {leads.length}</p>
        {!leads.length && <p>არჩეული ფილტრებით ლიდები ვერ მოიძებნა.</p>}
        {leads.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE).map(lead => <LeadRow key={`${lead.employerKey}:${lead.work?.version ?? 0}`} lead={lead} operators={data.operators} busy={busy} mutate={mutate} />)}
        <Pagination total={leads.length} page={safePage} onPage={setPage} />
      </section>
      {tab === 'emails' && <section className="ac-stack" aria-label="ელფოსტები და ექსპორტი" aria-busy={!emailsData && !emailError}>
        <div className="ac-inline" aria-label="ელფოსტების სეგმენტები">
          {CALL_EMAIL_SEGMENTS.map(segment => <button type="button" key={segment} aria-pressed={emailSegment === segment} onClick={() => {
            if (segment !== emailSegment) { setEmailSegment(segment); setEmailsData(null); setEmailError(''); setCopied(''); }
          }}>{emailSegmentNames[segment]} ({emailsData?.counts[segment] ?? '…'})</button>)}
        </div>
        <div className="ac-fields ac-filters">
          <label>გამოქვეყნების თარიღი<select value={emailFilters.dateFilter} onChange={event => changeEmailFilter('dateFilter', event.target.value)}><Options values={dates} /></select></label>
          <label>წყარო<select value={emailFilters.source} onChange={event => changeEmailFilter('source', event.target.value)}><Options values={sourceOptions} /></select></label>
          <label>ტიპი<select value={emailFilters.entityType} onChange={event => changeEmailFilter('entityType', event.target.value)}><Options values={{ all: 'ყველა', ...entityNames }} /></select></label>
          <label>სიცხე<select value={emailFilters.tier} onChange={event => changeEmailFilter('tier', event.target.value)}><Options values={tiers} /></select></label>
          <label>გაგზავნის სტატუსი<select value={emailFilters.emailStatus} onChange={event => changeEmailFilter('emailStatus', event.target.value)}><Options values={{ unsent: 'გაუგზავნელი', sent: 'გაგზავნილი', all: 'ყველა' }} /></select></label>
        </div>
        {activeEmailFilters > 0 && <button className="ac-clear-filters" type="button" onClick={() => { setEmailSearch(''); setEmailSegment('all_eligible'); setEmailFilters({ source: 'all', dateFilter: 'all', entityType: 'all', tier: 'all', emailStatus: 'unsent' }); setEmailReload(value => value + 1); setEmailsData(null); setEmailError(''); setCopied(''); }}>ფილტრების გასუფთავება ({activeEmailFilters})</button>}
        {emailError && <p className="ac-feedback ac-error" role="alert">{emailError}</p>}
        {!emailsData && !emailError && <output>ელფოსტები იტვირთება…</output>}
        {emailsData && <p className="ac-muted">ავტომატურად გამორიცხულია „აღარ დავუკავშირდეთ“ და „უარი“ ({emailsData.excludedDncOrRejected}), ასევე დაბლოკილი/ამოღებული კომპანიები ({emailsData.excludedSuppressed}); ელფოსტები დედუპლიცირებულია.</p>}
        <div className="ac-inline ac-email-actions">
          <label className="ac-grow">კომპანია, ელფოსტა ან კონტაქტი<input type="search" value={emailSearch} onChange={event => { setEmailSearch(event.target.value); setCopied(''); }} /></label>
          {emailRows.length > 0
            ? <a className="ac-btn-primary" href={`/api/admin/calls/emails?${emailCsvParams}`} download>CSV ჩამოტვირთვა ({emailRows.length})</a>
            : <button className="ac-btn-primary" type="button" disabled>CSV ჩამოტვირთვა (0)</button>}
          <button type="button" disabled={!emailRows.length} onClick={() => void copy([...new Set(emailRows.map(row => row.email.trim().toLowerCase()))].join('\n'), 'emails')}>ელფოსტების კოპირება</button>
          <output className="ac-live">{copied === 'emails' ? 'დაკოპირდა' : ''}</output>
        </div>
        <p className="ac-muted">CSV შეიცავს სრულ გაფილტრულ სიას (სეგმენტი, ფილტრები და ძებნა); სისტემა წერილებს ავტომატურად არ აგზავნის.</p>
        <button type="button" disabled={busy || !unsentKeys.length} onClick={() => void markEmails(unsentKeys, true)}>გაფილტრული გაუგზავნელების აღრიცხვა — შეთავაზება გაგზავნილია ({unsentKeys.length})</button>
        {emailsData && <output>ნაპოვნია: {emailRows.length}</output>}
        {emailsData && !emailRows.length && <p>არჩეული ფილტრებით ელფოსტები ვერ მოიძებნა.</p>}
        <ul className="ac-email-list">{emailRows.slice(safeEmailPage * PAGE_SIZE, (safeEmailPage + 1) * PAGE_SIZE).map(row => <li className="ac-card ac-email-row" key={row.email}>
          <div className="ac-stack">
            <div className="ac-inline"><span className={`ac-badge ${tierClass(row.tier)}`}>{row.tier}</span><span className="ac-badge ac-violet">{entityNames[row.entityType]}</span></div>
            <span className={`ac-badge ${row.emailOutreachSentAt ? 'ac-success' : 'ac-warning'}`}>{row.emailOutreachSentAt ? `გაგზავნილია · ${adminTime(row.emailOutreachSentAt)} · ${row.emailOutreachSentBy}` : 'გაუგზავნელი'}</span>
            <strong className="ac-email-address">{row.email}</strong><p>{row.company}</p></div>
          <div className="ac-lead-meta ac-muted">
            {(row.contactName || row.contactRole) && <p>საკონტაქტო: {[row.contactName, row.contactRole].filter(Boolean).join(' · ')}</p>}
            {row.outcome && <p>შედეგი: {row.outcome}</p>}
            <p>გამოქვეყნდა: {row.latestDatePosted ? adminDate(row.latestDatePosted) : '—'}</p>
            <p>აქტიური ვაკანსიები: {row.activeJobsCount}</p>
            {row.sources.length > 0 && <p>წყარო: {row.sources.join(', ')}</p>}
            {row.sentCvs > 0 && <p>CV: {row.sentCvs}</p>}
          </div>
            <button type="button" disabled={busy} aria-label={`${row.company}: ${row.emailOutreachSentAt ? 'გაგზავნის მონიშვნის მოხსნა' : 'შეთავაზება გაგზავნილია'}`} onClick={() => void markEmails([row.employerKey], !row.emailOutreachSentAt)}>{row.emailOutreachSentAt ? 'მოხსნა' : 'გაგზავნილია'}</button>
        </li>)}</ul>
        <Pagination total={emailRows.length} page={safeEmailPage} onPage={setEmailPage} />
      </section>}
      <section hidden={tab !== 'settings'} className="ac-stack" aria-label="პარამეტრები და ისტორია">
        <Settings key={data.settings.version} settings={data.settings} busy={busy} mutate={mutate} />
        <section className="ac-card ac-stack"><h2>ბოლო მოქმედებები</h2><Events events={data.recentEvents} /></section>
      </section>
    </>}
  </div>;
}
