'use client';
import { placementLabels } from '@/lib/placement';
import { rejectionText, rejectionGuidance } from '@/lib/job-rejection';
import './job-rejection.css';
import Link from 'next/link';
import { canPromoteJob } from './jobs/placement-eligibility';
import { candidateStages, stageLabels, type Candidate, type CandidateStage } from '@/lib/company-candidates';
import { StatusMark } from './status-mark';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { companyRequest, formatTime } from './company-api';
type Draft = { id: string; jobId: string | null; title: string; updatedBy: string; updatedAt: string };
import './billing.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Search,
  ExternalLink,
  MoreHorizontal,
  Copy,
  Archive,
  Pencil,
  RotateCcw,
  ArrowDownUp,
  ArrowUpRight,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '@/components/ui/dropdown-menu';
import {
  daysLeft,
  deadlineText,
  formatDate,
  formatUntilDate,
  inGroup,
  isClosed,
  isExpired,
  jobStatus,
  salaryText,
  type CompanyJob,
  type JobGroup,
} from './company-api';

type Sort = 'new' | 'deadline' | 'title';
const sorts: { value: Sort; label: string }[] = [
  { value: 'new', label: 'ბოლოს დამატებული' },
  { value: 'deadline', label: 'ვადის მიხედვით' },
  { value: 'title', label: 'დასახელებით' },
];
type Group = JobGroup | 'soon';
const groups: { id: Group; label: string }[] = [
  { id: 'all', label: 'ყველა' },
  { id: 'active', label: 'აქტიური' },
  { id: 'soon', label: 'ვადა იწურება' },
  { id: 'review', label: 'განხილვაში' },
  { id: 'fix', label: 'გასასწორებელი' },
  { id: 'closed', label: 'დახურული' },
];
/** From this many days on, the row itself offers to prolong the vacancy. */
const soonDays = 3;
/** The „ვადა იწურება“ tab looks a week ahead. */
const expiringDays = 7;
const inTab = (job: CompanyJob, group: Group) => {
  if (group !== 'soon') return inGroup(job, group);
  const left = daysLeft(job.form.deadline);
  return inGroup(job, 'active') && left !== null && left >= 0 && left <= expiringDays;
};
/** Tabs that appear only when they have something in them. */
const occasional: Group[] = ['soon', 'fix'];
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

export function JobsView({
  canEdit,
  jobs,
  loaded,
  candidates, onCandidates, onNotice, onError,
  onCreate,
  onEdit,
  onCopy,
  onClose,
  intro,
  canManageBilling = false,
  approved = false,
}: {
  candidates: Candidate[];
  onCandidates: (id: string, stage?: CandidateStage) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  canEdit: boolean;
  canManageBilling?: boolean;
  approved?: boolean;
  onRefresh?: () => Promise<void>;
  intro?: React.ReactNode;
  jobs: CompanyJob[];
  loaded: boolean;
  onCreate: () => void;
  onEdit: (job: CompanyJob) => void;
  onCopy: (job: CompanyJob) => void;
  onClose: (job: CompanyJob) => void;
}) {
  const [group, setGroup] = useState<Group | 'drafts'>('all');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [deleting, setDeleting] = useState<Draft | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [draftError, setDraftError] = useState('');
  useEffect(() => { let active = true; companyRequest('job-drafts').then(value => { if (active) setDrafts(value); }).catch(e => { if (active) setDraftError(e.message); }); return () => { active = false; }; }, []);
  const newDrafts = drafts.filter(d => !d.jobId);

  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('new');
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        typing(event.target)
      )
        return;
      if (document.querySelector('[data-slot="sheet-content"],[role="dialog"]'))
        return;
      if (event.key === '/') {
        event.preventDefault();
        search.current?.focus();
      } else if (canEdit && event.key.toLowerCase() === 'n') {
        event.preventDefault();
        onCreate();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canEdit, onCreate]);
  const counts = useMemo(
    () => Object.fromEntries(groups.map((g) => [g.id, jobs.filter((j) => inTab(j, g.id)).length])) as Record<Group, number>,
    [jobs],
  );
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return jobs
      .filter((j) => group !== 'drafts' && inTab(j, group))
      .filter(
        (j) =>
          !q ||
          j.title.toLowerCase().includes(q) ||
          j.form.city.toLowerCase().includes(q),
      )
      .sort((a, b) => {
        // Open vacancies first; closed ones sink to the end of every order.
        const closedLast = Number(isClosed(a)) - Number(isClosed(b));
        if (closedLast) return closedLast;
        if (sort === 'title') return a.title.localeCompare(b.title, 'ka');
        if (sort === 'deadline')
          return (
            (daysLeft(a.form.deadline) ?? 1e9) -
            (daysLeft(b.form.deadline) ?? 1e9)
          );
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [jobs, group, query, sort]);
  const sortLabel = sorts.find((s) => s.value === sort)?.label;
  return (
    <>
      <header className="cp-head">
        <div className="cp-head-title">
          <h1>ვაკანსიები</h1>
        </div>
        <div className="cp-head-actions">
          <label className="cp-search">
            <Search size={15} />
            <input
              ref={search}
              type="search"
              aria-label="ვაკანსიის ძიება"
              placeholder="ძიება"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setQuery('');
                  e.currentTarget.blur();
                }
              }}
            />
            <kbd>/</kbd>
          </label>
          {canEdit && (
            <Link className="cp-btn cp-btn--primary" href="/company/jobs/new">
              <Plus size={16} />
               ახალი ვაკანსია <kbd>N</kbd>
            </Link>
          )}
        </div>
      </header>
      {intro}
      <section className="cj">
      <div className="cj-bar">
        <div className="cj-tabs" role="group" aria-label="სტატუსი">
          {groups.filter((g) => !occasional.includes(g.id) || counts[g.id] > 0 || group === g.id).map((g) => (
            <button
              key={g.id}
              type="button"
              aria-pressed={group === g.id}
              data-alert={g.id === 'fix' && counts.fix > 0 ? '' : undefined}
              onClick={() => setGroup(g.id)}
            >
              {g.label}
              <span>{loaded ? counts[g.id] : ''}</span>
            </button>
          ))}
          <button type="button" aria-pressed={group === 'drafts'} onClick={() => setGroup('drafts')}>მონახაზები<span>{newDrafts.length}</span></button>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger className="cp-btn cp-btn--ghost cj-sort" aria-label={`დალაგება: ${sortLabel}`}>
            <ArrowDownUp size={15} />
            <span>{sortLabel}</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="cp-menu min-w-52">
            <DropdownMenuRadioGroup
              value={sort}
              onValueChange={(v) => setSort(v as Sort)}
            >
              {sorts.map((s) => (
                <DropdownMenuRadioItem key={s.value} value={s.value}>
                  {s.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {draftError && <p role="alert" className="cp-alert">{draftError}</p>}
      {group === 'drafts' ? <div className="cp-drafts">
        {newDrafts.filter(d => !query || d.title.toLowerCase().includes(query.toLowerCase())).map(d => <article className="cp-draft" key={d.id}>
          <div><strong>{d.title || 'უსათაურო მონახაზი'}</strong><p>ბოლო ცვლილება: {d.updatedBy} · {formatDate(d.updatedAt)}, {formatTime(d.updatedAt)}</p></div>
          {canEdit && <div className="cp-draft-actions"><Link className="cp-btn cp-btn--ghost" href={`/company/jobs/new?draft=${d.id}`}>გაგრძელება</Link><button className="cp-btn cp-btn--ghost" onClick={() => setDeleting(d)}>მონახაზის წაშლა</button></div>}
        </article>)}
        {!newDrafts.length && <div className="cp-empty"><p>მონახაზები არ არის</p>{canEdit && <Link className="cp-btn cp-btn--ghost" href="/company/jobs/new">ახალი ვაკანსია</Link>}</div>}
      </div> : !loaded ? (
        <div className="cj-list" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="cj-row">
              <span className="ds-skeleton" />
            </div>
          ))}
        </div>
      ) : !jobs.length ? (
        <div className="cp-empty">
          <h2>ჯერ ვაკანსია არ გაქვთ</h2>
          <p>
             დაამატეთ პირველი განცხადება. თუ კომპანიის ვაკანსია საიტზე უკვე განთავსებულია, დაგვიკავშირდით და ანგარიშს მივაბამთ. </p>
          {canEdit && (
            <Link className="cp-btn cp-btn--ghost" href="/company/jobs/new">
              <Plus size={16} />
               ვაკანსიის დამატება </Link>
          )}
        </div>
      ) : !visible.length ? (
        <div className="cp-empty cp-empty--small">
          <p>ამ ფილტრით ვაკანსია ვერ მოიძებნა.</p>
          <button
            type="button"
            className="cp-btn cp-btn--ghost cp-btn--sm"
            onClick={() => {
              setGroup('all');
              setQuery('');
            }}
          >
             ფილტრების მოხსნა </button>
        </div>
      ) : (
        <>
        <div className="cj-row cj-row--head" aria-hidden="true">
          <span>ვაკანსია</span>
          <span>კანდიდატები</span>
          <span>სტატუსი</span>
        </div>
        <ul className="cj-list" aria-label="ვაკანსიები">
          {visible.map((job) => (
            <JobRow
              key={job.id}
              job={job}
              candidates={candidates.filter(c => c.jobId === job.id)}
              hasDraft={drafts.some(d => d.jobId === job.id)}
              onCandidates={onCandidates}
              onNotice={onNotice}
              onError={onError}
              canEdit={canEdit}
              canManageBilling={canManageBilling}
              approved={approved}
              onEdit={onEdit}
              onCopy={onCopy}
              onClose={onClose}
            />
          ))}
        </ul>
        </>
      )}
      </section>
      <Dialog open={!!deleting} onOpenChange={open => { if (!open && !deletingBusy) setDeleting(null); }}><DialogContent className="cp-dialog"><DialogTitle>მონახაზის წაშლა</DialogTitle><DialogDescription>მონახაზი წაიშლება. ამ მოქმედების გაუქმება შეუძლებელია.</DialogDescription><div className="cp-dialog-actions"><button className="cp-btn cp-btn--ghost" disabled={deletingBusy} onClick={() => setDeleting(null)}>გაუქმება</button><button className="cp-btn cp-btn--danger" disabled={deletingBusy} onClick={async () => { if (!deleting) return; setDeletingBusy(true); try { await companyRequest('job-drafts', { action: 'delete', id: deleting.id }); setDrafts(list => list.filter(d => d.id !== deleting.id)); setDeleting(null); } catch(e) { onError(e instanceof Error ? e.message : 'მონახაზის წაშლა ვერ მოხერხდა'); } finally { setDeletingBusy(false); } }}>მონახაზის წაშლა</button></div></DialogContent></Dialog>

    </>
  );
}

function JobRow({
  candidates, hasDraft, onCandidates, onNotice, onError,
  canEdit,
  canManageBilling,
  approved,
  job,
  onEdit,
  onCopy,
  onClose,
}: {
  candidates: Candidate[];
  hasDraft: boolean;
  onCandidates: (id: string, stage?: CandidateStage) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  canEdit: boolean;
  canManageBilling?: boolean;
  approved: boolean;
  onRefresh?: () => Promise<void>;
  job: CompanyJob;
  onEdit: (job: CompanyJob) => void;
  onCopy: (job: CompanyJob) => void;
  onClose: (job: CompanyJob) => void;
}) {
  const canPromote = canPromoteJob(job, !!canManageBilling, approved, new Date());
  const rejection = job.status === 'rejected' ? job.rejection : null;
  const status = jobStatus(job);
  const closed = isClosed(job);
  const expired = isExpired(job);
  const open = job.status === 'published' && !expired;
  const left = daysLeft(job.form.deadline);
  const soon = open && left !== null && left <= soonDays;
  const reopen = ['archived', 'rejected'].includes(job.status);
  const due = job.invoice?.status === 'pending' ? job.invoice : null;
  const tier =
    job.placement && job.placement !== 'standard' && job.placementExpiresAt &&
    new Date(job.placementExpiresAt).getTime() > Date.now()
      ? `${placementLabels[job.placement]} ${formatUntilDate(job.placementExpiresAt)}`
      : '';
  const meta = [
    job.form.city,
    !job.imported && job.form.mode !== 'ადგილზე' ? job.form.mode : '',
    salaryText(job) || 'ანაზღაურება მითითებული არ არის',
    `დაემატა ${formatDate(job.createdAt)}`,
  ].filter(Boolean);
  const notes = [
    /* An unpaid order also marks the vacancy for review; that is not an edit. */
    job.needsReview && job.status === 'published' && !due ? (job.nameInReview ? 'კომპანიის სახელი მოწმდება' : 'ცვლილება განხილვაშია') : '',
    job.invoice?.status === 'paid' && job.placement === 'standard' ? 'გადახდილია, ელოდება განთავსების დადასტურებას' : '',
  ].filter(Boolean);
  /* One step the row needs now; everything else is in the menu beside it. */
  const step: { label: string; href: string; quiet?: boolean } | null = !canEdit
      ? null
      : job.status === 'rejected'
        ? { label: 'გასწორება', href: `/company/jobs/${job.id}/edit` }
        : expired || soon
          ? { label: 'გაგრძელება', href: `/company/jobs/${job.id}/extend` }
          : canPromote
            ? { label: 'წინ წამოწევა', href: `/company/jobs/${job.id}/promote`, quiet: true }
            : null;
  const title = canEdit
    ? <Link href={`/company/jobs/${job.id}/edit`}>{job.title}</Link>
    : job.publicPath
      ? <a href={job.publicPath} target="_blank" rel="noopener noreferrer">{job.title}</a>
      : <strong>{job.title}</strong>;
  return (
    <li className="cj-row" data-closed={closed || undefined}>
      <div className="cj-title">
        <p className="cj-name">{title}{tier && <b>{tier}</b>}</p>
        <p>{meta.join(' · ')}</p>
        {notes.length > 0 && <p className="cj-note">{notes.join(' · ')}</p>}
        {hasDraft && <p className="cj-note">შეუნახავი ცვლილებები{canEdit && <> <Link href={`/company/jobs/${job.id}/edit`}>გაგრძელება</Link></>}</p>}
        {rejection && <p className="cj-reason"><b>{rejectionText(rejection.reason, rejection.note)}.</b> {rejectionGuidance[rejection.reason]}</p>}
      </div>
      <div className="cj-people">
        {candidates.length ? <>
          <button type="button" onClick={() => onCandidates(job.id)}><b>{candidates.length}</b> კანდიდატი</button>
          <div className="cj-stages" role="group" aria-label="კანდიდატების ეტაპები">
            {candidateStages.map((stage) => {
              const count = candidates.filter((c) => c.stage === stage).length;
              return count > 0 ? <button type="button" key={stage} data-stage={stage} onClick={() => onCandidates(job.id, stage)}>{stageLabels[stage]} {count}</button> : null;
            })}
          </div>
        </> : open ? <span>ჯერ არ არის</span> : null}
      </div>
      <div className="cj-status">
        <strong data-tone={expired || job.status === 'rejected' ? 'bad' : closed ? 'off' : undefined}><StatusMark kind={expired ? 'expiring' : job.status}>{status.label}</StatusMark></strong>
        <span data-soon={soon || undefined}>
          {open || (job.status === 'pending' && left !== null)
            ? deadlineText(left)
            : expired
              ? formatDate(job.form.deadline)
              : rejection?.createdAt ? formatDate(rejection.createdAt) : null}
        </span>
      </div>
      <div className="cj-step">
        {step && <Link className={step.quiet ? 'cj-quiet' : 'cp-btn cp-btn--ghost'} href={step.href}>{step.label}</Link>}
        {due && <Link className="cj-pay" href={`/company/jobs/${job.id}/promote`} title={due.renewal_for_expires_at ? 'გასაგრძელებლად გადასახდელია' : 'გადასახდელია'}>გადახდა {due.amount_gel} ₾</Link>}
      </div>
      <div className="cj-menu">
            {(canEdit || job.publicPath) && <DropdownMenu>
              <DropdownMenuTrigger
                className="cp-icon-btn"
                aria-label={`სხვა მოქმედებები: ${job.title}`}
                title={`სხვა მოქმედებები: ${job.title}`}
              >
                <MoreHorizontal size={18} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="cp-menu min-w-48">
                {canEdit && <DropdownMenuItem onClick={() => onEdit(job)}>
                  {reopen ? <RotateCcw /> : <Pencil />}
                  {reopen ? 'ხელახლა გაგზავნა' : 'რედაქტირება'}
                </DropdownMenuItem>}
                {canEdit && job.status === 'published' && <DropdownMenuItem render={<Link href={`/company/jobs/${job.id}/extend`} />}><RotateCcw />ვადის გაგრძელება</DropdownMenuItem>}
                {canEdit && <DropdownMenuItem onClick={() => onCopy(job)}>
                  <Copy />
                   ასლის შექმნა </DropdownMenuItem>}
                {job.publicPath && <><DropdownMenuItem onClick={() => window.open(job.publicPath!, '_blank', 'noopener,noreferrer')}><ExternalLink />საიტზე ნახვა</DropdownMenuItem><DropdownMenuItem onClick={async () => { try { await navigator.clipboard.writeText(new URL(job.publicPath!, window.location.origin).href); onNotice('ბმული დაკოპირდა'); } catch { onError('ბმულის კოპირება ვერ მოხერხდა'); } }}><Copy />ბმულის კოპირება</DropdownMenuItem></>}
                {canPromote && <DropdownMenuItem render={<Link href={`/company/jobs/${job.id}/promote`} />}><ArrowUpRight aria-hidden="true" size={16} />წინ წამოწევა</DropdownMenuItem>}
                {canEdit && !closed && (
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() => onClose(job)}
                  >
                    <Archive />
                     ვაკანსიის დახურვა </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>}
      </div>
    </li>
  );
}
