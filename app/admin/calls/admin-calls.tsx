'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type SyntheticEvent } from 'react';
import { adminTime } from '@/lib/admin-format';
import {
  CALL_OPERATOR_ROLES,
  CALL_EMAIL_SEGMENTS,
  type CallEmailSegment,
  type AdminCallEmailsResponse,
  isFollowupDueToday,
  isLeadWorkPending,
  type AdminCallsOverviewResponse,
  type CallLeadEvent,
  type CallLeadItem,
  type CallOperatorPublic,
  type CallOperatorRole,
  type CallQueueSettings,
} from '@/lib/call-center';
import './admin-calls.css';

type Mutation = (body: Record<string, unknown>) => Promise<boolean>;
const emailSegmentNames: Record<CallEmailSegment, string> = {
  all_eligible: 'ყველა დაშვებული', presentation: 'პრეზენტაცია უნდა',
  interested: 'დაინტერესდა', no_answer: 'არ უპასუხა', new_with_email: 'ახალი ელფოსტით',
};
const roleNames: Record<CallOperatorRole, string> = { operator: 'ოპერატორი', supervisor: 'ზედამხედველი' };
const eventNames: Record<CallLeadEvent['eventType'], string> = {
  claimed: 'ლიდი აიყვანა', reassigned: 'ლიდი გადაანაწილა', released: 'ლიდი გაათავისუფლა',
  outcome_saved: 'ზარის შედეგი შეინახა', note_updated: 'შენიშვნა განაახლა',
  urgent_toggled: 'სასწრაფო მონიშვნა შეცვალა', dnc_toggled: 'დაკავშირების შეზღუდვა შეცვალა',
};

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
    <p className="ac-muted">შედეგი: {lead.work?.outcome ?? 'ჯერ არ არის'}{lead.work?.rejectionReason && ` · ${lead.work.rejectionReason}`}{lead.work?.followupAt && <> · გადარეკვა: {adminTime(lead.work.followupAt)}</>}</p>
    <div className="ac-lead-meta ac-muted">
      {(lead.work?.attemptCount ?? 0) > 0 && <p>მცდელობა: {lead.work?.attemptCount}{(lead.work?.noAnswerCount ?? 0) >= 3 && ` · უპასუხო: ${lead.work?.noAnswerCount}`}</p>}
      {(lead.work?.contactName || lead.work?.contactRole || lead.work?.contactEmail?.trim()) && <p>საკონტაქტო: {[lead.work.contactName, lead.work.contactRole, lead.work.contactEmail?.trim()].filter(Boolean).join(' · ')}</p>}
      {(lead.paidBoardNames.length > 0 || lead.sentCvs > 0) && <p>{lead.paidBoardNames.length > 0 && `წყარო: ${lead.paidBoardNames.join(', ')}`}{lead.paidBoardNames.length > 0 && lead.sentCvs > 0 && ' · '}{lead.sentCvs > 0 && `CV: ${lead.sentCvs}`}</p>}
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
    void fetch(`/api/admin/calls/emails?segment=${emailSegment}`, { cache: 'no-store', signal: controller.signal })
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
  }, [tab, emailSegment, emailReload]);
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
    const matchesSearch = `${lead.company} ${lead.phones.join(' ')} ${lead.work?.contactName ?? ''}`.toLowerCase().includes(search.trim().toLowerCase());
    const matchesStatus = status === 'all' || (status === 'new' && !lead.work && lead.activeJobsCount > 0) || (status === 'working' && isLeadWorkPending(lead.work)) || (status === 'today' && isFollowupDueToday(lead.work)) || (status === 'closed' && lead.work?.status === 'closed') || (status === 'won' && lead.work?.outcome === 'შეკვეთა / დათანხმდა');
    const matchesOwner = owner === 'all' || (owner === 'free' ? !lead.work?.assignedOperatorId && !lead.work?.assignedIsAdmin : owner === 'admin' ? lead.work?.assignedIsAdmin : lead.work?.assignedOperatorId === owner);
    return matchesSearch && matchesStatus && matchesOwner;
  }) ?? [];
  const emailRows = emailsData?.rows.filter(row =>
    `${row.company} ${row.email} ${row.contactName} ${row.contactRole}`.toLowerCase().includes(emailSearch.trim().toLowerCase()),
  ) ?? [];
  return <div className="admin-calls ac-stack" aria-busy={busy}>
    <section className="ac-card ac-stack" aria-label="საერთო სამუშაო ბმული">
      <h2>საერთო სამუშაო ბმული</h2><a className="ac-url" href="/calls" target="_blank" rel="noreferrer">{url}</a>
      <p className="ac-muted">ყველა ოპერატორი შედის ამ ერთ საერთო ბმულზე საკუთარი მომხმარებლითა და პაროლით.</p>
      <div className="ac-inline"><button type="button" onClick={() => void copy(url, 'link')}>{copied === 'link' ? 'დაკოპირდა' : 'ბმულის კოპირება'}</button><a href="/calls" target="_blank" rel="noreferrer">ზარების რიგის გახსნა ↗</a></div>
    </section>
    <div className="ac-inline ac-between"><span className="ac-muted">{data ? `განახლდა: ${adminTime(data.generatedAt)}` : 'მონაცემების ჩატვირთვა'}</span><button type="button" disabled={busy} onClick={() => void reload()}>განახლება</button></div>
    {error && <p className="ac-feedback ac-error" role="alert">{error}</p>}
    <output className="ac-live">{message}</output>
    {data && <>
      <dl className="ac-stats">
        <div><dt>ახალი</dt><dd>{data.stats.new}</dd></div><div><dt>მუშაობაში</dt><dd>{data.stats.working}</dd></div>
        <div><dt>დღეს გადასარეკი</dt><dd>{data.stats.today}</dd>{data.stats.overdue > 0 && <small className="ac-overdue">გადაცილებული: {data.stats.overdue}</small>}</div>
        <div><dt>აქტიური ოპერატორები</dt><dd>{data.stats.operators}</dd></div>
        <div><dt>შეკვეთა</dt><dd>{data.stats.won}</dd></div>
      </dl>
      <div className="ac-tabs" aria-label="მართვის განყოფილებები">{[['operators', 'ოპერატორები'], ['leads', 'ლიდები და გადანაწილება'], ['settings', 'პარამეტრები და ისტორია'], ['emails', 'ელფოსტები და ექსპორტი']].map(([value, label]) => <button type="button" key={value} aria-pressed={tab === value} onClick={() => { if (value !== tab) { setEmailsData(null); setEmailError(''); setCopied(''); setTab(value); } }}>{label}</button>)}</div>
      <section hidden={tab !== 'operators'} className="ac-stack" aria-label="ოპერატორები">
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
        <div className="ac-fields"><label>კომპანია, ტელეფონი ან საკონტაქტო პირი<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
          <label>სტატუსი<select value={status} onChange={event => setStatus(event.target.value)}><option value="all">ყველა</option><option value="new">ახალი</option><option value="working">მუშაობაში</option><option value="today">დღეს გადასარეკი</option><option value="closed">დასრულებული</option><option value="won">შეკვეთა / დათანხმდა</option></select></label>
          <label>ოპერატორი<select value={owner} onChange={event => setOwner(event.target.value)}><option value="all">ყველა</option><option value="free">თავისუფალი</option><option value="admin">ადმინი</option>{data.operators.map(operator => <option key={operator.id} value={operator.id}>{operator.displayName}{!operator.enabled ? ' (გათიშულია)' : ''}</option>)}</select></label>
        </div>
        <p className="ac-muted">ნაპოვნია: {leads.length}</p>
        {!leads.length && <p>არჩეული ფილტრებით ლიდები ვერ მოიძებნა.</p>}
        {leads.map(lead => <LeadRow key={`${lead.employerKey}:${lead.work?.version ?? 0}`} lead={lead} operators={data.operators} busy={busy} mutate={mutate} />)}
      </section>
      {tab === 'emails' && <section className="ac-stack" aria-label="ელფოსტები და ექსპორტი" aria-busy={!emailsData && !emailError}>
        <div className="ac-inline" aria-label="ელფოსტების სეგმენტები">
          {CALL_EMAIL_SEGMENTS.map(segment => <button type="button" key={segment} aria-pressed={emailSegment === segment} onClick={() => {
            if (segment !== emailSegment) { setEmailSegment(segment); setEmailsData(null); setEmailError(''); setCopied(''); }
          }}>{emailSegmentNames[segment]} ({emailsData?.counts[segment] ?? '…'})</button>)}
        </div>
        {emailError && <p className="ac-feedback ac-error" role="alert">{emailError}</p>}
        {!emailsData && !emailError && <output>ელფოსტები იტვირთება…</output>}
        {emailsData && <p className="ac-muted">ავტომატურად გამორიცხულია „აღარ დავუკავშირდეთ“ და „უარი“ ({emailsData.excludedDncOrRejected}), ასევე დაბლოკილი/ამოღებული კომპანიები ({emailsData.excludedSuppressed}); ელფოსტები დედუპლიცირებულია.</p>}
        <div className="ac-inline ac-email-actions">
          <label className="ac-grow">კომპანია, ელფოსტა ან კონტაქტი<input type="search" value={emailSearch} onChange={event => { setEmailSearch(event.target.value); setCopied(''); }} /></label>
          {emailsData && emailsData.rows.length > 0
            ? <a className="ac-btn-primary" href={`/api/admin/calls/emails?segment=${emailSegment}&format=csv`} download>CSV ჩამოტვირთვა ({emailsData.rows.length})</a>
            : <button className="ac-btn-primary" type="button" disabled>CSV ჩამოტვირთვა (0)</button>}
          <button type="button" disabled={!emailRows.length} onClick={() => void copy([...new Set(emailRows.map(row => row.email.trim().toLowerCase()))].join('\n'), 'emails')}>ელფოსტების კოპირება</button>
          <output className="ac-live">{copied === 'emails' ? 'დაკოპირდა' : ''}</output>
        </div>
        <p className="ac-muted">ძებნა ფილტრავს ქვემოთ ნაჩვენებ სიას; CSV შეიცავს არჩეული სეგმენტის ყველა ელფოსტას.</p>
        {emailsData && <output>ნაჩვენებია: {emailRows.length}</output>}
        {emailsData && !emailRows.length && <p>არჩეული ფილტრებით ელფოსტები ვერ მოიძებნა.</p>}
        <ul className="ac-email-list">{emailRows.map(row => <li className="ac-card ac-email-row" key={row.email}>
          <div><strong className="ac-email-address">{row.email}</strong><p>{row.company}</p></div>
          <div className="ac-lead-meta ac-muted">
            {(row.contactName || row.contactRole) && <p>საკონტაქტო: {[row.contactName, row.contactRole].filter(Boolean).join(' · ')}</p>}
            {row.outcome && <p>შედეგი: {row.outcome}</p>}
            <p>აქტიური ვაკანსიები: {row.activeJobsCount}</p>
            {row.sources.length > 0 && <p>წყარო: {row.sources.join(', ')}</p>}
            {row.sentCvs > 0 && <p>CV: {row.sentCvs}</p>}
          </div>
        </li>)}</ul>
      </section>}
      <section hidden={tab !== 'settings'} className="ac-stack" aria-label="პარამეტრები და ისტორია">
        <Settings key={data.settings.version} settings={data.settings} busy={busy} mutate={mutate} />
        <section className="ac-card ac-stack"><h2>ბოლო მოქმედებები</h2><Events events={data.recentEvents} /></section>
      </section>
    </>}
  </div>;
}
