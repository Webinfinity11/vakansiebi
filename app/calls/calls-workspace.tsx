'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type SyntheticEvent } from 'react';
import { ArrowLeft, Copy, Phone, RefreshCw, Search } from 'lucide-react';
import { Brand } from '../brand';
import { adminDate, adminTime } from '@/lib/admin-format';
import { emailRowMatchesQuery, CALL_OUTCOMES, CALL_REJECTION_REASONS, suggestNoAnswerFollowup, CALL_DATE_FILTERS, CALL_FOLLOWUP_FILTERS, CALL_EMAIL_SEGMENTS, CLOSED_OUTCOMES, isoToTbilisiLocalInput, offsetTbilisiDate, tbilisiDateString, leadMatchesDateFilter, leadMatchesFollowupFilter, leadMatchesPreset, leadMatchesTier, isLeadNewCallable, isLeadWorkPending, isFollowupOverdue, normalizePhoneKey, type CallActor, type CallLeadItem, type CallLeadEvent, type CallOutcome, type CallQueueResponse, type CallDateFilter, type CallFollowupFilter, type CallQueuePreset, type CallLeadEntityType, type CallEmailSegment, type AdminCallEmailsResponse, type PastEmployersResponse } from '@/lib/call-center';
import { callRequest, CallsPasswordForm, logoutCalls } from './calls-login';

const PAGE_SIZE = 100;
function Pagination({ total, page, onPage }: { total: number; page: number; onPage: (page: number) => void }) {
  const totalPages = Math.ceil(total / PAGE_SIZE);
  if (total <= PAGE_SIZE) return null;
  return <nav className="calls-pagination" aria-label="გვერდები">
    <button type="button" disabled={page === 0} onClick={() => onPage(page - 1)}>წინა</button>
    <span>გვერდი {page + 1} / {totalPages} ({page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} / {total})</span>
    <button type="button" disabled={page >= totalPages - 1} onClick={() => onPage(page + 1)}>შემდეგი</button>
  </nav>;
}

type Draft = { rejectionReason: string; contactName: string; contactRole: string; contactEmail: string; extraPhone: string; outcome: CallOutcome | null; followupAt: string; nextStep: string; note: string; isUrgent: boolean; version: number };
const draftFrom = (lead: CallLeadItem): Draft => ({ rejectionReason: lead.work?.rejectionReason ?? '', contactName: lead.work?.contactName ?? '', contactRole: lead.work?.contactRole ?? '', contactEmail: lead.work?.contactEmail ?? '', extraPhone: lead.work?.extraPhone ?? '', outcome: lead.work?.outcome ?? null, followupAt: isoToTbilisiLocalInput(lead.work?.followupAt ?? null), nextStep: lead.work?.nextStep ?? '', note: lead.work?.note ?? '', isUrgent: lead.work?.isUrgent ?? false, version: lead.work?.version ?? 0 });
const tabNames = { new: 'დასარეკები', working: 'მუშაობაში', callbacks: 'გადასარეკები' };
const dateNames = { all: 'ყველა', today: 'დღეს', yesterday: 'გუშინ', last7d: '7დ' };
const followupNames = { all: 'ყველა', overdue: 'ვადაგადაცილებული', today: 'დღეს', tomorrow: 'ხვალ' };
const entityNames = { company: 'კომპანია', individual: 'კერძო პირი', unknown: 'დაუზუსტებელი' };
const emailSegmentNames: Record<CallEmailSegment, string> = { all_eligible: 'ყველა', hot_email: 'ცხელი/მაღალი (50+)', warm_cv_email: 'თბილი და CV', email_only: 'მხოლოდ ელფოსტით', presentation: 'პრეზენტაცია უნდა', interested: 'დაინტერესდა', no_answer: 'არ უპასუხა', new_with_email: 'ახალი ელფოსტით' };
const tierNames = { A: 'A — ცხელი', B: 'B — მაღალი', C: 'C — საშუალო', D: 'D — დაბალი' };
const outcomeTone = (outcome: CallOutcome | null | undefined) => outcome === 'შეკვეთა / დათანხმდა' || outcome === 'დაინტერესდა' ? 'success' : outcome === 'არ უპასუხა' || outcome === 'გადასარეკია' ? 'warning' : outcome === 'პრეზენტაცია უნდა' ? 'accent' : outcome ? 'danger' : 'accent';
const tierTone = (tier: string) => tier.startsWith('A') ? 'danger' : tier.startsWith('B') ? 'violet' : 'accent';
const leadTone = (lead: CallLeadItem) => lead.work?.doNotContact || isFollowupOverdue(lead.work) ? 'danger' : lead.work?.outcome ? outcomeTone(lead.work.outcome) : lead.work?.followupAt ? 'warning' : tierTone(lead.tier);
const leadStatus = (lead: CallLeadItem) => lead.work?.doNotContact ? 'აღარ დავუკავშირდეთ' : isFollowupOverdue(lead.work) ? 'გადაცილებული' : leadMatchesFollowupFilter(lead.work, 'today') ? 'დღეს' : leadMatchesFollowupFilter(lead.work, 'tomorrow') ? 'ხვალ' : lead.work?.outcome || (isLeadNewCallable(lead) ? 'ახალი' : assigned(lead) ? 'მუშაობაში' : 'თავისუფალი');
const roleNames = { admin: 'ადმინისტრატორი', supervisor: 'ზედამხედველი', operator: 'ოპერატორი' };
const eventNames: Record<CallLeadEvent['eventType'], string> = { email_outreach_marked: 'შეთავაზების ელფოსტის აღრიცხვა', claimed: 'სამუშაოდ აღება', reassigned: 'გადანაწილება', released: 'გათავისუფლება', outcome_saved: 'შედეგის შენახვა', note_updated: 'შენიშვნის განახლება', urgent_toggled: 'სასწრაფოობის შეცვლა', dnc_toggled: 'დაკავშირების შეზღუდვის შეცვლა' };
const owned = (lead: CallLeadItem, actor: CallActor) => actor.role === 'admin' ? !!lead.work?.assignedIsAdmin : !!actor.id && lead.work?.assignedOperatorId === actor.id;
const assigned = (lead: CallLeadItem) => !!(lead.work?.assignedOperatorId || lead.work?.assignedIsAdmin);
const atHour = (days: number, hour: number) => `${offsetTbilisiDate(days)}T${String(hour).padStart(2, '0')}:00`;
const defaultFollowup = () => isoToTbilisiLocalInput(new Date().toISOString()) < `${tbilisiDateString()}T18:00` ? atHour(0, 18) : atHour(1, 10);

function subscribeMobile(onChange: () => void) {
  const media = window.matchMedia('(max-width: 1023px)');
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}
const mobileSnapshot = () => window.matchMedia('(max-width: 1023px)').matches;
const mobileServerSnapshot = () => true;

export function CallsWorkspace({ initialActor }: { initialActor: CallActor }) {
  const [queue, setQueue] = useState<CallQueueResponse | null>(null);
  const [tab, setTab] = useState<keyof typeof tabNames>('new');
  const [selected, setSelected] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Map<string, Draft>>(new Map());
  const [search, setSearch] = useState('');
  const [owner, setOwner] = useState('all');
  const [mine, setMine] = useState(false);
  const [mode, setMode] = useState<'calls' | 'emails' | 'all' | 'past'>('calls');
  const [dateFilter, setDateFilter] = useState<CallDateFilter>('all');
  const [followupFilter, setFollowupFilter] = useState<CallFollowupFilter>('all');
  const [source, setSource] = useState('all');
  const [entityType, setEntityType] = useState<'all' | CallLeadEntityType>('all');
  const [heat, setHeat] = useState('all');
  const [page, setPage] = useState(0);
  const [emailPage, setEmailPage] = useState(0);
  const [past, setPast] = useState<{ key: string; data: PastEmployersResponse } | null>(null);
  const [pastError, setPastError] = useState<{ key: string; message: string } | null>(null);
  const [pastSource, setPastSource] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const isMobile = useSyncExternalStore(subscribeMobile, mobileSnapshot, mobileServerSnapshot);
  const listBodyRef = useRef<HTMLDivElement>(null);
  const preset: CallQueuePreset = heat === 'quick_sme' || heat === 'warm_cv' ? heat : 'all';
  const tier = heat in tierNames ? heat : 'all';
  const [channel, setChannel] = useState('all');
  const [emailSegment, setEmailSegment] = useState<CallEmailSegment>('all_eligible');
  const [emailStatus, setEmailStatus] = useState('unsent');
  const [emailData, setEmailData] = useState<{ key: string; data: AdminCallEmailsResponse } | null>(null);
  const [emailError, setEmailError] = useState<{ key: string; message: string } | null>(null);
  const [emailRevision, setEmailRevision] = useState(0);
  const [emailSelection, setEmailSelection] = useState<Set<string>>(new Set());
  const emailParams = new URLSearchParams({ segment: emailSegment, source, dateFilter, entityType, tier, emailStatus });
  const emailUrl = `/api/calls/emails?${emailParams}`;
  const emailKey = `${emailUrl}:${emailRevision}`;
  const emails = emailData?.key === emailKey ? emailData.data : null;
  const emailSearch = search;
  const emailRows = (emails?.rows ?? []).filter(row => emailRowMatchesQuery(row, emailSearch));
  const emailCsvParams = new URLSearchParams(emailParams);
  if (emailSearch.trim()) emailCsvParams.set('q', emailSearch.trim());
  emailCsvParams.set('format', 'csv');
  const emailLoading = !emails && emailError?.key !== emailKey;
  // Employers without an open vacancy are thousands, so the server searches and pages them.
  const pastChannel = channel === 'withPhone' || channel === 'email_only' ? channel : 'all';
  const pastKey = `/api/calls/past?${new URLSearchParams({ q: search.trim(), channel: pastChannel, source: pastSource, page: String(page) })}`;
  const pastList = past?.data;
  const pastLoading = mode === 'past' && past?.key !== pastKey && pastError?.key !== pastKey;
  const sources = [...new Set((queue?.leads ?? []).flatMap(item => item.sourceLabels))].sort();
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
    const inTab = tab === 'new' ? isLeadNewCallable(item) : tab === 'working' ? isLeadWorkPending(item.work) : leadMatchesFollowupFilter(item.work, followupFilter);
    const inChannel = channel === 'all' || (channel === 'withPhone' ? item.phones.length > 0 : item.contactChannel === channel);
    return (mode === 'all' ? inChannel : inTab) && leadMatchesDateFilter(item, dateFilter) && (source === 'all' || item.sourceLabels.includes(source)) && (entityType === 'all' || item.entityType === entityType) && leadMatchesPreset(item, preset) && leadMatchesTier(item, tier) && (mode === 'all' || ((!mine || owned(item, actor)) && (owner === 'all' || (owner === 'free' ? !assigned(item) : item.work?.assignedOperatorId === owner)))) && (!query || [item.company, item.work?.contactName ?? '', item.work?.extraPhone ?? '', item.work?.contactEmail ?? '', ...item.phones, ...item.emails, item.vacancySearchText ?? item.vacancies.map(job => job.title).join(" ")].join(' ').toLocaleLowerCase().includes(query));
  });
  const filterKey = JSON.stringify([mode, tab, search, owner, mine, dateFilter, followupFilter, source, pastSource, entityType, heat, channel, emailSegment, emailStatus]);
  const [previousFilterKey, setPreviousFilterKey] = useState(filterKey);
  if (previousFilterKey !== filterKey) {
    setPreviousFilterKey(filterKey);
    setPage(0);
    setEmailPage(0);
  }
  const [selectionRevision, setSelectionRevision] = useState(0);
  const [syncedSelection, setSyncedSelection] = useState('');
  const selectionKey = JSON.stringify([selected, selectionRevision]);
  const selectedIndex = filtered.findIndex(item => item.employerKey === selected);
  if (syncedSelection !== selectionKey && (selectedIndex >= 0 || selected === null)) {
    setSyncedSelection(selectionKey);
    if (selectedIndex >= 0 && mode !== 'past') setPage(Math.floor(selectedIndex / PAGE_SIZE));
  }
  const safePage = Math.min(page, Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1));
  const safeEmailPage = Math.min(emailPage, Math.max(0, Math.ceil(emailRows.length / PAGE_SIZE) - 1));
  const activeFilterCount = [search.trim(), dateFilter !== 'all', source !== 'all', entityType !== 'all', mode === 'emails' ? tier !== 'all' : heat !== 'all', mode === 'calls' && owner !== 'all', mode === 'calls' && mine, mode === 'calls' && tab === 'callbacks' && followupFilter !== 'all', (mode === 'all' || mode === 'past') && channel !== 'all', mode === 'past' && !!pastSource, mode === 'emails' && emailSegment !== 'all_eligible', mode === 'emails' && emailStatus !== 'all'].filter(Boolean).length;
  function clearFilters() {
    setSearch(''); setDateFilter('all'); setSource('all'); setEntityType('all'); setHeat('all');
    setOwner('all'); setMine(false); setFollowupFilter('all'); setChannel('all'); setPastSource('');
    setEmailSegment('all_eligible'); setEmailStatus('all'); setEmailSelection(new Set());
  }
  useEffect(() => { listBodyRef.current?.scrollTo({ top: 0 }); }, [filterKey]);
  useEffect(() => {
    listBodyRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected, safePage, selectionRevision, syncedSelection]);
  const refresh = useCallback(async () => {
    if (refreshLock.current || mutationLock.current) return;
    refreshLock.current = true;
    const revision = generation.current;
    setLoading(true);
    try {
      const data = await callRequest<CallQueueResponse>('/api/calls/leads', undefined, 'GET');
      if (generation.current === revision) {
        setQueue(old => {
          const previous = new Map(old?.leads.map(item => [item.employerKey, item]));
          return { ...data, leads: data.leads.map(item => {
            const cached = previous.get(item.employerKey);
            return cached?.vacanciesLoaded === true && cached.totalJobsCount === item.totalJobsCount && cached.activeJobsCount === item.activeJobsCount && cached.latestPublishedAt === item.latestPublishedAt
              ? { ...item, vacancies: cached.vacancies, vacanciesLoaded: true } : item;
          }) };
        });
        setError('');
      }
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
  useEffect(() => {
    if (mode !== 'emails') return;
    const controller = new AbortController();
    fetch(emailUrl, { signal: controller.signal, cache: 'no-store' }).then(async response => {
      if (response.status === 401) { window.location.reload(); throw new Error('სესია დასრულდა.'); }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'ელფოსტები ვერ ჩაიტვირთა.');
      return data as AdminCallEmailsResponse;
    }).then(data => {
      if (!controller.signal.aborted) { setEmailData({ key: emailKey, data }); setEmailError(null); }
    }).catch(error => {
      if (!controller.signal.aborted) setEmailError({ key: emailKey, message: (error as Error).message });
    });
    return () => controller.abort();
  }, [mode, emailUrl, emailKey]);
  useEffect(() => {
    if (mode !== 'past') return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(pastKey, { signal: controller.signal, cache: 'no-store' }).then(async response => {
        if (response.status === 401) { window.location.reload(); throw new Error('სესია დასრულდა.'); }
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'ძველი კომპანიები ვერ ჩაიტვირთა.');
        if (!controller.signal.aborted) { setPast({ key: pastKey, data }); setPastError(null); }
      }).catch(error => {
        if (!controller.signal.aborted) setPastError({ key: pastKey, message: (error as Error).message });
      });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [mode, pastKey, emailRevision]);
  async function markEmails(keys: string[], sent: boolean) {
    const employerKeys = [...new Set(keys)];
    if (!employerKeys.length || mutationLock.current) return;
    if (!window.confirm(sent ? `${employerKeys.length} განმთავსებელთან შეთავაზება ნამდვილად გაგზავნილია? CSV-ის ჩამოტვირთვა წერილის გაგზავნას არ ნიშნავს.` : 'გაგზავნის აღრიცხვა მოიხსნას?')) return;
    mutationLock.current = true; generation.current++; setBusy(true); setError('');
    try {
      // The endpoint accepts at most 500 employers per request.
      for (let i = 0; i < employerKeys.length; i += 500) {
        await callRequest('/api/calls/emails', { action: sent ? 'mark-sent' : 'unmark-sent', employerKeys: employerKeys.slice(i, i + 500) });
      }
      setEmailSelection(new Set()); setNotice(sent ? 'შეთავაზების გაგზავნა აღრიცხულია.' : 'გაგზავნის აღრიცხვა მოხსნილია.');
    } catch (error) {
      if ((error as { status?: number }).status === 401) { window.location.reload(); return; }
      setError((error as Error).message);
    } finally { mutationLock.current = false; setBusy(false); setEmailRevision(value => value + 1); void refresh(); }
  }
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
  function openLead(key: string) {
    setSelectionRevision(value => value + 1); setSelected(key); setNotice('');
  }
  const needsDetail = !!selected && (!lead || lead.vacanciesLoaded === false);
  useEffect(() => {
    if (!selected || !needsDetail || busy) return;
    const controller = new AbortController();
    const revision = generation.current;
    fetch(`/api/calls/leads?key=${encodeURIComponent(selected)}`, { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        if (response.status === 401) { window.location.reload(); throw new Error('სესია დასრულდა.'); }
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'ვაკანსიები ვერ ჩაიტვირთა.');
        if (!controller.signal.aborted && generation.current === revision) replaceLead(data.lead);
      }).catch(error => { if (!controller.signal.aborted) setError((error as Error).message); });
    return () => controller.abort();
  }, [selected, needsDetail, selectionRevision, busy, lead?.totalJobsCount, lead?.activeJobsCount, lead?.latestPublishedAt, lead?.work?.version]);
  async function claimNext() {
    if (mutationLock.current) return;
    mutationLock.current = true; generation.current++; setBusy(true); setError(''); setNotice('');
    try {
      const result = await callRequest<{ lead: CallLeadItem | null }>('/api/calls/leads', { action: 'claim-next', dateFilter, source, entityType, preset, tier, phoneOnly: true });
      if (!result.lead) { setNotice('თავისუფალი ლიდები ამ ფილტრში დასრულებულია.'); return; }
      const next = result.lead;
      replaceLead(next);
      setDrafts(old => {
        if (!old.has(next.employerKey)) return old;
        return new Map(old).set(next.employerKey, { ...old.get(next.employerKey)!, version: next.work?.version ?? 0 });
      });
      setMode('calls'); setTab('working'); setSearch(''); setOwner('all'); setMine(false);
      setSelectionRevision(value => value + 1); setSelected(next.employerKey);
      setNotice(`აიღეთ შემდეგი კომპანია: ${next.company}`);
    } catch (error) {
      if ((error as { status?: number }).status === 401) { window.location.reload(); return; }
      setError((error as Error).message);
    } finally { mutationLock.current = false; setBusy(false); void refresh(); }
  }
  async function mutate(action: 'claim' | 'release' | 'save', next = false, force = false) {
    if (!lead || !draft || mutationLock.current || (action === 'save' && readOnly)) return;
    const key = lead.employerKey;
    const order = mode === 'past' ? pastList?.rows ?? [] : filtered;
    const nextKey = order[order.findIndex(item => item.employerKey === key) + 1]?.employerKey;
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
      if (next) { setSelectionRevision(value => value + 1); setSelected(nextKey ?? null); }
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
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && (formRef.current?.contains(event.target as Node) || (event.target as HTMLElement).closest('.calls-save'))) { event.preventDefault(); formRef.current?.requestSubmit(); return; }
      if ((event.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]') || event.metaKey || event.ctrlKey || event.altKey || window.innerWidth < 1024 || passwordOpen) return;
      if (event.key.toLowerCase() === 'n' && !event.repeat) { event.preventDefault(); void claimNext(); }
      if (event.key === '/') { event.preventDefault(); searchRef.current?.focus(); }
      if (mode !== 'emails' && mode !== 'past' && ['j', 'k', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault();
        const index = filtered.findIndex(item => item.employerKey === selected);
        const step = event.key === 'j' || event.key === 'ArrowDown' ? 1 : -1;
        const nextIndex = Math.max(0, Math.min(filtered.length - 1, index + step));
        const item = filtered[nextIndex];
        if (item) {
          setSelectionRevision(value => value + 1);
          setSelected(item.employerKey);
        }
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
    <header className="calls-topbar"><div className="calls-identity"><Brand /><h1>გაყიდვების ცენტრი</h1></div><nav className="calls-tabs calls-modes" aria-label="სამუშაო რეჟიმი">{([{ value: 'calls', label: 'ზარები', count: queue?.counts.new }, { value: 'emails', label: 'ელფოსტები', count: queue ? `${queue.counts.emailsUnsent} / ${queue.counts.emailsEligible}` : '—' }, { value: 'all', label: 'სრული ბაზა', count: queue?.counts.all }, { value: 'past', label: 'ძველი კომპანიები', count: mode === 'past' ? pastList?.total : null }] as const).map(item => <button key={item.value} aria-pressed={mode === item.value} onClick={() => { setMode(item.value); setEmailSelection(new Set()); if (item.value === 'past') setSelected(null); }}>{item.label} {item.count !== null && <span>{item.count ?? '—'}</span>}</button>)}</nav><div className="calls-toolbar">
      <button className="ds-btn ds-btn--primary" disabled={busy} aria-keyshortcuts="n" onClick={() => void claimNext()}>შემდეგი ლიდი</button>
      <span>{actor.displayName}</span>{actor.displayName !== roleNames[actor.role] && <span className="calls-badge calls-badge--violet">{roleNames[actor.role]}</span>}
      {actor.role === 'admin' ? <Link className="ds-btn ds-btn--ghost" href="/admin/calls">ადმინის მართვა</Link> : <button className="ds-btn ds-btn--ghost" aria-expanded={passwordOpen} onClick={() => setPasswordOpen(!passwordOpen)}>პაროლის შეცვლა</button>}
      <button className="ds-btn ds-btn--secondary" disabled={loading || busy} onClick={() => { setEmailRevision(value => value + 1); void refresh(); }}><RefreshCw size={16} aria-hidden="true" />{loading ? 'იტვირთება…' : 'განახლება'}</button>
      <button className="ds-btn ds-btn--ghost" disabled={busy} onClick={() => void logoutCalls(actor).catch(error => setError(error.message))}>გასვლა</button>
    </div></header>
    {passwordOpen && <section className="calls-password-panel"><div className="calls-toolbar"><h2>პაროლის შეცვლა</h2><button className="ds-btn ds-btn--ghost" onClick={() => setPasswordOpen(false)}>დახურვა</button></div><CallsPasswordForm actor={actor} onDone={() => { setPasswordOpen(false); setNotice('პაროლი შეიცვალა.'); }} /></section>}
    <div className="calls-feedback" aria-live="polite">{notice && <output className="calls-success">{notice}</output>}{error && <p className="calls-alert" role="alert">{error}</p>}</div>
    <div className="calls-controls"><div className="calls-controls-primary">
    {mode === 'calls' && <nav className="calls-tabs calls-subtabs" aria-label="ზარების რიგები">{(Object.keys(tabNames) as Array<keyof typeof tabNames>).map(value => <button key={value} aria-pressed={tab === value} onClick={() => setTab(value)}>{tabNames[value]} <span>{queue?.counts[value] ?? '—'}</span></button>)}{tab === 'callbacks' && <div className="calls-chips" aria-label="გადარეკვის თარიღი">{CALL_FOLLOWUP_FILTERS.map(value => <button key={value} aria-pressed={followupFilter === value} onClick={() => setFollowupFilter(value)}>{followupNames[value]}</button>)}</div>}</nav>}
    {mode === 'emails' && <nav className="calls-tabs calls-subtabs" aria-label="ელფოსტის სეგმენტი">{CALL_EMAIL_SEGMENTS.map(value => <button key={value} aria-pressed={emailSegment === value} onClick={() => { setEmailSegment(value); setEmailSelection(new Set()); }}>{emailSegmentNames[value]} <span>{emails?.counts[value] ?? '—'}</span></button>)}</nav>}
    {(mode === 'all' || mode === 'past') && <nav className="calls-tabs calls-subtabs" aria-label="კონტაქტის არხი">{[{ value: 'all', label: 'ყველა' }, { value: 'withPhone', label: 'ტელეფონით' }, { value: 'email_only', label: 'მხოლოდ ელფოსტით' }, { value: 'none', label: 'უკონტაქტო' }].filter(item => mode === 'all' || item.value !== 'none').map(item => <button key={item.value} aria-pressed={channel === item.value} onClick={() => setChannel(item.value)}>{item.label}</button>)}</nav>}
      <label className="calls-search"><Search size={17} aria-hidden="true" /><span className="calls-sr-only">განმთავსებლის, ნომრის, კონტაქტის ან ვაკანსიის ძებნა</span><input ref={searchRef} value={search} onChange={event => { setSearch(event.target.value); setEmailSelection(new Set()); }} placeholder="განმთავსებელი, ნომერი, კონტაქტი, ვაკანსია" type="search" /></label>
      </div>
      <div className="calls-control-actions">
        <button type="button" className="ds-btn ds-btn--secondary calls-filter-toggle" aria-expanded={filtersOpen} aria-controls="calls-secondary-filters" onClick={() => setFiltersOpen(value => !value)}>ფილტრები <span className="calls-badge">{activeFilterCount}</span></button>
        {activeFilterCount > 0 && <button type="button" className="ds-btn ds-btn--ghost" onClick={clearFilters}>ფილტრების გასუფთავება ({activeFilterCount})</button>}
      </div>
      <section id="calls-secondary-filters" className={`calls-filters${filtersOpen ? ' calls-filters-open' : ''}`} aria-label="ფილტრები">
      {mode === 'past' ? <div className="calls-facet-strip"><label><span className="calls-sr-only">წყარო</span><select value={pastSource} onChange={event => setPastSource(event.target.value)}><option value="">ყველა წყარო</option>{pastList?.sources.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label></div> : <>
      <div className="calls-chips calls-dates" aria-label="გამოქვეყნების თარიღი"><span className="calls-filter-label">გამოქვეყნდა:</span>{CALL_DATE_FILTERS.map(value => <button key={value} aria-pressed={dateFilter === value} onClick={() => { setDateFilter(value); setEmailSelection(new Set()); }}>{dateNames[value]}</button>)}</div>
      <div className="calls-facet-strip">
      <label><span className="calls-sr-only">წყარო</span><select value={source} onChange={event => { setSource(event.target.value); setEmailSelection(new Set()); }}><option value="all">ყველა წყარო</option>{sources.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
      <label><span className="calls-sr-only">ტიპი</span><select value={entityType} onChange={event => { setEntityType(event.target.value as typeof entityType); setEmailSelection(new Set()); }}><option value="all">ყველა ტიპი</option>{Object.entries(entityNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label><span className="calls-sr-only">სიცხე / სეგმენტი</span><select value={mode === 'emails' ? tier : heat} onChange={event => { setHeat(event.target.value); setEmailSelection(new Set()); }}><option value="all">ყველა ლიდი</option>{mode !== 'emails' && <><option value="quick_sme">სწრაფი SME (მობ.)</option><option value="warm_cv">თბილი და CV</option></>}{Object.entries(tierNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      {mode === 'calls' && <><label className="calls-owner-filter"><span className="calls-sr-only">ოპერატორი</span><select value={owner} onChange={event => setOwner(event.target.value)}><option value="all">ყველა ოპერატორი</option><option value="free">თავისუფალი</option>{queue?.operators.map(operator => <option key={operator.id} value={operator.id}>{operator.displayName}</option>)}</select></label><div className="calls-chips"><button aria-pressed={mine} onClick={() => setMine(!mine)}>ჩემი</button></div></>}
      {mode === 'emails' && <label><span className="calls-sr-only">გაგზავნის სტატუსი</span><select value={emailStatus} onChange={event => { setEmailStatus(event.target.value); setEmailSelection(new Set()); }}><option value="unsent">გაუგზავნელი</option><option value="sent">გაგზავნილი</option><option value="all">ყველა</option></select></label>}
      </div></>}
    </section>
    </div>
    {mode === 'emails' ? <section className="calls-emails" aria-label="ელფოსტები" aria-busy={emailLoading}>
      <div className="calls-toolbar calls-email-actions">{emailRows.length ? <a className="ds-btn ds-btn--secondary" href={`/api/calls/emails?${emailCsvParams}`} download>CSV ჩამოტვირთვა ({emailRows.length})</a> : <button className="ds-btn ds-btn--secondary" type="button" disabled>CSV ჩამოტვირთვა (0)</button>}<button className="ds-btn ds-btn--secondary" disabled={!emailRows.length} onClick={() => void copyEmail([...new Set(emailRows.map(row => row.email))].join('; '))}>ელფოსტების კოპირება</button><button className="ds-btn ds-btn--primary" disabled={busy || !emailRows.length} onClick={() => void markEmails(emailRows.filter(row => !emailSelection.size || emailSelection.has(row.employerKey)).map(row => row.employerKey), true)}>{emailSelection.size ? `მონიშნულების (${emailSelection.size})` : `გაფილტრულების (${emailRows.length})`} გაგზავნილად აღრიცხვა</button></div>
      <p className="calls-muted"><small>CSV შეიცავს სრულ გაფილტრულ სიას (სეგმენტი, ფილტრები და ძებნა); ჩამოტვირთვა წერილს არ აგზავნის.</small></p>
      {emailError?.key === emailKey && <p className="calls-alert" role="alert">{emailError.message}</p>}
      {!emailRows.length && <p className="calls-empty">{emailLoading ? 'ელფოსტები იტვირთება…' : 'ამ ფილტრებით ელფოსტა ვერ მოიძებნა.'}</p>}
      {emailRows.slice(safeEmailPage * PAGE_SIZE, (safeEmailPage + 1) * PAGE_SIZE).map(row => <article className="calls-email-row" key={row.employerKey + row.email}>
        <label className="calls-email-check"><input type="checkbox" checked={emailSelection.has(row.employerKey)} onChange={event => setEmailSelection(old => { const next = new Set(old); if (event.target.checked) next.add(row.employerKey); else next.delete(row.employerKey); return next; })} /><span className="calls-sr-only">მონიშვნა: {row.company}</span></label>
        <div className="calls-email-content"><strong>{row.email}</strong><span>{row.company}</span></div><div className="calls-email-meta"><div className="calls-row-tags"><span className={`calls-badge calls-badge--${tierTone(row.tier)}`}>{row.tier}</span><span className="calls-badge calls-badge--violet">{entityNames[row.entityType]}</span><span className={`calls-badge calls-badge--${row.emailOutreachSentAt ? 'success' : 'warning'}`}>{row.emailOutreachSentAt ? 'შეთავაზება გაგზავნილია' : 'გაუგზავნელი'}</span></div><small>{row.sources.join(', ')} · {row.latestDatePosted ? adminDate(row.latestDatePosted) : '—'} · {row.activeJobsCount} აქტიური ვაკანსია</small>{row.emailOutreachSentAt && <small>{adminTime(row.emailOutreachSentAt)} · {row.emailOutreachSentBy}</small>}</div>
        <button className="ds-btn ds-btn--secondary" disabled={busy} onClick={() => void markEmails([row.employerKey], !row.emailOutreachSentAt)}>{row.emailOutreachSentAt ? 'მოხსნა' : 'გაგზავნილია'}</button>
      </article>)}
      <Pagination total={emailRows.length} page={safeEmailPage} onPage={setEmailPage} />
    </section> : <>
    <div className={`calls-split${selected ? ' calls-has-selection' : ''}`}>
      {mode === 'past' ? <section className="calls-list" aria-label="ძველი კომპანიები" aria-busy={pastLoading}><div className="calls-list-heading"><strong>{pastList ? `${pastList.total} კომპანია` : 'იტვირთება…'}</strong><small>აქტიური ვაკანსია აღარ აქვთ</small></div>
        <div className="calls-list-body" ref={listBodyRef}>
        {pastError?.key === pastKey && <p className="calls-alert" role="alert">{pastError.message}</p>}
        {!pastList?.rows.length && pastError?.key !== pastKey && <div className="calls-empty">{pastLoading ? 'სია იტვირთება…' : 'ამ ფილტრებით კომპანია ვერ მოიძებნა.'}</div>}
        {pastList?.rows.map(item => <button className="calls-lead-row calls-tone-accent" key={item.employerKey} aria-pressed={selected === item.employerKey} onClick={() => openLead(item.employerKey)}>
          <span className="calls-row-heading"><strong className="calls-row-title">{item.company}</strong></span>
          <span className="calls-row-meta"><strong>{item.phones[0] || item.emails[0]}</strong> · {item.sourceLabels.join(', ')} · ბოლო განცხადება: {item.lastPosted ? adminDate(item.lastPosted) : '—'}</span>
          {item.lastTitle && <span className="calls-row-meta">{item.lastTitle}</span>}
        </button>)}
        <Pagination total={pastList?.total ?? 0} page={page} onPage={setPage} />
        </div>
      </section> : <section className="calls-list" aria-label="კომპანიები" aria-busy={loading}><div className="calls-list-heading"><strong>{filtered.length} კომპანია</strong><small>{queue ? `განახლდა: ${adminTime(queue.generatedAt)}` : 'იტვირთება…'}</small></div>
        <div className="calls-list-body" ref={listBodyRef}>
        {!filtered.length && <div className="calls-empty">{loading ? 'რიგი იტვირთება…' : error && !queue ? 'რიგი ვერ ჩაიტვირთა. დააჭირეთ განახლებას.' : 'ამ ფილტრებით კომპანია ვერ მოიძებნა.'}</div>}
        {filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE).map(item => <button className={`calls-lead-row calls-tone-${leadTone(item)}`} key={item.employerKey} aria-pressed={selected === item.employerKey} onClick={() => openLead(item.employerKey)}>
          <span className="calls-row-heading"><strong className="calls-row-title">{item.company}</strong><span className={`calls-badge calls-badge--${leadTone(item)}`}>{leadStatus(item)}</span></span>
          <span className="calls-row-meta"><strong>{item.phones[0] || (item.contactChannel === 'none' ? 'კონტაქტი არ არის მითითებული' : 'ტელეფონის გარეშე')}</strong> · {item.sourceLabels.join(', ')} · {item.latestDatePosted ? adminDate(item.latestDatePosted) : '—'} · {item.activeJobsCount} აქტიური</span>
          <span className="calls-row-tags"><span className={`calls-badge calls-badge--${tierTone(item.tier)}`}>{item.tier}</span>{item.entityType !== 'company' && <span className="calls-badge calls-badge--violet">{entityNames[item.entityType]}</span>}{assigned(item) && <span className="calls-badge">{item.work?.assignedActorLabel}</span>}{item.duplicatePhoneCompanies.length > 0 && <span className={`calls-badge calls-badge--${item.duplicatePhoneContacted ? 'danger' : 'warning'}`}>{item.duplicatePhoneContacted ? 'საერთო ნომერი — უკვე დარეკილია!' : 'საერთო ნომერი'}</span>}{drafts.has(item.employerKey) && <span className="calls-badge calls-badge--warning">შეუნახავი</span>}</span>
        </button>)}
        <Pagination total={filtered.length} page={safePage} onPage={setPage} />
        </div>
      </section>}
      <section className="calls-detail" aria-label="კომპანიის სამუშაო სივრცე">
        <button className="ds-btn ds-btn--ghost calls-back" onClick={() => setSelected(null)}><ArrowLeft size={18} aria-hidden="true" />სიაზე დაბრუნება</button>
        {!lead || !draft ? <div className="calls-empty"><Phone size={28} aria-hidden="true" /><h2>{selected ? 'კომპანია იტვირთება…' : 'აირჩიეთ კომპანია'}</h2><p>აქ გამოჩნდება კონტაქტები, ზარის შედეგი და სამუშაო ისტორია.</p><button className="ds-btn ds-btn--primary" disabled={busy} onClick={() => void claimNext()}>შემდეგი ლიდი</button></div> : <>
          <div className="calls-detail-header"><div className="calls-action-heading">
          <div className="calls-detail-heading"><h2>{lead.company}</h2>
            <div className="calls-context-peek"><span className={`calls-badge calls-badge--${tierTone(lead.tier)}`}>{lead.tier}</span><span className="calls-badge calls-badge--violet">{lead.segment}</span><span className="calls-badge">{entityNames[lead.entityType]}</span><span className="calls-badge">წყარო: {lead.sourceLabels.join(', ') || '—'}</span>{lead.views30d > 0 && <span className="calls-badge">ნახვა 30დ: {lead.views30d}</span>}{lead.sentCvs > 0 && <span className="calls-badge calls-badge--success">CV: {lead.sentCvs}</span>}{lead.paidInvoices > 0 && <span className="calls-badge calls-badge--success">გადახდილი: {lead.paidInvoices}</span>}{(lead.work?.attemptCount ?? 0) > 0 && <span className="calls-badge">მცდელობა #{lead.work?.attemptCount ?? 0}</span>}</div>
            <div className="calls-row-tags"><span className="calls-badge">{lead.priorityLabel}</span>{drafts.has(lead.employerKey) && <span className="calls-warning-text">შეუნახავი ცვლილებები</span>}</div></div>
          <div className="calls-claim">{!assigned(lead) ? <><span>თავისუფალი კომპანია</span><button className="ds-btn ds-btn--primary" disabled={busy} onClick={() => void mutate('claim')}>ვიწყებ მუშაობას</button></> : owned(lead, actor) ? <><strong>მუშაობთ თქვენ</strong><button className="ds-btn ds-btn--ghost" disabled={busy} onClick={() => void mutate('release')}>გათავისუფლება</button></> : <><strong>მუშაობს: {lead.work?.assignedActorLabel}</strong>{actor.role !== 'operator' && <button className="ds-btn ds-btn--secondary" disabled={busy} onClick={() => void mutate('claim', false, true)}>გადმოყვანა ჩემზე</button>}</>}</div>
          </div>
          {lead.work?.doNotContact && <p className="calls-alert">აღარ დავუკავშირდეთ — ზარი და შეტყობინება დაბლოკილია.</p>}
          <div className="calls-contacts calls-call-strip">{lead.contactChannel === 'none' && <p className="calls-warning">კონტაქტი არ არის მითითებული. ნახეთ ვაკანსიები ან საკონტაქტო ინფორმაციაში ჩაწერეთ ნაპოვნი ნომერი/ელფოსტა.</p>}{lead.work?.emailOutreachSentAt && <span className="calls-badge calls-badge--success">შეთავაზება გაგზავნილია</span>}{!lead.phones.length && <p className="calls-muted">ტელეფონის გარეშე</p>}{[...new Set([...lead.phones, lead.work?.extraPhone || ''].filter(Boolean))].map(phone => <div className="calls-phone" key={phone}><strong>{phone}</strong><div className="calls-toolbar">{lead.work?.doNotContact ? <button className="ds-btn ds-btn--primary" disabled>დარეკვა</button> : <a className="ds-btn ds-btn--primary" href={`tel:${phone.replace(/[^+\d]/g, '')}`}><Phone size={16} aria-hidden="true" />დარეკვა</a>}<button className="ds-btn ds-btn--secondary" onClick={() => void copyPhone(phone)}><Copy size={16} aria-hidden="true" />კოპირება</button>{!lead.work?.doNotContact && /^5\d{8}$/.test(normalizePhoneKey(phone)) && <a className="ds-btn ds-btn--ghost calls-whatsapp" href={`https://wa.me/995${normalizePhoneKey(phone)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>}</div></div>)}{[...new Set([...lead.emails, lead.work?.contactEmail || ''].filter(Boolean))].map(email => <div className="calls-email" key={email}>{lead.work?.doNotContact ? <span>{email}</span> : <><a href={`mailto:${email}`}>{email}</a><button type="button" className="ds-btn ds-btn--ghost" aria-label={`ელფოსტის კოპირება: ${email}`} onClick={() => void copyEmail(email)}><Copy size={16} aria-hidden="true" />კოპირება</button></>}</div>)}</div>
          </div>
          <div className="calls-detail-scroll">
          {!!lead.duplicatePhoneCompanies.length && <aside className="calls-warning"><strong>ეს ნომერი სხვა კომპანიასაც აქვს</strong><p>დაკავშირებამდე გადაამოწმეთ მათი ისტორია.</p><div className="calls-toolbar">{lead.duplicatePhoneCompanies.map(other => <button className="ds-btn ds-btn--secondary" key={`${other.employerKey}:${other.phone}`} onClick={() => openLead(other.employerKey)}>{other.company} · {other.outcome || 'შედეგის გარეშე'} · {other.assignedActorLabel || 'თავისუფალი'} · {other.lastCallAt ? adminTime(other.lastCallAt) : 'ზარი არ დაფიქსირებულა'}{other.doNotContact ? ' · აღარ დავუკავშირდეთ' : ''} · ნახვა</button>)}</div></aside>}

          {readOnly && <p className="calls-muted">ჩანაწერი მხოლოდ სანახავადაა ხელმისაწვდომი.</p>}
          <div className="calls-detail-grid">
          <form id="calls-outcome-form" ref={formRef} className="calls-work-form" onSubmit={(event: SyntheticEvent<HTMLFormElement>) => { event.preventDefault(); void mutate('save'); }}>
            <fieldset disabled={busy || readOnly}><legend>ზარის შედეგი</legend><div className="calls-outcomes">{CALL_OUTCOMES.map(outcome => <button type="button" key={outcome} className={`calls-tone-${outcomeTone(outcome)}`} aria-pressed={draft.outcome === outcome} onClick={() => updateDraft({ outcome, ...(!draft.followupAt && (outcome === 'არ უპასუხა' || outcome === 'გადასარეკია') ? { followupAt: outcome === 'არ უპასუხა' ? suggestNoAnswerFollowup() : defaultFollowup() } : {}) })}>{outcome}</button>)}</div>
              {draft.outcome === 'უარი' && <div className="calls-field"><span id="calls-rejection-label">უარის მიზეზი</span><div className="calls-chips" aria-labelledby="calls-rejection-label">{CALL_REJECTION_REASONS.map(reason => <button type="button" key={reason} aria-pressed={draft.rejectionReason === reason} onClick={() => updateDraft({ rejectionReason: draft.rejectionReason === reason ? '' : reason })}>{reason}</button>)}</div></div>}
              <div className="calls-next-actions">
              {!closed ? <div className="calls-followup">
                <div className="calls-field"><label htmlFor="calls-followup">გადარეკვის დრო</label><small id="calls-followup-hint">(თბილისის დროით)</small><input id="calls-followup" aria-describedby="calls-followup-hint" type="datetime-local" value={draft.followupAt} onChange={event => updateDraft({ followupAt: event.target.value })} /></div>
                <div className="calls-chips">{[{ label: '+1 სთ', value: () => isoToTbilisiLocalInput(new Date(Date.now() + 3600000).toISOString()) }, { label: 'დღეს 18:00', value: () => atHour(0, 18) }, { label: 'ხვალ 10:00', value: () => atHour(1, 10) }, { label: 'ზეგ 10:00', value: () => atHour(2, 10) }, { label: 'გასუფთავება', value: () => '' }].map(preset => <button type="button" key={preset.label} onClick={() => updateDraft({ followupAt: preset.value() })}>{preset.label}</button>)}</div>
              </div> : draft.followupAt && <p className="calls-muted"><small>შენახვისას დაგეგმილი გადარეკვა გაუქმდება.</small></p>}
              <div className="calls-field"><label htmlFor="calls-next-step">შემდეგი ნაბიჯი</label><input id="calls-next-step" value={draft.nextStep} maxLength={2000} placeholder="მაგ. პრეზენტაციის გაგზავნა" onChange={event => updateDraft({ nextStep: event.target.value })} /></div>
              </div>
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
            </fieldset>
          </form>
          <aside className="calls-context-column">
          <details className="calls-disclosure" key={lead.employerKey} open={!isMobile}><summary>ვაკანსიები ({lead.activeJobsCount} აქტიური / {lead.totalJobsCount} სულ)</summary>{lead.activeJobsCount === 0 && <p className="calls-warning">ყველა ვაკანსია დახურულია. სამუშაო ისტორია შენარჩუნებულია.</p>}{lead.vacanciesLoaded === false && lead.totalJobsCount > 0 && <p className="calls-muted">ვაკანსიები იტვირთება…</p>}{lead.vacancies.map(vacancy => <article className="calls-history-item" key={vacancy.id}><h3><a href={vacancy.url} target="_blank" rel="noopener noreferrer">{vacancy.title}</a></h3><span className="calls-badge">{vacancy.active ? 'აქტიური' : 'დახურული'}</span><dl><dt>გამოქვეყნდა</dt><dd>{vacancy.datePosted ? adminDate(vacancy.datePosted) : '—'}</dd><dt>JOBX-ზე დაემატა</dt><dd>{vacancy.publishedAt ? adminDate(vacancy.publishedAt) : '—'}</dd><dt>ვადა</dt><dd>{vacancy.deadline ? adminDate(vacancy.deadline) : '—'}</dd><dt>ქალაქი / წყარო</dt><dd>{vacancy.city || '—'} / {vacancy.source}</dd></dl></article>)}</details>
          {queue?.settings.callScriptHint && <details className="calls-disclosure"><summary>ზარის მინიშნება</summary><p className="calls-preserve">{queue.settings.callScriptHint}</p></details>}
          <details className="calls-disclosure"><summary>ზარების ისტორია ({lead.events.length})</summary>{!lead.events.length && <p className="calls-muted">ისტორია ჯერ არ არის.</p>}{[...lead.events].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).map(event => <article className="calls-history-item" key={event.id}><small>{adminTime(event.createdAt)} · {event.actorName}</small><h3>{eventNames[event.eventType]}</h3>{event.outcome && <p>{event.outcome}{event.rejectionReason && ` · ${event.rejectionReason}`}</p>}{event.followupAt && <p>გადარეკვა: {adminTime(event.followupAt)}</p>}{event.nextStep && <p>შემდეგი ნაბიჯი: {event.nextStep}</p>}{event.note && <p className="calls-preserve">{event.note}</p>}</article>)}</details>
          </aside></div></div>
              <div className="calls-save"><button className="ds-btn ds-btn--primary" type="submit" form="calls-outcome-form" disabled={busy || readOnly}>{busy ? 'ინახება…' : 'შენახვა'}</button><button className="ds-btn ds-btn--secondary" type="button" disabled={busy || readOnly} onClick={() => void mutate('save', true)}>შენახვა და შემდეგი</button>
              {!assigned(lead) && <small className="calls-muted">შენახვისას კომპანია ავტომატურად გადმოვა თქვენზე.</small>}
              {notice && <span className="calls-muted">{notice}</span>}
              </div>
        </>}
      </section>
    </div>
    </>}
  </main>;
}
