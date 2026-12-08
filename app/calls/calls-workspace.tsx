'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Copy, Phone, RefreshCw, Search } from 'lucide-react';
import { Brand } from '../brand';
import { adminDate, adminTime } from '@/lib/admin-format';
import { CALL_OUTCOMES, CALL_REJECTION_REASONS, suggestNoAnswerFollowup, CALL_TABS, CLOSED_OUTCOMES, isoToTbilisiLocalInput, offsetTbilisiDate, tbilisiDateString, leadMatchesTab, isFollowupOverdue, normalizePhoneKey, type CallActor, type CallLeadItem, type CallLeadEvent, type CallOutcome, type CallQueueResponse, type CallTab } from '@/lib/call-center';
import { callRequest, CallsPasswordForm, logoutCalls } from './calls-login';

type Draft = { rejectionReason: string; contactName: string; contactRole: string; contactEmail: string; extraPhone: string; outcome: CallOutcome | null; followupAt: string; nextStep: string; note: string; isUrgent: boolean; version: number };
const draftFrom = (lead: CallLeadItem): Draft => ({ rejectionReason: lead.work?.rejectionReason ?? '', contactName: lead.work?.contactName ?? '', contactRole: lead.work?.contactRole ?? '', contactEmail: lead.work?.contactEmail ?? '', extraPhone: lead.work?.extraPhone ?? '', outcome: lead.work?.outcome ?? null, followupAt: isoToTbilisiLocalInput(lead.work?.followupAt ?? null), nextStep: lead.work?.nextStep ?? '', note: lead.work?.note ?? '', isUrgent: lead.work?.isUrgent ?? false, version: lead.work?.version ?? 0 });
const tabNames: Record<CallTab, string> = { new: 'ახალი', working: 'მუშაობაში', today: 'დღეს გადასარეკი', all: 'ყველა' };
const roleNames = { admin: 'ადმინისტრატორი', supervisor: 'ზედამხედველი', operator: 'ოპერატორი' };
const eventNames: Record<CallLeadEvent['eventType'], string> = { claimed: 'სამუშაოდ აღება', reassigned: 'გადანაწილება', released: 'გათავისუფლება', outcome_saved: 'შედეგის შენახვა', note_updated: 'შენიშვნის განახლება', urgent_toggled: 'სასწრაფოობის შეცვლა', dnc_toggled: 'დაკავშირების შეზღუდვის შეცვლა' };
const owned = (lead: CallLeadItem, actor: CallActor) => actor.role === 'admin' ? !!lead.work?.assignedIsAdmin : !!actor.id && lead.work?.assignedOperatorId === actor.id;
const assigned = (lead: CallLeadItem) => !!(lead.work?.assignedOperatorId || lead.work?.assignedIsAdmin);
const atHour = (days: number, hour: number) => `${offsetTbilisiDate(days)}T${String(hour).padStart(2, '0')}:00`;
const defaultFollowup = () => isoToTbilisiLocalInput(new Date().toISOString()) < `${tbilisiDateString()}T18:00` ? atHour(0, 18) : atHour(1, 10);

export function CallsWorkspace({ initialActor }: { initialActor: CallActor }) {
  const [queue, setQueue] = useState<CallQueueResponse | null>(null);
  const [tab, setTab] = useState<CallTab>('new');
  const [selected, setSelected] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Map<string, Draft>>(new Map());
  const [search, setSearch] = useState('');
  const [owner, setOwner] = useState('all');
  const [mine, setMine] = useState(false), [recent, setRecent] = useState(false), [phoneOnly, setPhoneOnly] = useState(false), [deadline, setDeadline] = useState(false);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [passwordOpen, setPasswordOpen] = useState(false);
  const mutationLock = useRef(false), refreshLock = useRef(false);
  const generation = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null), formRef = useRef<HTMLFormElement>(null);
  const actor = queue?.actor ?? initialActor;
  const lead = queue?.leads.find(item => item.employerKey === selected);
  const draft = lead ? drafts.get(lead.employerKey) ?? draftFrom(lead) : null;
  const readOnly = !!lead && assigned(lead) && !owned(lead, actor);
  const closed = !!draft?.outcome && CLOSED_OUTCOMES.has(draft.outcome);
  const filtered = (queue?.leads ?? []).filter(item => {
    const query = search.trim().toLocaleLowerCase();
    return leadMatchesTab(item, tab) && (!mine || owned(item, actor)) && (!recent || item.isRecent) && (!phoneOnly || item.phones.length > 0) && (!deadline || item.priorityKind === 'deadline_soon') && (owner === 'all' || (owner === 'free' ? !assigned(item) : item.work?.assignedOperatorId === owner)) && (!query || [item.company, item.work?.contactName ?? '', item.work?.extraPhone ?? '', item.work?.contactEmail ?? '', ...item.phones, ...item.emails, ...item.vacancies.map(job => job.title)].join(' ').toLocaleLowerCase().includes(query));
  });
  const refresh = useCallback(async () => {
    if (refreshLock.current || mutationLock.current) return;
    refreshLock.current = true;
    const revision = generation.current;
    setLoading(true);
    try {
      const data = await callRequest<CallQueueResponse>('/api/calls/leads', undefined, 'GET');
      if (generation.current === revision) { setQueue(data); setError(''); }
    } catch (error) {
      if ((error as { status?: number }).status === 401) { window.location.reload(); return; }
      setError((error as Error).message);
    }
    finally { refreshLock.current = false; setLoading(false); }
  }, []);
  useEffect(() => {
    let cancelled = false;
    async function loadInitialQueue() {
      try {
        const data = await callRequest<CallQueueResponse>('/api/calls/leads', undefined, 'GET');
        if (!cancelled) { setQueue(data); setError(''); }
      } catch (error) {
        if (cancelled) return;
        if ((error as { status?: number }).status === 401) { window.location.reload(); return; }
        setError((error as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadInitialQueue();
    return () => { cancelled = true; };
  }, []);
  // Refresh never replaces a draft or its optimistic-lock version.
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, 60000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  useEffect(() => {
    if (!drafts.size) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [drafts.size]);
  function updateDraft(patch: Partial<Draft>) {
    if (!lead) return;
    setDrafts(old => new Map(old).set(lead.employerKey, { ...(old.get(lead.employerKey) ?? draftFrom(lead)), ...patch }));
  }
  function replaceLead(next: CallLeadItem) {
    setQueue(old => old ? { ...old, leads: old.leads.some(item => item.employerKey === next.employerKey) ? old.leads.map(item => item.employerKey === next.employerKey ? next : item) : [...old.leads, next] } : old);
  }
  async function openLead(key: string) {
    setSelected(key); setNotice('');
    if (queue?.leads.some(item => item.employerKey === key)) return;
    try { const data = await callRequest<{ lead: CallLeadItem }>(`/api/calls/leads?key=${encodeURIComponent(key)}`, undefined, 'GET'); replaceLead(data.lead); }
    catch (error) { setError((error as Error).message); }
  }
  async function claimNext() {
    if (mutationLock.current) return;
    mutationLock.current = true; generation.current++; setBusy(true); setError(''); setNotice('');
    try {
      const result = await callRequest<{ lead: CallLeadItem | null }>('/api/calls/leads', { action: 'claim-next', recentOnly: recent, phoneOnly });
      if (!result.lead) { setNotice('თავისუფალი ლიდები ამ ფილტრში დასრულებულია.'); return; }
      const next = result.lead;
      replaceLead(next);
      setDrafts(old => {
        if (!old.has(next.employerKey)) return old;
        return new Map(old).set(next.employerKey, { ...old.get(next.employerKey)!, version: next.work?.version ?? 0 });
      });
      setTab('working'); setSearch(''); setOwner('all'); setDeadline(false);
      setSelected(next.employerKey);
      setNotice(`აიღეთ შემდეგი კომპანია: ${next.company}`);
    } catch (error) {
      if ((error as { status?: number }).status === 401) { window.location.reload(); return; }
      setError((error as Error).message);
    } finally { mutationLock.current = false; setBusy(false); void refresh(); }
  }
  async function mutate(action: 'claim' | 'release' | 'save', next = false, force = false) {
    if (!lead || !draft || mutationLock.current || (action === 'save' && readOnly)) return;
    const key = lead.employerKey;
    const nextKey = filtered[filtered.findIndex(item => item.employerKey === key) + 1]?.employerKey;
    mutationLock.current = true; generation.current++; setBusy(true); setError(''); setNotice('');
    try {
      const result = await callRequest<{ lead: CallLeadItem }>('/api/calls/leads', {
        action, employerKey: key, expectedVersion: action === 'save' ? draft.version : lead.work?.version ?? 0,
        ...(action === 'claim' ? { force } : {}),
        ...(action === 'save' ? { rejectionReason: draft.outcome === 'უარი' ? draft.rejectionReason : '', contactName: draft.contactName, contactRole: draft.contactRole, contactEmail: draft.contactEmail, extraPhone: draft.extraPhone, outcome: draft.outcome, followupAt: closed ? null : draft.followupAt || null, nextStep: draft.nextStep, note: draft.note, isUrgent: draft.isUrgent } : {}),
      });
      replaceLead(result.lead);
      setDrafts(old => {
        const updated = new Map(old);
        if (action === 'save') updated.delete(key);
        else if (updated.has(key)) updated.set(key, { ...updated.get(key)!, version: result.lead.work?.version ?? 0 });
        return updated;
      });
      setNotice(action === 'save' ? 'ჩანაწერი შენახულია.' : action === 'claim' ? 'კომპანია სამუშაოდ აიღეთ.' : 'კომპანია გათავისუფლებულია.');
      if (next) setSelected(nextKey ?? null);
    } catch (error) {
      if ((error as { status?: number }).status === 401) { window.location.reload(); return; }
      if ((error as { status?: number }).status === 409) {
        // Preserve even a previously untouched draft while reconciling the version.
        setDrafts(old => new Map(old).set(key, old.get(key) ?? draft));
        try {
          const latest = await callRequest<{ lead: CallLeadItem }>(`/api/calls/leads?key=${encodeURIComponent(key)}`, undefined, 'GET');
          replaceLead(latest.lead);
          setDrafts(old => new Map(old).set(key, { ...(old.get(key) ?? draft), version: latest.lead.work?.version ?? 0 }));
          setError('ჩანაწერი სხვამ შეცვალა. უახლესი მონაცემები ჩატვირთულია; თქვენი ტექსტი შენარჩუნებულია. გადაამოწმეთ ისტორია და ხელახლა შეინახეთ.');
        } catch { setError('ჩანაწერი შეიცვალა, უახლესი მონაცემები ვერ ჩაიტვირთა. თქვენი ტექსტი შენარჩუნებულია. სცადეთ ხელახლა.'); }
      } else setError((error as Error).message);
    } finally { mutationLock.current = false; setBusy(false); void refresh(); }
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && formRef.current?.contains(event.target as Node)) { event.preventDefault(); formRef.current.requestSubmit(); return; }
      if ((event.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]') || event.metaKey || event.ctrlKey || event.altKey || window.innerWidth < 1024 || passwordOpen) return;
      if (event.key.toLowerCase() === 'n' && !event.repeat) { event.preventDefault(); void claimNext(); }
      if (event.key === '/') { event.preventDefault(); searchRef.current?.focus(); }
      if (['j', 'k', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault();
        const index = filtered.findIndex(item => item.employerKey === selected);
        const step = event.key === 'j' || event.key === 'ArrowDown' ? 1 : -1;
        const item = filtered[Math.max(0, Math.min(filtered.length - 1, index + step))];
        if (item) setSelected(item.employerKey);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  async function copyPhone(phone: string) {
    try { await navigator.clipboard.writeText(phone); setNotice('ნომერი კოპირებულია.'); }
    catch { setError('ნომრის კოპირება ვერ მოხერხდა. მონიშნეთ და დააკოპირეთ ხელით.'); }
  }
  async function copyEmail(email: string) {
    try { await navigator.clipboard.writeText(email); setNotice('ელფოსტა კოპირებულია.'); }
    catch { setError('ელფოსტის კოპირება ვერ მოხერხდა. მონიშნეთ და დააკოპირეთ ხელით.'); }
  }
  return <main className="calls-page calls-workspace">
    <header className="calls-topbar"><div className="calls-identity"><Brand /><h1>ზარების რიგი</h1></div><div className="calls-toolbar">
      <button className="ds-btn ds-btn--primary" disabled={busy} aria-keyshortcuts="n" onClick={() => void claimNext()}>შემდეგი ლიდი</button>
      <span>{actor.displayName}</span><span className="calls-badge">{roleNames[actor.role]}</span>
      {actor.role === 'admin' ? <Link className="ds-btn ds-btn--ghost" href="/admin/calls">ადმინის მართვა</Link> : <button className="ds-btn ds-btn--ghost" aria-expanded={passwordOpen} onClick={() => setPasswordOpen(!passwordOpen)}>პაროლის შეცვლა</button>}
      <button className="ds-btn ds-btn--secondary" disabled={loading || busy} onClick={() => void refresh()}><RefreshCw size={16} aria-hidden="true" />{loading ? 'იტვირთება…' : 'განახლება'}</button>
      <button className="ds-btn ds-btn--ghost" disabled={busy} onClick={() => void logoutCalls(actor).catch(error => setError(error.message))}>გასვლა</button>
    </div></header>
    {passwordOpen && <section className="calls-password-panel"><div className="calls-toolbar"><h2>პაროლის შეცვლა</h2><button className="ds-btn ds-btn--ghost" onClick={() => setPasswordOpen(false)}>დახურვა</button></div><CallsPasswordForm actor={actor} onDone={() => { setPasswordOpen(false); setNotice('პაროლი შეიცვალა.'); }} /></section>}
    <div className="calls-feedback" aria-live="polite">{notice && <output className="calls-success">{notice}</output>}{error && <p className="calls-alert" role="alert">{error}</p>}</div>
    <nav className="calls-tabs" aria-label="ზარების რიგები">{CALL_TABS.map(value => <button key={value} aria-pressed={tab === value} onClick={() => setTab(value)}>{tabNames[value]} <span>{queue?.counts[value] ?? '—'}</span>{value === 'today' && !!queue?.counts.overdue && <span className="calls-overdue">{queue.counts.overdue} გადაცილებული</span>}</button>)}</nav>
    <section className="calls-filters" aria-label="ფილტრები"><label className="calls-search"><Search size={17} aria-hidden="true" /><span className="calls-sr-only">კომპანიის, საკონტაქტო პირის, ტელეფონის ან ვაკანსიის ძებნა</span><input ref={searchRef} value={search} onChange={event => setSearch(event.target.value)} placeholder="კომპანია, კონტაქტი, ვაკანსია" type="search" /></label>
      <div className="calls-chips">{([{ label: 'ჩემი', value: mine, set: setMine }, { label: `ბოლო ${queue?.settings.defaultRecentDays ?? '…'} დღე`, value: recent, set: setRecent }, { label: 'მხოლოდ ტელეფონით', value: phoneOnly, set: setPhoneOnly }, { label: 'ვადა ≤3 დღე', value: deadline, set: setDeadline }]).map(chip => <button key={chip.label} aria-pressed={chip.value} onClick={() => chip.set(!chip.value)}>{chip.label}</button>)}</div>
      <label className="calls-owner-filter"><span className="calls-sr-only">ოპერატორი</span><select value={owner} onChange={event => setOwner(event.target.value)}><option value="all">ყველა ოპერატორი</option><option value="free">თავისუფალი</option>{queue?.operators.map(operator => <option key={operator.id} value={operator.id}>{operator.displayName}</option>)}</select></label>
    </section>
    <div className={`calls-split${selected ? ' calls-has-selection' : ''}`}>
      <section className="calls-list" aria-label="კომპანიები" aria-busy={loading}><div className="calls-list-heading"><strong>{filtered.length} კომპანია</strong><small>{queue ? `განახლდა: ${adminTime(queue.generatedAt)}` : 'იტვირთება…'}</small></div>
        {!filtered.length && <div className="calls-empty">{loading ? 'რიგი იტვირთება…' : error && !queue ? 'რიგი ვერ ჩაიტვირთა. დააჭირეთ განახლებას.' : 'ამ ფილტრებით კომპანია ვერ მოიძებნა.'}</div>}
        {filtered.map(item => <button className="calls-lead-row" key={item.employerKey} aria-pressed={selected === item.employerKey} onClick={() => void openLead(item.employerKey)}>
          <span className="calls-row-title">{item.company}{item.duplicatePhoneCompanies.length > 0 && <span className="calls-warning-text" title="ნომერი სხვა კომპანიასაც აქვს"> · საერთო ნომერი</span>}</span>
          <span>{item.phones[0] || 'ტელეფონის გარეშე'} <span className="calls-muted">· {item.activeJobsCount ? `${item.activeJobsCount} აქტიური` : 'დახურულია'}</span></span>
          <span className="calls-vacancy-preview">{item.vacancies[0]?.title || 'ვაკანსიები დახურულია'}</span>
          <small className="calls-muted">{item.latestDatePosted && adminDate(item.latestDatePosted)}{item.nearestDeadline && ` · ვადა: ${adminDate(item.nearestDeadline)}`}</small>
          <span className="calls-row-tags"><span className="calls-badge">{item.priorityLabel}</span><span className="calls-badge">{assigned(item) ? item.work?.assignedActorLabel : 'თავისუფალი'}</span>{item.work?.outcome && <span className="calls-badge">{item.work.outcome}</span>}{(item.work?.attemptCount ?? 0) > 0 && <span className="calls-badge">მცდელობა #{item.work!.attemptCount}</span>}{drafts.has(item.employerKey) && <span className="calls-warning-text">შეუნახავი</span>}</span>
          {item.work?.contactName && <small className="calls-muted">საკონტაქტო პირი: {item.work.contactName}</small>}
          {item.work?.followupAt && <span className={isFollowupOverdue(item.work) ? 'calls-warning-text' : 'calls-muted'}>გადარეკვა: {adminTime(item.work.followupAt)}</span>}
        </button>)}
      </section>
      <section className="calls-detail" aria-label="კომპანიის სამუშაო სივრცე">
        <button className="ds-btn ds-btn--ghost calls-back" onClick={() => setSelected(null)}><ArrowLeft size={18} aria-hidden="true" />სიაზე დაბრუნება</button>
        {!lead || !draft ? <div className="calls-empty"><Phone size={28} aria-hidden="true" /><h2>{selected ? 'კომპანია იტვირთება…' : 'აირჩიეთ კომპანია'}</h2><p>აქ გამოჩნდება კონტაქტები, ზარის შედეგი და სამუშაო ისტორია.</p><button className="ds-btn ds-btn--primary" disabled={busy} onClick={() => void claimNext()}>შემდეგი ლიდი</button></div> : <>
          <div className="calls-detail-heading"><h2>{lead.company}</h2>
            {(lead.paidBoardNames.length > 0 || lead.sentCvs > 0 || lead.cities.length > 0 || lead.hasCompanyAccount || lead.directSubmissionsCount > 0 || (lead.work?.attemptCount ?? 0) > 0) && <div className="calls-context-peek">
              {lead.paidBoardNames.length > 0 && <span className="calls-badge">წყარო: {lead.paidBoardNames.join(', ')}</span>}
              {lead.sentCvs > 0 && <span className="calls-badge">გაგზავნილი CV: {lead.sentCvs}</span>}
              {lead.cities.length > 0 && <span className="calls-badge">{lead.cities.slice(0, 2).join(', ')}</span>}
              {(lead.hasCompanyAccount || lead.directSubmissionsCount > 0) && <span className="calls-badge">უკვე იცნობს JOBX-ს</span>}
              {(lead.work?.attemptCount ?? 0) > 0 && <><span className="calls-badge">მცდელობა #{lead.work!.attemptCount}</span>{(lead.work?.noAnswerCount ?? 0) >= 3 && <span className="calls-badge calls-badge--warning">უპასუხო: {lead.work!.noAnswerCount}</span>}</>}
            </div>}
            <div className="calls-row-tags"><span className="calls-badge">{lead.priorityLabel}</span>{drafts.has(lead.employerKey) && <span className="calls-warning-text">შეუნახავი ცვლილებები</span>}</div></div>
          {lead.work?.doNotContact && <p className="calls-alert">აღარ დავუკავშირდეთ — ზარი და შეტყობინება დაბლოკილია.</p>}
          <div className="calls-contacts">{!lead.phones.length && <p className="calls-muted">ტელეფონის გარეშე</p>}{lead.phones.map(phone => <div className="calls-phone" key={phone}><strong>{phone}</strong><div className="calls-toolbar">{lead.work?.doNotContact ? <button className="ds-btn ds-btn--primary" disabled>დარეკვა</button> : <a className="ds-btn ds-btn--primary" href={`tel:${phone.replace(/[^+\d]/g, '')}`}><Phone size={16} aria-hidden="true" />დარეკვა</a>}<button className="ds-btn ds-btn--secondary" onClick={() => void copyPhone(phone)}><Copy size={16} aria-hidden="true" />კოპირება</button>{!lead.work?.doNotContact && /^5\d{8}$/.test(normalizePhoneKey(phone)) && <a className="ds-btn ds-btn--ghost calls-whatsapp" href={`https://wa.me/995${normalizePhoneKey(phone)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>}</div></div>)}{lead.emails.map(email => <div className="calls-email" key={email}>{lead.work?.doNotContact ? <span>{email}</span> : <><a href={`mailto:${email}`}>{email}</a><button type="button" className="ds-btn ds-btn--ghost" aria-label={`ელფოსტის კოპირება: ${email}`} onClick={() => void copyEmail(email)}><Copy size={16} aria-hidden="true" />კოპირება</button></>}</div>)}</div>
          {!!lead.duplicatePhoneCompanies.length && <aside className="calls-warning"><strong>ეს ნომერი სხვა კომპანიასაც აქვს</strong><p>დაკავშირებამდე გადაამოწმეთ მათი ისტორია.</p><div className="calls-toolbar">{lead.duplicatePhoneCompanies.map(other => <button className="ds-btn ds-btn--secondary" key={`${other.employerKey}:${other.phone}`} onClick={() => void openLead(other.employerKey)}>{other.company}</button>)}</div></aside>}
          <div className="calls-claim">{!assigned(lead) ? <><span>თავისუფალი კომპანია</span><button className="ds-btn ds-btn--primary" disabled={busy} onClick={() => void mutate('claim')}>ავიღე სამუშაოდ</button></> : owned(lead, actor) ? <><strong>მუშაობთ თქვენ</strong><button className="ds-btn ds-btn--ghost" disabled={busy} onClick={() => void mutate('release')}>გათავისუფლება</button></> : <><strong>მუშაობს: {lead.work?.assignedActorLabel}</strong>{actor.role !== 'operator' && <button className="ds-btn ds-btn--secondary" disabled={busy} onClick={() => void mutate('claim', false, true)}>გადმოყვანა ჩემზე</button>}</>}</div>
          {readOnly && <p className="calls-muted">ჩანაწერი მხოლოდ სანახავადაა ხელმისაწვდომი.</p>}
          <form ref={formRef} className="calls-work-form" onSubmit={event => { event.preventDefault(); void mutate('save'); }}>
            <fieldset disabled={busy || readOnly}><legend>ზარის შედეგი</legend><div className="calls-outcomes">{CALL_OUTCOMES.map(outcome => <button type="button" key={outcome} className={outcome === 'შეკვეთა / დათანხმდა' ? 'calls-outcome-won' : undefined} aria-pressed={draft.outcome === outcome} onClick={() => updateDraft({ outcome, ...(!draft.followupAt && (outcome === 'არ უპასუხა' || outcome === 'გადასარეკია') ? { followupAt: outcome === 'არ უპასუხა' ? suggestNoAnswerFollowup() : defaultFollowup() } : {}) })}>{outcome}</button>)}</div>
              {draft.outcome === 'უარი' && <div className="calls-field"><span id="calls-rejection-label">უარის მიზეზი</span><div className="calls-chips" aria-labelledby="calls-rejection-label">{CALL_REJECTION_REASONS.map(reason => <button type="button" key={reason} aria-pressed={draft.rejectionReason === reason} onClick={() => updateDraft({ rejectionReason: draft.rejectionReason === reason ? '' : reason })}>{reason}</button>)}</div></div>}
              {!closed ? <>
                <div className="calls-field"><label htmlFor="calls-followup">გადარეკვის დრო</label><small id="calls-followup-hint">(თბილისის დროით)</small><input id="calls-followup" aria-describedby="calls-followup-hint" type="datetime-local" value={draft.followupAt} onChange={event => updateDraft({ followupAt: event.target.value })} /></div>
                <div className="calls-chips">{[{ label: '+1 სთ', value: () => isoToTbilisiLocalInput(new Date(Date.now() + 3600000).toISOString()) }, { label: 'დღეს 18:00', value: () => atHour(0, 18) }, { label: 'ხვალ 10:00', value: () => atHour(1, 10) }, { label: 'ზეგ 10:00', value: () => atHour(2, 10) }, { label: 'გასუფთავება', value: () => '' }].map(preset => <button type="button" key={preset.label} onClick={() => updateDraft({ followupAt: preset.value() })}>{preset.label}</button>)}</div>
              </> : draft.followupAt && <p className="calls-muted"><small>შენახვისას დაგეგმილი გადარეკვა გაუქმდება.</small></p>}
              <div className="calls-field"><label htmlFor="calls-next-step">შემდეგი ნაბიჯი</label><input id="calls-next-step" value={draft.nextStep} maxLength={2000} placeholder="მაგ. პრეზენტაციის გაგზავნა" onChange={event => updateDraft({ nextStep: event.target.value })} /></div>
              <div className="calls-field"><label htmlFor="calls-note">შენიშვნა</label><textarea id="calls-note" rows={3} value={draft.note} maxLength={10000} onChange={event => updateDraft({ note: event.target.value })} placeholder="ზარის მნიშვნელოვანი დეტალები" /></div>
              <details className="calls-contact-details" key={lead.employerKey}>
                <summary>{draft.contactName || draft.extraPhone || draft.contactEmail ? `საკონტაქტო პირი: ${[draft.contactName, draft.contactRole && `(${draft.contactRole})`, draft.extraPhone, draft.contactEmail].filter(Boolean).join(' · ')}` : '+ საკონტაქტო ინფორმაცია'}</summary>
                <div className="calls-contact-fields">
                  <div className="calls-field"><label htmlFor="calls-contact-name">სახელი</label><input id="calls-contact-name" value={draft.contactName} maxLength={120} placeholder="მაგ. ნინო" onChange={event => updateDraft({ contactName: event.target.value })} /></div>
                  <div className="calls-field"><label htmlFor="calls-contact-role">პოზიცია</label><input id="calls-contact-role" value={draft.contactRole} maxLength={120} placeholder="მაგ. HR მენეჯერი" onChange={event => updateDraft({ contactRole: event.target.value })} /></div>
                  <div className="calls-field"><label htmlFor="calls-extra-phone">დამატებითი ნომერი</label><input id="calls-extra-phone" type="tel" value={draft.extraPhone} maxLength={40} placeholder="მაგ. 599 11 22 33" onChange={event => updateDraft({ extraPhone: event.target.value })} /></div>
                  <div className="calls-field"><label htmlFor="calls-contact-email">ელფოსტა</label><input id="calls-contact-email" type="email" value={draft.contactEmail} maxLength={254} placeholder="მაგ. hr@company.ge" onChange={event => updateDraft({ contactEmail: event.target.value })} /></div>
                </div>
              </details>
              <button type="button" className="calls-urgent" aria-pressed={draft.isUrgent} onClick={() => updateDraft({ isUrgent: !draft.isUrgent })}>სასწრაფოდ ეძებს{draft.isUrgent ? ' ✓' : ''}</button>
              <div className="calls-save"><button className="ds-btn ds-btn--primary" type="submit" disabled={busy || readOnly}>{busy ? 'ინახება…' : 'შენახვა'}</button><button className="ds-btn ds-btn--secondary" type="button" disabled={busy || readOnly} onClick={() => void mutate('save', true)}>შენახვა და შემდეგი</button></div>
              {!assigned(lead) && <small className="calls-muted">შენახვისას კომპანია ავტომატურად გადმოვა თქვენზე.</small>}
            </fieldset>
          </form>
          {queue?.settings.callScriptHint && <details className="calls-disclosure"><summary>ზარის მინიშნება</summary><p className="calls-preserve">{queue.settings.callScriptHint}</p></details>}
          <details className="calls-disclosure"><summary>ვაკანსიები ({lead.activeJobsCount} აქტიური / {lead.totalJobsCount} სულ)</summary>{lead.activeJobsCount === 0 && <p className="calls-warning">ყველა ვაკანსია დახურულია. სამუშაო ისტორია შენარჩუნებულია.</p>}{lead.vacancies.map(vacancy => <article className="calls-history-item" key={vacancy.id}><h3><a href={vacancy.url} target="_blank" rel="noopener noreferrer">{vacancy.title}</a></h3><span className="calls-badge">{vacancy.active ? 'აქტიური' : 'დახურული'}</span><dl><dt>გამოქვეყნდა</dt><dd>{vacancy.datePosted ? adminDate(vacancy.datePosted) : '—'}</dd><dt>JOBX-ზე დაემატა</dt><dd>{vacancy.publishedAt ? adminDate(vacancy.publishedAt) : '—'}</dd><dt>ვადა</dt><dd>{vacancy.deadline ? adminDate(vacancy.deadline) : '—'}</dd><dt>ქალაქი / წყარო</dt><dd>{vacancy.city || '—'} / {vacancy.source}</dd></dl></article>)}</details>
          <details className="calls-disclosure"><summary>ზარების ისტორია ({lead.events.length})</summary>{!lead.events.length && <p className="calls-muted">ისტორია ჯერ არ არის.</p>}{[...lead.events].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).map(event => <article className="calls-history-item" key={event.id}><small>{adminTime(event.createdAt)} · {event.actorName}</small><h3>{eventNames[event.eventType]}</h3>{event.outcome && <p>{event.outcome}{event.rejectionReason && ` · ${event.rejectionReason}`}</p>}{event.followupAt && <p>გადარეკვა: {adminTime(event.followupAt)}</p>}{event.nextStep && <p>შემდეგი ნაბიჯი: {event.nextStep}</p>}{event.note && <p className="calls-preserve">{event.note}</p>}</article>)}</details>
        </>}
      </section>
    </div>
  </main>;
}
