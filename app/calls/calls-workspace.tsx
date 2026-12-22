'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import { ArrowRight, Building2, CalendarClock, Check, ChevronDown, LogOut, Mail, PencilLine, Phone, PhoneCall, RefreshCw, Search, SlidersHorizontal, Star, Users } from 'lucide-react';
import { adminDate, adminTime } from '@/lib/admin-format';
import { emailRowMatchesQuery, callFirst, leadImportance, CALL_DATE_FILTERS, CALL_EMAIL_SEGMENTS, CALL_OUTCOMES, CLOSED_OUTCOMES, isFollowupOverdue, isLeadNewCallable, isLeadWorkPending, leadMatchesDateFilter, leadMatchesPreset, leadMatchesTier, normalizePhoneKey, tbilisiLocalInputToIso, type AdminCallEmailsResponse, type CallActor, type CallDateFilter, type CallEmailSegment, type CallLeadEntityType, type CallLeadItem, type CallQueuePreset, type CallQueueResponse, type PastEmployersResponse } from '@/lib/call-center';
import { assigned, callsHref, callsMode, duplicateAlarm, duplicateTitle, entityNames, leadMark, leadReason, leadVacancy, leadWhy, nearTime, outcomeLabel, owned, showPhone, type CallsMode as Mode } from './call-format';
import { draftFrom, LeadPanel, type Draft } from './lead-panel';
import { callRequest, CallsPasswordForm, DRAFTS_KEY, errorText, leaving, logoutCalls, sessionEnded } from './calls-login';

const PAGE_SIZE = 100;
const FILTERS_KEY = 'jobx-calls-filters';
function Pagination({ total, page, onPage }: { total: number; page: number; onPage: (page: number) => void }) {
  const totalPages = Math.ceil(total / PAGE_SIZE);
  if (total <= PAGE_SIZE) return null;
  return <nav className="cw-pages" aria-label="გვერდები">
    <button type="button" disabled={page === 0} onClick={() => onPage(page - 1)}>წინა</button>
    <span>გვერდი {page + 1} / {totalPages} ({page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} / {total})</span>
    <button type="button" disabled={page >= totalPages - 1} onClick={() => onPage(page + 1)}>შემდეგი</button>
  </nav>;
}

const dateNames = { all: 'ყველა', today: 'დღეს', yesterday: 'გუშინ', last7d: 'ბოლო 7 დღე' };
/** In the list on the left the filter stands alone, so each choice says what it filters. */
const queueDateNames = { all: 'ყველა დღის', today: 'დღევანდელი', yesterday: 'გუშინდელი', last7d: 'ბოლო 7 დღის' };
const tierNames = { A: 'ცხელი', B: 'მაღალი', C: 'საშუალო', D: 'დაბალი' };
const emailSegmentNames: Record<CallEmailSegment, string> = { all_eligible: 'ყველა', hot_email: 'მაღალი პრიორიტეტი', warm_cv_email: 'CV უკვე მიიღეს', email_only: 'ტელეფონი არ აქვს', presentation: 'პრეზენტაცია ითხოვეს', interested: 'დაინტერესდა', no_answer: 'არ უპასუხა', new_with_email: 'ჯერ არ დაგვირეკავს' };
const roleNames = { admin: 'ადმინი', supervisor: 'ზედამხედველი', operator: 'ოპერატორი' };
const searchText = (item: CallLeadItem) => [item.company, item.work?.contactName ?? '', item.work?.extraPhone ?? '', item.work?.contactEmail ?? '', ...item.phones, ...item.phones.map(normalizePhoneKey), ...item.emails, item.vacancySearchText ?? ''].join(' ').toLocaleLowerCase();
const matches = (item: CallLeadItem, query: string) => {
  const text = query.trim().toLocaleLowerCase(), digits = text.replace(/\D/g, '');
  return !text || searchText(item).includes(text) || (digits.length > 3 && !/\p{L}/u.test(text) && item.phones.some(phone => normalizePhoneKey(phone).includes(normalizePhoneKey(digits))));
};

const isPast = (iso: string) => Date.parse(iso) < Date.now() - 60000;
function subscribeNarrow(onChange: () => void) {
  const media = window.matchMedia('(max-width: 900px)');
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

/** Each group in the queue has its own colour and icon, so they are told apart at a glance. */
const groups = {
  record: ['ჩაწერეთ შედეგი', PencilLine], callback: ['გადაურეკეთ', PhoneCall], agreed: ['დათანხმდა, გასაკეთებელია', Check],
  important: ['მნიშვნელოვანი', Star], fresh: ['ახალი', Phone], found: ['ნაპოვნია', Search],
} as const;
type GroupName = keyof typeof groups;
type Visit = (mode: Mode, company: string | null, replace?: boolean) => void;
/** A plain click stays on the page; a new tab or window is left to the browser. */
function CallLink({ mode, company = null, onVisit, children, ...rest }: { mode: Mode; company?: string | null; onVisit: Visit } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a {...rest} href={callsHref(mode, company)} onClick={(event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); onVisit(mode, company);
  }}>{children}</a>;
}

export function CallsWorkspace({ initialActor, initialMode, initialCompany }: { initialActor: CallActor; initialMode: Mode; initialCompany: string | null }) {
  const [queue, setQueue] = useState<CallQueueResponse | null>(null);
  const [selected, setSelected] = useState<string | null>(initialCompany);
  const [drafts, setDrafts] = useState<Map<string, Draft>>(new Map());
  const [mode, setMode] = useState<Mode>(initialMode);
  // The sidebar queue has its own search and day filter, so the base filters never hide calls.
  const [queueSearch, setQueueSearch] = useState('');
  const [queueDate, setQueueDate] = useState<CallDateFilter>('all');
  const [shown, setShown] = useState(50);
  const [search, setSearch] = useState('');
  const [owner, setOwner] = useState('all');
  const [result, setResult] = useState('all');
  const [dateFilter, setDateFilter] = useState<CallDateFilter>('all');
  const [source, setSource] = useState('all');
  const [entityType, setEntityType] = useState<'all' | CallLeadEntityType>('all');
  const [heat, setHeat] = useState('all');
  const [channel, setChannel] = useState('all');
  const [page, setPage] = useState(0);
  const [emailPage, setEmailPage] = useState(0);
  const [past, setPast] = useState<{ key: string; data: PastEmployersResponse } | null>(null);
  const [pastError, setPastError] = useState<{ key: string; message: string } | null>(null);
  const preset: CallQueuePreset = heat === 'quick_sme' || heat === 'warm_cv' ? heat : 'all';
  const tier = heat in tierNames ? heat : 'all';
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
  const emailRows = (emails?.rows ?? []).filter(row => emailRowMatchesQuery(row, search));
  const emailCsvParams = new URLSearchParams(emailParams);
  if (search.trim()) emailCsvParams.set('q', search.trim());
  emailCsvParams.set('format', 'csv');
  const emailLoading = !emails && emailError?.key !== emailKey;
  // Employers without an open vacancy are thousands, so the server searches and pages them.
  const pastChannel = channel === 'withPhone' || channel === 'email_only' ? channel : 'all';
  const pastKey = `/api/calls/past?${new URLSearchParams({ q: search.trim(), channel: pastChannel, source: source === 'all' ? '' : source, page: String(mode === 'past' ? page : 0) })}`;
  const pastList = past?.data;
  const pastLoading = mode === 'past' && past?.key !== pastKey && pastError?.key !== pastKey;
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const mutationLock = useRef(false), refreshLock = useRef(false);
  // The refresh may clear the error it caused itself, never a save or conflict message.
  // Search and filters outlive a refresh of this tab; the first render has to match the server's.
  const filtersRestored = useRef(false), draftKeys = useRef(new Set<string>());
  const draftOwner = initialActor.id ?? initialActor.role;
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = JSON.parse(window.sessionStorage.getItem(FILTERS_KEY) ?? '{}') as Record<string, unknown>;
        const text = (key: string, set: (value: string) => void) => { if (typeof saved[key] === 'string') set(saved[key]); };
        text('search', setSearch); text('source', setSource); text('owner', setOwner); text('heat', setHeat); text('channel', setChannel);
        text('result', setResult); text('emailSegment', value => setEmailSegment(value as CallEmailSegment)); text('emailStatus', setEmailStatus);
        text('date', value => setDateFilter(value as CallDateFilter)); text('type', value => setEntityType(value as 'all' | CallLeadEntityType)); text('queueDate', value => setQueueDate(value as CallDateFilter));
      } catch { /* A broken or blocked store only means starting without filters. */ }
      // A phone may drop the page during the call itself: what was being written comes back.
      try {
        const kept = JSON.parse(window.sessionStorage.getItem(DRAFTS_KEY) ?? 'null') as { actor?: string; drafts?: [string, Draft][] } | null;
        if (kept?.actor === draftOwner && kept.drafts?.length) setDrafts(old => new Map([...kept.drafts!, ...old]));
        else window.sessionStorage.removeItem(DRAFTS_KEY);
      } catch { /* Same: the page starts without them. */ }
      filtersRestored.current = true;
    }, 0);
    return () => window.clearTimeout(timer);
  }, [draftOwner]);
  useEffect(() => {
    draftKeys.current = new Set(drafts.keys());
    if (!filtersRestored.current) return;
    try {
      if (drafts.size) window.sessionStorage.setItem(DRAFTS_KEY, JSON.stringify({ actor: draftOwner, drafts: [...drafts] }));
      else window.sessionStorage.removeItem(DRAFTS_KEY);
    } catch { /* The text stays on the page itself. */ }
  }, [drafts, draftOwner]);
  useEffect(() => {
    if (!filtersRestored.current) return;
    try { window.sessionStorage.setItem(FILTERS_KEY, JSON.stringify({ search, source, owner, result, emailSegment, emailStatus, heat, channel, date: dateFilter, type: entityType, queueDate })); } catch { /* The page works without it. */ }
  }, [search, source, owner, result, emailSegment, emailStatus, heat, channel, dateFilter, entityType, queueDate]);
  const loadError = useRef('');
  const selectedRef = useRef(initialCompany);
  const openedFromList = useRef(false), listScroll = useRef<{ main: number; page: number } | null>(null);
  const generation = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null), pageSearchRef = useRef<HTMLInputElement>(null), mainRef = useRef<HTMLElement>(null), accountRef = useRef<HTMLDetailsElement>(null);
  const narrow = useSyncExternalStore(subscribeNarrow, () => window.matchMedia('(max-width: 900px)').matches, () => false);
  const actor = queue?.actor ?? initialActor;
  // An agreed call moves to the top at its minute, without waiting for the next refresh.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 15000); return () => window.clearInterval(timer); }, []);
  useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(''), 6000); return () => window.clearTimeout(timer); }, [notice]);
  const leads = queue?.leads ?? [];
  const sourceCounts = new Map<string, number>();
  for (const item of leads) for (const label of item.sourceLabels) sourceCounts.set(label, (sourceCounts.get(label) ?? 0) + 1);
  const sources = [...sourceCounts.keys()].sort();
  const lead = leads.find(item => item.employerKey === selected);
  const draft = lead ? drafts.get(lead.employerKey) ?? draftFrom(lead) : null;

  const mineOrFree = (item: CallLeadItem) => owned(item, actor) || !assigned(item);
  // Anything left unsaved leads the list, wherever the company was opened from.
  const started = leads.filter(item => drafts.has(item.employerKey) || (owned(item, actor) && !item.work?.outcome && !item.work?.followupAt && item.work?.status !== 'closed'));
  const clock = new Date(now);
  const due = leads.filter(item => mineOrFree(item) && isFollowupOverdue(item.work, clock) && !drafts.has(item.employerKey)).sort((a, b) => a.work!.followupAt!.localeCompare(b.work!.followupAt!));
  const toSend = leads.filter(item => mineOrFree(item) && item.work?.outcome === 'შეკვეთა / დათანხმდა' && !!item.work.nextStep && !drafts.has(item.employerKey));
  const callable = callFirst(leads.filter(item => isLeadNewCallable(item) && !drafts.has(item.employerKey)));
  const important = callable.filter(item => leadImportance(item));
  const fresh = callable.filter(item => !leadImportance(item) && leadMatchesDateFilter(item, queueDate));
  const later = leads.filter(item => mineOrFree(item) && isLeadWorkPending(item.work) && !isFollowupOverdue(item.work, clock) && !started.includes(item)).sort((a, b) => (a.work?.followupAt ?? 'z').localeCompare(b.work?.followupAt ?? 'z'));
  const found = queueSearch.trim() ? leads.filter(item => matches(item, queueSearch)) : null;
  const filtered = leads.filter(item => (channel === 'all' || (channel === 'withPhone' ? item.phones.length > 0 : item.contactChannel === channel)) && leadMatchesDateFilter(item, dateFilter) && (source === 'all' || item.sourceLabels.includes(source)) && (entityType === 'all' || item.entityType === entityType) && leadMatchesPreset(item, preset) && leadMatchesTier(item, tier) && (owner === 'all' || (owner === 'free' ? !assigned(item) : owner === 'mine' ? owned(item, actor) : item.work?.assignedOperatorId === owner)) && (result === 'all' || (result === 'called' ? !!item.work?.lastCallAt : item.work?.outcome === result)) && matches(item, search));
  // Looking through calls already made, the latest one comes first.
  if (result !== 'all') filtered.sort((a, b) => (b.work?.lastCallAt ?? '').localeCompare(a.work?.lastCallAt ?? ''));
  const filterKey = JSON.stringify([mode, search, owner, result, dateFilter, source, entityType, heat, channel, emailSegment, emailStatus]);
  const [previousFilterKey, setPreviousFilterKey] = useState(filterKey);
  if (previousFilterKey !== filterKey) { setPreviousFilterKey(filterKey); setPage(0); setEmailPage(0); setEmailSelection(new Set()); }
  const safePage = Math.min(page, Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1));
  const safeEmailPage = Math.min(emailPage, Math.max(0, Math.ceil(emailRows.length / PAGE_SIZE) - 1));
  const hasFilters = !!search.trim() || (mode === 'past' ? pastChannel !== 'all' || source !== 'all' : dateFilter !== 'all' || source !== 'all' || entityType !== 'all' || heat !== 'all' || (mode === 'base' && (owner !== 'all' || result !== 'all' || channel !== 'all')));
  function clearFilters() { setSearch(''); setDateFilter('all'); setSource('all'); setEntityType('all'); setHeat('all'); setOwner('all'); setResult('all'); setChannel('all'); }
  useEffect(() => {
    selectedRef.current = selected;
    // Back in the list, the operator is where they left it.
    const place = selected ? null : listScroll.current;
    if (!selected) listScroll.current = null;
    mainRef.current?.scrollTo({ top: place?.main ?? 0 });
    if (window.matchMedia('(max-width: 900px)').matches) window.scrollTo({ top: place?.page ?? 0 });
  }, [selected, filterKey, page, emailPage]);
  useEffect(() => {
    const close = (event: globalThis.MouseEvent) => { if (accountRef.current && !accountRef.current.contains(event.target as Node)) accountRef.current.open = false; };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);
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
          // An open past company is not in the queue; dropping it would close the form being filled in.
          const listed = new Set(data.leads.map(item => item.employerKey));
          const open = [...previous.values()].filter(item => !listed.has(item.employerKey) && (item.employerKey === selectedRef.current || draftKeys.current.has(item.employerKey)));
          return { ...data, leads: [...data.leads, ...open].map(item => {
            const cached = previous.get(item.employerKey);
            return cached?.vacanciesLoaded === true && cached.totalJobsCount === item.totalJobsCount && cached.activeJobsCount === item.activeJobsCount && cached.latestPublishedAt === item.latestPublishedAt
              ? { ...item, vacancies: cached.vacancies, vacanciesLoaded: true } : item;
          }) };
        });
        setError(old => old === loadError.current ? '' : old); loadError.current = '';
      }
    } catch (error) {
      if ((error as { status?: number }).status === 401) { sessionEnded(); return; }
      loadError.current = errorText(error); setError(loadError.current);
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
        if ((error as { status?: number }).status === 401) { sessionEnded(); return; }
        setError(errorText(error));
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
      if (response.status === 401) { sessionEnded(); throw new Error('სესია დასრულდა.'); }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'ელფოსტები ვერ ჩაიტვირთა.');
      return data as AdminCallEmailsResponse;
    }).then(data => {
      if (!controller.signal.aborted) { setEmailData({ key: emailKey, data }); setEmailError(null); }
    }).catch(error => {
      if (!controller.signal.aborted) setEmailError({ key: emailKey, message: errorText(error) });
    });
    return () => controller.abort();
  }, [mode, emailUrl, emailKey]);
  useEffect(() => {
    // The base also says how many past companies there are and how many of them match the search.
    if (mode !== 'past' && mode !== 'base') return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(pastKey, { signal: controller.signal, cache: 'no-store' }).then(async response => {
        if (response.status === 401) { sessionEnded(); throw new Error('სესია დასრულდა.'); }
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'ძველი კომპანიები ვერ ჩაიტვირთა.');
        if (!controller.signal.aborted) { setPast({ key: pastKey, data }); setPastError(null); }
      }).catch(error => {
        if (!controller.signal.aborted) setPastError({ key: pastKey, message: errorText(error) });
      });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [mode, pastKey, emailRevision]);
  async function markEmails(keys: string[], sent: boolean) {
    const employerKeys = [...new Set(keys)];
    if (!employerKeys.length || mutationLock.current) return;
    if (!window.confirm(sent ? `${employerKeys.length} კომპანიას ნამდვილად გაუგზავნეთ წერილი? სიის ჩამოტვირთვა წერილს არ აგზავნის.` : 'გაგზავნის მონიშვნა მოიხსნას?')) return;
    mutationLock.current = true; generation.current++; setBusy(true); setError('');
    try {
      // The endpoint accepts at most 500 employers per request.
      for (let i = 0; i < employerKeys.length; i += 500) {
        await callRequest('/api/calls/emails', { action: sent ? 'mark-sent' : 'unmark-sent', employerKeys: employerKeys.slice(i, i + 500) });
      }
      setEmailSelection(new Set()); setNotice(sent ? 'მოინიშნა, რომ წერილი გაიგზავნა.' : 'მონიშვნა მოიხსნა.');
    } catch (error) {
      if ((error as { status?: number }).status === 401) { sessionEnded(); return; }
      setError(errorText(error));
    } finally { mutationLock.current = false; setBusy(false); setEmailRevision(value => value + 1); void refresh(); }
  }
  // Refresh never replaces a draft or its optimistic-lock version.
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, 60000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  useEffect(() => {
    if (!drafts.size) return;
    const warn = (event: BeforeUnloadEvent) => { if (!leaving.current) event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [drafts.size]);
  function updateDraft(patch: Partial<Draft>) {
    if (!lead) return;
    untouched.current.delete(lead.employerKey);
    setDrafts(old => new Map(old).set(lead.employerKey, { ...(old.get(lead.employerKey) ?? draftFrom(lead)), ...patch }));
  }
  function dropDraft(key: string) { setDrafts(old => { const next = new Map(old); next.delete(key); return next; }); }
  function replaceLead(next: CallLeadItem) {
    setQueue(old => old ? { ...old, leads: old.leads.some(item => item.employerKey === next.employerKey) ? old.leads.map(item => item.employerKey === next.employerKey ? next : item) : [...old.leads, next] } : old);
  }
  const [selectionRevision, setSelectionRevision] = useState(0);
  /* A company handed out by "next company" that nobody dialled goes back to the queue when the
     operator moves on, so the list of unfinished calls holds only real calls. Skipped ones are
     not offered again in this session. */
  const untouched = useRef(new Set<string>()), skipped = useRef(new Set<string>()), seenDue = useRef(new Set<string>());
  function giveBack(key: string | null) {
    if (!key || !untouched.current.has(key) || drafts.has(key)) return;
    untouched.current.delete(key);
    const item = leads.find(entry => entry.employerKey === key);
    if (!item?.work || !owned(item, actor) || item.work.outcome || item.work.lastCallAt || item.work.followupAt) return;
    skipped.current.add(key);
    void callRequest<{ lead: CallLeadItem }>('/api/calls/leads', { action: 'release', employerKey: key, expectedVersion: item.work.version })
      .then(result => replaceLead(result.lead)).catch(() => undefined);
  }
  /* The address names the page and the open company: the browser's Back returns to the list,
     a refresh keeps the company and a link can be sent or opened in a new tab. */
  function show(next: Mode, key: string | null) {
    if (key !== selected) giveBack(selected);
    if (!selected && key) listScroll.current = { main: mainRef.current?.scrollTop ?? 0, page: window.scrollY };
    if (!key && next !== mode) listScroll.current = null;
    setMode(next); setSelected(key); setSelectionRevision(value => value + 1); setNotice(''); setError('');
  }
  /** Going from call to call replaces the address, so Back leads to the list and not through every earlier call. */
  function visit(next: Mode, key: string | null, replace = false) {
    const address = callsHref(next, key);
    if (address !== window.location.pathname + window.location.search) {
      if (replace && selected && next === mode) window.history.replaceState(null, '', address);
      else {
      openedFromList.current = !selected && !!key && next === mode;
      window.history.pushState(null, '', address);
      }
    }
    show(next, key);
  }
  function close() { if (openedFromList.current) { openedFromList.current = false; window.history.back(); } else visit(mode, null, true); }
  useEffect(() => {
    const onPop = () => {
      if (window.location.pathname !== '/calls') return;
      openedFromList.current = false;
      const params = new URLSearchParams(window.location.search);
      show(callsMode(params.get('view')), params.get('company') || null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  });
  const loaded = !!queue;
  const needsDetail = !!selected && (!lead || lead.vacanciesLoaded === false);
  // A failed vacancy list says so in its own box, with a retry, instead of loading forever.
  const [detailFailed, setDetailFailed] = useState<string | null>(null);
  useEffect(() => {
    if (!selected || !loaded || !needsDetail || busy) return;
    const controller = new AbortController();
    const revision = generation.current;
    fetch(`/api/calls/leads?key=${encodeURIComponent(selected)}`, { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        if (response.status === 401) { sessionEnded(); throw new Error('სესია დასრულდა.'); }
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'ვაკანსიები ვერ ჩაიტვირთა.');
        if (!controller.signal.aborted && generation.current === revision) { replaceLead(data.lead); setDetailFailed(null); }
      }).catch(() => { if (!controller.signal.aborted) setDetailFailed(selected); });
    return () => controller.abort();
  }, [selected, loaded, needsDetail, selectionRevision, busy, lead?.totalJobsCount, lead?.activeJobsCount, lead?.latestPublishedAt, lead?.work?.version]);
  async function claimNext(): Promise<boolean> {
    if (mutationLock.current) return false;
    mutationLock.current = true; generation.current++; setBusy(true); setError(''); setNotice('');
    try {
      const result = await callRequest<{ lead: CallLeadItem | null }>('/api/calls/leads', { action: 'claim-next', dateFilter: queueDate, phoneOnly: true, skip: [...skipped.current].slice(-200) });
      if (!result.lead) {
        // The round is over: the last one goes back, and skipped ones may be offered again.
        visit(mode, null); skipped.current.clear(); seenDue.current.clear(); setNotice(queueDate === 'all' ? 'ახალი კომპანიები დასრულდა.' : 'ამ დღის ახალი კომპანიები დასრულდა.'); return false; }
      const next = result.lead;
      replaceLead(next);
      untouched.current.add(next.employerKey);
      setDrafts(old => old.has(next.employerKey) ? new Map(old).set(next.employerKey, { ...old.get(next.employerKey)!, version: next.work?.version ?? 0 }) : old);
      setQueueSearch('');
      // The previous one is given back only now, so it is not handed out again at once.
      visit('calls', next.employerKey, true);
      return true;
    } catch (error) {
      if ((error as { status?: number }).status === 401) { sessionEnded(); return false; }
      setError(errorText(error));
      return false;
    } finally { mutationLock.current = false; setBusy(false); void refresh(); }
  }
  /** Agreed calls come first, then a new company. */
  async function goNext(): Promise<boolean> {
    // A skipped due call stays in the list on the left; next company offers it again only when the new ones run out.
    if (selected) seenDue.current.add(selected);
    const next = due.find(item => !seenDue.current.has(item.employerKey));
    if (next) { seenDue.current.add(next.employerKey); visit('calls', next.employerKey, true); return true; }
    return claimNext();
  }
  /** Unsaved text is never lost by moving on; the page says where it waits. */
  async function skipToNext() {
    const unsaved = lead && drafts.has(lead.employerKey) ? lead.company : '';
    if (await goNext() && unsaved) setNotice(`${unsaved}: ჩანაწერი შეუნახავია, სიის თავშია.`);
  }
  async function mutate(action: 'claim' | 'release' | 'save', options: { force?: boolean; draft?: Draft; done?: string; step?: boolean } = {}): Promise<string | null> {
    if (!lead || mutationLock.current) return null;
    const key = lead.employerKey, value = options.draft ?? draft!;
    const closed = !!value.outcome && CLOSED_OUTCOMES.has(value.outcome);
    mutationLock.current = true; generation.current++; setBusy(true); setError(''); setNotice('');
    try {
      const result = await callRequest<{ lead: CallLeadItem }>('/api/calls/leads', {
        action, employerKey: key, expectedVersion: action === 'save' ? value.version : lead.work?.version ?? 0,
        ...(action === 'claim' ? { force: !!options.force } : {}),
        ...(action === 'save' ? {
          contactName: value.contactName, contactRole: value.contactRole, contactEmail: value.contactEmail, extraPhone: value.extraPhone, nextStep: value.nextStep, isUrgent: value.isUrgent, ...(options.step ? { done: true } : {}),
          ...(value.note.trim() || value.outcome ? { note: value.note } : {}),
          ...(value.outcome ? { outcome: value.outcome, correction: value.correction, rejectionReason: value.outcome === 'უარი' ? value.rejectionReason : '', followupAt: closed ? null : value.followupAt || null } : {}),
        } : {}),
      });
      replaceLead(result.lead);
      setDrafts(old => {
        const updated = new Map(old);
        if (action === 'save') updated.delete(key);
        else if (updated.has(key)) updated.set(key, { ...updated.get(key)!, version: result.lead.work?.version ?? 0 });
        return updated;
      });
      const followup = result.lead.work?.followupAt;
      const message = options.done ?? (action === 'save' ? value.outcome && followup ? `შენახულია. შემდეგი ზარი: ${nearTime(followup)}` : 'შენახულია.' : action === 'claim' ? 'კომპანია თქვენზეა.' : 'კომპანია გათავისუფლდა.');
      setNotice(message);
      return message;
    } catch (error) {
      if ((error as { status?: number }).status === 401) { sessionEnded(); return null; }
      if ((error as { status?: number }).status === 409) {
        // Keep the typed text while taking over the newer version.
        if (action === 'save') setDrafts(old => new Map(old).set(key, old.get(key) ?? value));
        try {
          const latest = await callRequest<{ lead: CallLeadItem }>(`/api/calls/leads?key=${encodeURIComponent(key)}`, undefined, 'GET');
          replaceLead(latest.lead);
          setDrafts(old => old.has(key) ? new Map(old).set(key, { ...old.get(key)!, version: latest.lead.work?.version ?? 0 }) : old);
          const taken = actor.role === 'operator' && assigned(latest.lead) && !owned(latest.lead, actor);
          setError(action === 'save' ? taken ? `ამ კომპანიაზე უკვე მუშაობს ${latest.lead.work?.assignedActorLabel}. თქვენი ჩანაწერი არ შენახულა: ტექსტი დააკოპირეთ ან წაშალეთ ფორმის ბოლოში.` : 'ეს ჩანაწერი ამასობაში სხვამ შეცვალა. თქვენი ტექსტი შენარჩუნებულია: ნახეთ ისტორია და ხელახლა შეინახეთ.' : errorText(error));
        } catch { setError('ჩანაწერი შეიცვალა, ახალი მონაცემები კი ვერ ჩაიტვირთა. თქვენი ტექსტი შენარჩუნებულია. სცადეთ ხელახლა.'); }
      } else setError(errorText(error));
      return null;
    } finally { mutationLock.current = false; setBusy(false); void refresh(); }
  }
  async function save(next: boolean) {
    if (!lead || !draft) return;
    const at = draft.followupAt && draft.outcome && !CLOSED_OUTCOMES.has(draft.outcome) ? tbilisiLocalInputToIso(draft.followupAt) : null;
    const unchanged = draft.correction && !!at && !!lead.work?.followupAt && Math.abs(Date.parse(at) - Date.parse(lead.work.followupAt)) < 60000;
    if (at && !unchanged && isPast(at)) { setError('შემდეგი ზარის დრო უკვე გასულია. აირჩიეთ სხვა დრო.'); return; }
    if (draft.outcome === 'აღარ დავუკავშირდეთ' && lead.work?.outcome !== draft.outcome && !window.confirm(`${lead.company}: ნამდვილად ითხოვეს, აღარ დავურეკოთ? ამ ნომერზე ვეღარავინ დარეკავს.`)) return;
    const company = lead.company, message = await mutate('save');
    // The next company opens at once, so the confirmation names the one just saved.
    if (message !== null && next && await goNext()) setNotice(`${company}: ${message}`);
  }
  // Dialling or copying the number shows everyone who is on this company.
  function startCall() {
    if (!lead) return;
    untouched.current.delete(lead.employerKey);
    if (!assigned(lead)) void mutate('claim', { done: '' });
  }
  async function copy(text: string, done: string) {
    try { await navigator.clipboard.writeText(text); setNotice(done); }
    catch { setError('კოპირება ვერ მოხერხდა. მონიშნეთ და ხელით დააკოპირეთ.'); }
  }
  function reload() { setEmailRevision(value => value + 1); void refresh(); }
  const mayLeave = () => !drafts.size || window.confirm('შეუნახავი ჩანაწერი გაქვთ. გასვლისას დაიკარგება. მაინც გახვიდეთ?');
  function keepDrafts(event: MouseEvent) { if (!mayLeave()) event.preventDefault(); }
  function leave() {
    if (!mayLeave()) return;
    try { window.sessionStorage.removeItem(FILTERS_KEY); } catch { /* Nothing was kept. */ }
    void logoutCalls(actor).catch(error => setError(errorText(error)));
  }
  const queueRows = found ? found.slice(0, shown) : [...started, ...due, ...toSend, ...important, ...fresh.slice(0, shown)];
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const field = (event.target as HTMLElement).closest<HTMLElement>('input, textarea, select, [contenteditable="true"]');
      if (field && event.key === 'Escape') { field.blur(); return; }
      if (field || event.metaKey || event.ctrlKey || event.altKey || narrow || passwordOpen) return;
      // The key's place counts, not its letter: the Georgian layout works the same.
      if (event.code === 'KeyN' && !event.repeat) { event.preventDefault(); void skipToNext(); }
      if (event.key === '/' || event.code === 'Slash') { event.preventDefault(); (mode === 'calls' || selected ? searchRef : pageSearchRef).current?.focus(); }
      if (mode === 'calls' && (event.code === 'KeyJ' || event.code === 'KeyK')) {
        event.preventDefault();
        const index = queueRows.findIndex(item => item.employerKey === selected);
        const item = queueRows[Math.max(0, Math.min(queueRows.length - 1, index + (event.code === 'KeyJ' ? 1 : -1)))];
        if (item) visit('calls', item.employerKey, true);
      }
      if (event.key === 'Escape' && selected) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => { if (!narrow && selected) document.querySelector('.cw-row[aria-current]')?.scrollIntoView({ block: 'nearest' }); }, [narrow, selected]);

  const row = (item: CallLeadItem, why: string, time?: string | null) => {
    // Only a real warning gets a line here; the rest of what is known shows when the company opens.
    const alarm = item.duplicatePhoneCompanies.some(other => duplicateAlarm(other, actor));
    const strong = [drafts.has(item.employerKey) && 'შეუნახავი ჩანაწერი', time && nearTime(time), why].filter(Boolean).join(' · ');
    return <li key={item.employerKey}><CallLink className="cw-row" aria-current={mode === 'calls' && selected === item.employerKey ? 'true' : undefined} mode="calls" company={item.employerKey} onVisit={(next, key) => visit(next, key, true)}>
      <b>{item.company}</b>
      {strong && <span>{strong}</span>}
      <small>{[assigned(item) && !owned(item, actor) && `მუშაობს ${item.work?.assignedActorLabel}`, leadVacancy(item)].filter(Boolean).join(' · ')}</small>
      {alarm && <small className="cw-row-alarm">{duplicateTitle(item.duplicatePhoneCompanies, actor)}</small>}
      {!alarm && !item.work?.lastCallAt && item.duplicatePhoneCompanies.some(other => other.lastCallAt) && <small>{duplicateTitle(item.duplicatePhoneCompanies, actor)}</small>}
    </CallLink></li>;
  };
  const heading = (name: GroupName, count: number, extra?: ReactNode) => { const [title, Icon] = groups[name]; return <h2><Icon size={17} aria-hidden="true" />{title}<b>{count}</b>{extra}</h2>; };
  const group = (name: GroupName, items: CallLeadItem[], why: (item: CallLeadItem) => string, time = false) => items.length > 0 && <section className={`cw-group cw-group--${name}`}>{heading(name, items.length)}<ul>{items.map(item => row(item, why(item), time ? item.work?.followupAt : null))}</ul></section>;
  const resultOf = (item: CallLeadItem) => item.work?.outcome ? outcomeLabel(item.work.outcome) : leadWhy(item);
  const nav = <nav className="cw-nav" aria-label="ქოლცენტრის გვერდები">
    {([['calls', 'ზარები', Phone], ['base', 'ბაზა', Building2], ['emails', 'წერილები', Mail]] as const).map(([value, label, Icon]) => <CallLink key={value} aria-current={mode === value || (value === 'base' && mode === 'past') ? 'page' : undefined} mode={value} onVisit={visit}><Icon size={20} aria-hidden="true" />{label}</CallLink>)}
    {actor.role === 'admin' && <Link href="/admin/calls" onClick={keepDrafts}><Users size={20} aria-hidden="true" />გუნდი</Link>}
  </nav>;
  const select = (label: string, value: string, onChange: (value: string) => void, options: [string, string][]) => <label className="cw-select"><span>{label}</span><select value={value} onChange={event => onChange(event.target.value)}>{options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>;
  const searchBox = <label className="cw-search"><Search size={17} aria-hidden="true" /><span className="cw-sr">ძებნა</span><input ref={pageSearchRef} type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={narrow ? 'ძებნა' : mode === 'emails' ? 'კომპანია, ნომერი ან ელფოსტა' : 'კომპანია, ნომერი, ელფოსტა ან ვაკანსია'} /></label>;
  const sourceFilter = select('წყარო', source, setSource, [['all', 'ყველა'], ...sources.map(value => [value, value] as [string, string])]);
  const commonFilters = <>
    {select('გამოქვეყნდა', dateFilter, value => setDateFilter(value as CallDateFilter), CALL_DATE_FILTERS.map(value => [value, dateNames[value]]))}
    {mode === 'emails' && sourceFilter}
    {select('ტიპი', entityType, value => setEntityType(value as typeof entityType), [['all', 'ყველა'], ...Object.entries(entityNames)])}
    {select('პრიორიტეტი', mode === 'emails' ? tier : heat, setHeat, [['all', 'ყველა'], ...(mode === 'emails' ? [] : [['quick_sme', 'მცირე ბიზნესი, მობილურით'], ['warm_cv', 'CV უკვე მიიღეს']] as [string, string][]), ...Object.entries(tierNames)])}
  </>;
  const clear = hasFilters && <button type="button" className="cw-link" onClick={clearFilters}>ფილტრების მოხსნა</button>;
  // Search stays in sight; the rarely used filters fold away and say how many are on.
  const commonCount = [dateFilter !== 'all', source !== 'all', entityType !== 'all', heat !== 'all'].filter(Boolean).length;
  const moreFilters = (count: number, children: ReactNode) => <>
    <div className="cw-filters cw-searchline">{searchBox}<button type="button" className="cw-filter-toggle" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}><SlidersHorizontal size={17} aria-hidden="true" />ფილტრები{count > 0 && <b>{count}</b>}</button>{clear}</div>
    {filtersOpen && <div className="cw-filters">{children}</div>}
  </>;
  const baseCount = mode === 'past' ? Number(pastChannel !== 'all') : commonCount - Number(source !== 'all') + [owner !== 'all', result !== 'all', channel !== 'all'].filter(Boolean).length;
  // The site a vacancy came from is the most used filter here, so it stays in sight with its count.
  const siteRows: [string, number][] = mode === 'past' ? (pastList?.sources ?? []).map(item => [item.label, item.count]) : [...sourceCounts].sort((a, b) => b[1] - a[1]);
  if (source !== 'all' && !siteRows.some(([label]) => label === source)) siteRows.push([source, 0]);
  const siteTotal = mode === 'past' ? pastList?.all : queue?.counts.all;
  const sites = <fieldset className="cw-tabs cw-sites"><legend>რომელი საიტიდან</legend>{[['all', siteTotal] as const, ...siteRows].map(([value, count]) => <button type="button" key={value} aria-pressed={source === value} onClick={() => setSource(value)}>{value === 'all' ? 'ყველა' : value} <span>{count ?? '—'}</span></button>)}</fieldset>;
  const sentView = emailStatus === 'sent';
  const emailTargets = emailSelection.size ? [...emailSelection] : emailRows.map(item => item.employerKey);
  const today = queue?.today;

  return <div className={`cw cw-mode-${mode}${selected ? ' cw-open' : ''}`}>
    <div className="cw-live" aria-live="polite">{notice && <p className="cw-notice">{notice}</p>}</div>
    <aside className="cw-bar" aria-label="ზარების რიგი">
      <div className="cw-top">{/* eslint-disable-next-line @next/next/no-img-element */}
        <CallLink aria-label="ქოლცენტრის დასაწყისი" mode="calls" onVisit={visit}><img src="/brand/jobx-mark.png" alt="" width={34} height={26} /></CallLink><h1>ქოლცენტრი</h1>
        <button type="button" className="cw-refresh" aria-label="სიის განახლება" title="სიის განახლება" disabled={loading || busy} onClick={reload}><RefreshCw size={18} aria-hidden="true" /></button>
        <details className="cw-account" ref={accountRef}><summary>{actor.role === 'admin' ? 'ადმინი' : actor.displayName.split(' ')[0]}<ChevronDown size={16} aria-hidden="true" /></summary><div>
          <small>{roleNames[actor.role]}</small>
          {actor.role === 'admin' ? <Link href="/admin" onClick={keepDrafts}>ადმინის პანელი</Link> : <button type="button" onClick={() => { setPasswordOpen(true); accountRef.current!.open = false; }}>პაროლის შეცვლა</button>}
          <button type="button" disabled={loading || busy} onClick={() => { reload(); accountRef.current!.open = false; }}>სიის განახლება</button>
          <button type="button" disabled={busy} onClick={leave}>გასვლა</button>
        </div></details>
      </div>
      {nav}
      <button type="button" className="cw-next" disabled={busy} aria-keyshortcuts="n" onClick={() => void skipToNext()}>შემდეგი კომპანია<ArrowRight size={18} aria-hidden="true" /></button>
      {error && <p className="cw-alert cw-bar-alert" role="alert">{error}</p>}
      <label className="cw-search cw-search--bar"><Search size={17} aria-hidden="true" /><span className="cw-sr">კომპანიის ან ნომრის ძებნა</span><input ref={searchRef} type="search" value={queueSearch} onChange={event => { setQueueSearch(event.target.value); setShown(50); }} placeholder="კომპანია ან ნომერი" /></label>
      <div className="cw-queue" aria-busy={loading}>
        {!queue && <p className="cw-bar-note">{loading ? 'სია იტვირთება…' : 'სია ვერ ჩაიტვირთა.'}</p>}
        {found ? <section className="cw-group cw-group--found">{heading('found', found.length)}<ul>{found.slice(0, shown).map(item => row(item, resultOf(item)))}</ul>{found.length > shown && <button type="button" className="cw-bar-more" onClick={() => setShown(shown + 50)}>მეტის ჩვენება</button>}{queue && !found.length && <><p className="cw-bar-note">აქ ვერ მოიძებნა.</p><button type="button" className="cw-bar-more" onClick={() => { const text = queueSearch; clearFilters(); setSearch(text); setQueueSearch(''); visit('past', null); }}>ძველ კომპანიებში ძებნა</button></>}</section> : queue && <>
          {group('record', started, leadWhy)}
          {group('callback', due, resultOf, true)}
          {group('agreed', toSend, item => item.work?.nextStep ?? '')}
          {later.length > 0 && <details className="cw-group cw-group--later"><summary><CalendarClock size={17} aria-hidden="true" />დაგეგმილი ზარები<b>{later.length}</b></summary><ul>{later.map(item => row(item, resultOf(item), item.work?.followupAt))}</ul></details>}
          {group('important', important, leadWhy)}
          <section className="cw-group cw-group--fresh">{heading('fresh', fresh.length, <select aria-label="როდის დაიდო ვაკანსია" value={queueDate} onChange={event => { setQueueDate(event.target.value as CallDateFilter); setShown(50); }}>{CALL_DATE_FILTERS.map(value => <option key={value} value={value}>{queueDateNames[value]}</option>)}</select>)}
            <ul>{fresh.slice(0, shown).map(item => row(item, leadWhy(item)))}</ul>
            {fresh.length > shown && <button type="button" className="cw-bar-more" onClick={() => setShown(shown + 50)}>მეტის ჩვენება</button>}
            {!fresh.length && <p className="cw-bar-note">აქ კომპანია არ არის.</p>}</section>
        </>}
      </div>
      <div className="cw-exit">
        <p><b>{actor.displayName}</b>{actor.displayName !== roleNames[actor.role] && <small>{roleNames[actor.role]}</small>}</p>
        {actor.role === 'admin' ? <Link href="/admin" onClick={keepDrafts}>ადმინის პანელი</Link> : <button type="button" onClick={() => setPasswordOpen(true)}>პაროლის შეცვლა</button>}
        <button type="button" disabled={busy} onClick={leave}><LogOut size={16} aria-hidden="true" />გასვლა</button>
      </div>
    </aside>

    <main className="cw-main" ref={mainRef}>
      {error && <p className="cw-alert" role="alert">{error} <button type="button" className="cw-link" onClick={() => setError('')}>დახურვა</button></p>}
      {passwordOpen && <section className="cw-card cw-password calls-page"><h2>პაროლის შეცვლა</h2><CallsPasswordForm actor={actor} onDone={() => { setPasswordOpen(false); setNotice('პაროლი შეიცვალა.'); }} /><button type="button" className="cw-link" onClick={() => setPasswordOpen(false)}>დახურვა</button></section>}
      {mode === 'calls' && today && <p className="cw-today"><span><b>{today.calls}</b> ზარი დღეს</span><span><b>{today.answered}</b> უპასუხა</span><span><b>{today.interested}</b> დაინტერესდა</span><span><b>{today.won}</b> დათანხმდა</span></p>}
      {selected ? lead && draft ? <LeadPanel key={lead.employerKey} lead={lead} draft={draft} actor={actor} hint={queue?.settings.callScriptHint ?? ''} busy={busy} dirty={drafts.has(lead.employerKey)} vacanciesFailed={detailFailed === lead.employerKey} onRetryVacancies={() => { setDetailFailed(null); setSelectionRevision(value => value + 1); }} openLink={(key, label) => <CallLink className="cw-btn" mode={mode} company={key} onVisit={visit}>{label}</CallLink>}
        now={now} onDraft={updateDraft} onDiscard={() => dropDraft(lead.employerKey)} onStart={startCall} onClaim={force => void mutate('claim', { force })} onRelease={() => void mutate('release')} onSave={next => void save(next)}
        onSent={() => void mutate('save', { draft: { ...draftFrom(lead), nextStep: '' }, step: true, done: 'საქმე დასრულდა.' })} onBack={close} onCopy={(text, done) => { void copy(text, done); if (done.startsWith('ნომერი')) startCall(); }} />
        : detailFailed === selected ? <div className="cw-empty"><h2>კომპანია ვერ გაიხსნა</h2><p>შეიძლება ბმული ძველია ან კავშირი გაწყდა.</p><button type="button" className="cw-btn cw-btn--main" onClick={() => { setDetailFailed(null); setSelectionRevision(value => value + 1); }}>ხელახლა ცდა</button><button type="button" className="cw-link" onClick={close}>უკან, სიაში</button></div>
        : <p className="cw-empty">კომპანია იტვირთება…</p>
      : mode === 'calls' ? !queue ? <p className="cw-empty">{loading ? 'სია იტვირთება…' : 'სია ვერ ჩაიტვირთა.'}</p> : <div className="cw-empty"><Phone size={30} aria-hidden="true" /><h2>დაიწყეთ შემდეგი ზარით</h2><p>ჯერ გაიხსნება ის, ვისაც ახლა უნდა გადაურეკოთ, შემდეგ მნიშვნელოვანი და ახალი კომპანიები. შეგიძლიათ სიიდანაც აირჩიოთ.</p><button type="button" className="cw-btn cw-btn--main" disabled={busy} onClick={() => void skipToNext()}>შემდეგი კომპანია<ArrowRight size={18} aria-hidden="true" /></button></div>
      : mode === 'emails' ? <section aria-busy={emailLoading}>
        <header className="cw-head"><h2>წერილები</h2><p>საიტი წერილს თავად არ აგზავნის. დააკოპირეთ ელფოსტები, გააგზავნეთ თქვენი ფოსტიდან და შემდეგ დააჭირეთ „გავაგზავნე“.</p></header>
        <fieldset className="cw-switch"><legend className="cw-sr">მდგომარეობა</legend>{([['unsent', 'გასაგზავნი'], ['sent', 'გაგზავნილი']] as const).map(([value, label]) => <button type="button" key={value} aria-pressed={emailStatus === value || (value === 'unsent' && emailStatus === 'all')} onClick={() => setEmailStatus(value)}>{label}</button>)}</fieldset>
        {/* Empty groups are hidden: they only add buttons that lead nowhere. */}
        <fieldset className="cw-tabs"><legend className="cw-sr">ვის ვწერთ</legend>{CALL_EMAIL_SEGMENTS.filter(value => !emails || value === 'all_eligible' || value === emailSegment || emails.counts[value] > 0).map(value => <button type="button" key={value} aria-pressed={emailSegment === value} onClick={() => setEmailSegment(value)}>{emailSegmentNames[value]} <span>{emails?.counts[value] ?? '—'}</span></button>)}</fieldset>
        {moreFilters(commonCount, commonFilters)}
        {emailRows.length > 0 && <div className="cw-actions">
          <button type="button" className="cw-btn" onClick={() => void copy([...new Set(emailRows.map(item => item.email))].join('; '), 'ელფოსტები დაკოპირდა.')}>ელფოსტების კოპირება ({emailRows.length})</button>
          <a className="cw-btn" href={`/api/calls/emails?${emailCsvParams}`} download>სიის ჩამოტვირთვა</a>
          {sentView ? emailSelection.size > 0 && <button type="button" className="cw-btn" disabled={busy} onClick={() => void markEmails([...emailSelection], false)}>მონიშვნის მოხსნა ({emailSelection.size})</button>
            : <button type="button" className="cw-btn cw-btn--main cw-push" disabled={busy} onClick={() => void markEmails(emailTargets, true)}>{emailSelection.size ? `მონიშნულები გავაგზავნე (${emailSelection.size})` : `ყველა გავაგზავნე (${emailRows.length})`}</button>}
        </div>}
        {emailError?.key === emailKey && <p className="cw-alert" role="alert">{emailError.message}</p>}
        {!emailRows.length ? <p className="cw-empty">{emailLoading ? 'ელფოსტები იტვირთება…' : sentView ? 'გაგზავნილი წერილი აქ ჯერ არ არის.' : 'გასაგზავნი აღარაფერია.'}</p> : <div className="cw-card cw-list">
          <label className="cw-check cw-all"><input type="checkbox" checked={emailRows.every(item => emailSelection.has(item.employerKey))} onChange={event => setEmailSelection(event.target.checked ? new Set(emailRows.map(item => item.employerKey)) : new Set())} />ყველას მონიშვნა</label>
          {emailRows.slice(safeEmailPage * PAGE_SIZE, (safeEmailPage + 1) * PAGE_SIZE).map(item => <article className="cw-mail" key={item.employerKey + item.email}>
            <label className="cw-check"><input type="checkbox" checked={emailSelection.has(item.employerKey)} onChange={event => setEmailSelection(old => { const next = new Set(old); if (event.target.checked) next.add(item.employerKey); else next.delete(item.employerKey); return next; })} /><span className="cw-sr">მონიშვნა: {item.company}</span></label>
            <div><CallLink mode="emails" company={item.employerKey} onVisit={visit}>{item.company}</CallLink><span>{item.email}</span></div>
            <small>{item.activeJobsCount} აქტიური ვაკანსია · {item.sources.join(', ')}{item.emailOutreachSentAt && <><br />გაიგზავნა {adminTime(item.emailOutreachSentAt)} · {item.emailOutreachSentBy}</>}</small>
            <button type="button" className="cw-btn" disabled={busy} onClick={() => void markEmails([item.employerKey], !item.emailOutreachSentAt)}>{item.emailOutreachSentAt ? 'მონიშვნის მოხსნა' : 'გავაგზავნე'}</button>
          </article>)}
        </div>}
        <Pagination total={emailRows.length} page={safeEmailPage} onPage={setEmailPage} />
      </section> : <section>
        <header className="cw-head"><h2>ბაზა</h2></header>
        <fieldset className="cw-tabs"><legend className="cw-sr">რომელი კომპანიები</legend><button type="button" aria-pressed={mode === 'base'} onClick={() => visit('base', null)}>აქტიური ვაკანსიით და დარეკილები <span>{queue?.counts.all ?? '—'}</span></button><button type="button" aria-pressed={mode === 'past'} onClick={() => visit('past', null)}>ძველი კომპანიები {pastList && <span>{pastList.all}</span>}</button></fieldset>
        {sites}
        {moreFilters(baseCount, <>{select('კონტაქტი', channel, setChannel, [['all', 'ყველა'], ['withPhone', 'ტელეფონით'], ['email_only', 'მხოლოდ ელფოსტით'], ...(mode === 'base' ? [['none', 'კონტაქტის გარეშე'] as [string, string]] : [])])}
          {mode === 'base' && <>{commonFilters}{select('შედეგი', result, setResult, [['all', 'ყველა'], ['called', 'ვისაც დაურეკეს'], ...CALL_OUTCOMES.map(value => [value, outcomeLabel(value)] as [string, string])])}{select('ვინ მუშაობს', owner, setOwner, [['all', 'ყველა'], ['mine', 'მე'], ['free', 'არავინ'], ...(queue?.operators ?? []).filter(item => item.id !== actor.id).map(item => [item.id, item.displayName] as [string, string])])}</>}</>)}
        {mode === 'past' ? <>
          {pastError?.key === pastKey && <p className="cw-alert" role="alert">{pastError.message}</p>}
          {pastList?.rows.length ? <ul className="cw-card cw-list" aria-busy={pastLoading}>{pastList.rows.map(item => <li key={item.employerKey}><CallLink mode="past" company={item.employerKey} onVisit={visit}><span><b>{item.company}</b><small>{item.lastTitle}</small></span><span>{item.phones[0] ? showPhone(item.phones[0]) : item.emails[0]}{item.phones[0] && item.emails[0] && <small>{item.emails[0]}</small>}</span><span><small>{item.sourceLabels.join(', ')}</small><small>ბოლო ვაკანსია: {item.lastPosted ? adminDate(item.lastPosted) : '—'}</small></span></CallLink></li>)}</ul> : pastError?.key !== pastKey && <p className="cw-empty">{pastLoading ? 'სია იტვირთება…' : 'ასეთი კომპანია ვერ მოიძებნა.'}</p>}
          <Pagination total={pastList?.total ?? 0} page={page} onPage={setPage} />
        </> : <>
          {filtered.length ? <ul className="cw-card cw-list">{filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE).map(item => { const mark = leadMark(item); return <li key={item.employerKey}><CallLink mode="base" company={item.employerKey} onVisit={visit}><span><b>{item.company}</b><small>{leadReason(item)}</small><small>{[item.sourceLabels.join(', '), item.activeJobsCount ? `აქტიური ვაკანსია: ${item.activeJobsCount}` : 'აქტიური ვაკანსია აღარ აქვს', item.latestDatePosted && `ბოლოს დადო ${adminDate(item.latestDatePosted)}`].filter(Boolean).join(' · ')}</small></span><span>{item.phones[0] ? showPhone(item.phones[0]) : item.emails[0] ?? 'კონტაქტი არ აქვს'}{item.phones[0] && item.emails[0] && <small>{item.emails[0]}</small>}</span><span><b className={`cw-state cw-tone-${mark.tone}`}><i><mark.icon size={14} aria-hidden="true" /></i>{mark.label}</b><small>{[assigned(item) && item.work?.assignedActorLabel, item.work?.lastCallAt && nearTime(item.work.lastCallAt)].filter(Boolean).join(' · ') || (item.duplicatePhoneCompanies.length ? duplicateTitle(item.duplicatePhoneCompanies, actor) : '')}</small></span></CallLink></li>; })}</ul> : <p className="cw-empty">{loading && !queue ? 'სია იტვირთება…' : 'ასეთი კომპანია ვერ მოიძებნა.'}</p>}
          {!!search.trim() && past?.key === pastKey && past.data.total > 0 && <p className="cw-also">ძველ კომპანიებშიც მოიძებნა {past.data.total}. <button type="button" className="cw-link" onClick={() => visit('past', null)}>ნახვა</button></p>}
          <Pagination total={filtered.length} page={safePage} onPage={setPage} />
        </>}
      </section>}
    </main>
    <div className="cw-foot">{nav}</div>
  </div>;
}
