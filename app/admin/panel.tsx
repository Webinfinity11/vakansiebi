'use client';
import { AutoPublishMark, type AutoPublishedJob } from './auto-publish-mark';
import { RejectMenu, QuickModeration } from './reject-menu';
import { rejectionText, type JobRejection } from '@/lib/job-rejection';
import { TrackingSettings } from './tracking-settings';
import { BillingSettings } from './billing-settings';
import {
  SubmissionPayment,
  defaultPlacement,
  placementIsReady,
} from './submission-payment';
import { invoiceNumber, invoiceStatuses } from '@/lib/billing';
import { placementLabels, type PlacementTier } from '@/lib/placement';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AdminNavigation } from './navigation';
import {
  adminView,
  adminHref,
  analyticsViews,
  analyticsPart,
  analyticsPartHref,
  analyticsParts,
} from '@/lib/admin-navigation';
import { adminFetch } from '@/lib/admin-request';
import { pageParam, writeUrl } from './url-state';
import { useUnsaved } from './unsaved';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  History,
  Layers3,
  Pencil,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import './admin-ops.css';
import DateField from './date-field';
import { attentionItems, OverviewPanel } from './overview';
import { PostingInsights } from './posting-insights';
import { SkeletonNumber, SkeletonRows } from '../skeleton';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { Choice } from '../job-board';
import { CompanyLogo } from '../company-logo';
import { CompanyEditor } from './company-editor';
import type { AdminJob, Source, Vacancy, SourceRun } from '@/lib/types';
import { categories, listingSourceNames } from '@/lib/types';
import { sourceHealth } from '@/lib/scraper-status';
import { EmployersPanel } from './employers';
import { EmployerContacts } from './employer-contacts';
import { AnalyticsPanel } from './analytics';
import {
  useVacancyAnalytics,
  VacancyAnalyticsBlock,
  SubmissionPerformance,
} from './vacancy-analytics';
import { ReportsSection } from './reports';
import { ResumesPanel } from './resumes';
import { RemovalsPanel } from './removals';
import { HistoryPanel, JobHistory } from './history';
import type { githubScraperStatus } from '@/lib/server/scraper-github';
import { runMessage } from '@/lib/run-messages';
import { adminTime } from '@/lib/admin-format';
import { changedLines, vacancyChanges } from '@/lib/vacancy-changes';
import { ScraperMetricsPanel } from './scraper-metrics';
import { ScraperLimits } from './scraper-limits';
import { SelectField } from '../select-field';
import type { ScraperMetrics } from '@/lib/server/scraper-metrics';
type AdminSource = Source & { removed_count?: number };
const names: Record<string, string> = {
  pending: 'შემოტანილი',
  published: 'გამოქვეყნებული',
  archived: 'არქივი',
  rejected: 'უარყოფილი',
  merged: 'გაერთიანებული',
  running: 'მიმდინარეობს',
  success: 'წარმატებული',
  partial: 'ნაწილობრივი',
  failed: 'შეცდომა',
  deferred: 'ავტომატური გამეორების მოლოდინში',
  interrupted: 'შეწყდა',
};
const automationReasons: Record<string, string> = {
  employer_submission: 'დამსაქმებლის განცხადება: ელოდება განხილვას',
  expired: 'ბოლო ვადა გასულია',
  stale: 'ძველი განცხადება, საიტზე აღარ ჩანდა',
  removed: 'წყაროზე აღარ არსებობს',
  unverified: 'დიდი ხანია ვერ მოწმდება',
  invalid_source_data: 'წყაროს მონაცემები არასრულია',
  awaiting_source: 'წყაროს პირველ შემოწმებას ელოდება',
};
/** `Choice` prepends its own "ყველა" option, which maps back to the unfiltered `all`. */
const statusFilters: Record<string, string> = {
  review: 'შესამოწმებელი',
  // Automation is paused exactly when a record is hand-managed: one tab, not two equal ones.
  manual: 'ხელით მართული',
  blocked: 'ავტომატურად ვერ ქვეყნდება',
  pending: 'შემოტანილი',
  published: 'გამოქვეყნებული',
  archived: 'არქივი',
  rejected: 'უარყოფილი',
};
const intervalOptions = [180, 360, 720, 1440].map((m) => ({
  value: String(m),
  label: `${m / 60} საათი`,
}));
/* Postgres sends 'infinity' for "never" (source items that are no longer
   re-checked); an unreadable date must not take the whole admin page down. */
const time = (v: string | null) =>
  !v
    ? 'ჯერ არ შემოწმებულა'
    : Number.isFinite(Date.parse(v))
      ? adminTime(v)
      : '—';
/* The marks a row carries beside its status, most telling first; the row shows one and a count. */
function jobFlags(j: AdminJob) {
  const flags: { label: string; tone?: 'warning' | 'violet' | 'success' }[] =
    [];
  // Money first: whether a submission is paid decides what may be done with it.
  if (j.submitted_at && j.invoice && j.invoice.status !== 'cancelled')
    flags.push({
      label: `${placementLabels[j.invoice.placement_tier ?? 'premium']} · ${j.invoice.status === 'refund_required' ? 'დასაბრუნებელია' : invoiceStatuses[j.invoice.status]}`,
      tone:
        j.invoice.status === 'paid'
          ? 'success'
          : j.invoice.status === 'refund_required'
            ? 'warning'
            : 'violet',
    });
  if (j.duplicates.length > 0)
    flags.push({ label: 'შესაძლო დუბლიკატი', tone: 'warning' });
  if (j.needs_review && !['pending', 'rejected'].includes(j.status))
    flags.push({
      label: j.employer_edit ? 'დამსაქმებელმა შეცვალა' : 'შესამოწმებელია',
    });
  if (!j.submitted_at && j.automation_reason && j.status !== 'published')
    flags.push({
      label: automationReasons[j.automation_reason] || j.automation_reason,
    });
  if (
    j.requested_placement &&
    j.requested_placement !== 'standard' &&
    !j.invoice
  )
    flags.push({
      label: placementLabels[j.requested_placement],
      tone: 'violet',
    });
  if (j.is_test) flags.push({ label: 'ტესტი' });
  if (!j.submitted_at && (j.automation_paused || !j.automation_managed))
    flags.push({ label: 'ხელით მართული' });
  return flags;
}
/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
const request = (url: string, body?: unknown): Promise<any> =>
  adminFetch(
    url,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : undefined,
  );
/* JOBX's own vacancies, sent through the posting form, kept apart from the imported catalogue. */
const submissionViews = [
  ['submissions', 'დადასტურებას ელოდება'],
  ['submissions-published', 'გამოქვეყნებული'],
  ['submissions-closed', 'არქივი / უარყოფილი'],
  ['submissions-all', 'ყველა'],
  ['submissions-test', 'ტესტები'],
] as const;
type SubmissionView = (typeof submissionViews)[number][0];
/* What the admin did, in its own words: "saved" said nothing about where the vacancy went. */
const doneMessages: Record<string, string> = {
  save: 'რედაქცია შენახულია. საიტზე გამოქვეყნებამდე არ გამოჩნდება.',
  archive: 'ვაკანსია საიტიდან მოიხსნა და არქივშია.',
  restore:
    'ვაკანსია არქივიდან დაბრუნდა და განხილვას ელოდება. საიტზე გამოქვეყნების შემდეგ გამოჩნდება.',
  'apply-source': 'წყაროს ვერსია ჩაისვა რედაქციაში.',
  'dismiss-update': 'დარჩა არსებული ვერსია.',
  merge: 'ვაკანსიები გაერთიანდა.',
  'resume-automation': 'ვაკანსია ავტომატურ მართვას დაუბრუნდა.',
  'confirm-payment':
    'ჩარიცხვა დადასტურებულია. ვაკანსია მზადაა გამოსაქვეყნებლად.',
  'confirm-refund': 'თანხის დაბრუნება დადასტურებულია.',
};
/* Two versions of a vacancy are the same when only empty fields differ: the editor writes ''
   where the record simply has no such field. */
const contentOf = (value: unknown) =>
  JSON.stringify(value, (_, v) => (v === '' || v === null ? undefined : v));
/* Every section opens the same way: what it is and what the admin does there. */
function SectionHeading({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <header className="admin-page-head">
      <h1>{title}</h1>
      <p>{children}</p>
    </header>
  );
}
/* A submission is read first and edited only if needed, so its editor starts folded away. */
function EditorWrap({
  submission,
  pending,
  children,
}: {
  submission: boolean;
  pending: boolean;
  children: ReactNode;
}) {
  if (!submission) return <>{children}</>;
  return (
    <details className="raw-details submission-edit">
      <summary>
        <ChevronDown className="admin-summary-mark" aria-hidden="true" />
        {pending ? 'რედაქტირება გამოქვეყნებამდე' : 'რედაქტირება'}
      </summary>
      {children}
    </details>
  );
}
/* What the employer sent through the posting form, laid out the way it will read on the site. */
/* A live vacancy waiting for a decision: what visitors read now and what would replace it. */
function WaitingChange({ job }: { job: AdminJob }) {
  const changes = job.published
    ? vacancyChanges(job.published, job.draft)
    : [];
  return (
    <section className="waiting-change" aria-label="რა შეიცვალა">
      <h3>
        {job.employer_edit
          ? 'დამსაქმებელმა ვაკანსია შეცვალა'
          : 'საიტზე სხვა ვერსია ჩანს'}
      </h3>
      {changes.length ? (
        <>
          <p>საიტზე ჯერ ძველი ტექსტია. ახალი მხოლოდ გამოქვეყნების შემდეგ გამოჩნდება.</p>
          <dl>
            {changes.map((change) => {
              const { removed, added } = changedLines(change);
              return (
                <div key={change.label}>
                  <dt>{change.label}</dt>
                  <dd>
                    {removed.length > 0 && <del>{removed.join('\n')}</del>}
                    {added.length > 0 ? (
                      <ins>{added.join('\n')}</ins>
                    ) : (
                      <em>წაშლილია</em>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        </>
      ) : (
        <p>ტექსტი არ შეცვლილა. შეამოწმე განთავსება და წყაროს მდგომარეობა.</p>
      )}
    </section>
  );
}
function SubmissionSummary({ job, draft }: { job: AdminJob; draft: Vacancy }) {
  const rows: [string, string][] = [
    ['მიმართულება', draft.category],
    ['ქალაქი', draft.city],
    ['სამუშაო რეჟიმი', draft.mode || ''],
    ['განაკვეთი', draft.employmentType || ''],
    ['ანაზღაურება', draft.salary],
    ['ბოლო ვადა', draft.deadline],
    ['გაგზავნდა', time(job.submitted_at || job.created_at)],
  ];
  const contacts = [
    ...(draft.facts || []).map((f) => `${f.label}: ${f.value}`),
    ...(draft.applicationLinks || []).map((l) => `${l.label}: ${l.url}`),
  ];
  return (
    <section className="submission-summary">
      <div className="editor-logo-row">
        <CompanyLogo company={draft.company} url={draft.logoUrl} />
        <div>
          <strong>{draft.company}</strong>
          <p>{draft.logoUrl ? 'კომპანიის ლოგო' : 'ლოგო არ არის მითითებული'}</p>
        </div>
      </div>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value || '—'}</dd>
          </div>
        ))}
        <div className="full-width">
          <dt>დაკავშირების გზა</dt>
          <dd>
            {contacts.length
              ? contacts.map((c) => <span key={c}>{c}</span>)
              : 'მითითებული არ არის'}
          </dd>
        </div>
      </dl>
      <h3>აღწერა</h3>
      <p className="raw-text">{draft.description}</p>
    </section>
  );
}
// The editor's "not given" entry; a select item cannot carry an empty value.
const unset = '__unset__';

export default function AdminPanel() {
  const [scraperMetrics, setScraperMetrics] = useState<ScraperMetrics | null>(
    null,
  );
  const [observedAt, setObservedAt] = useState(0);
  const [sourceSheet, setSourceSheet] = useState<string | null>(null);
  const [summary, setSummary] = useState<{
    imported: number;
    changed: number;
    failed: number;
    completed_runs: number;
  } | null>(null);
  const [github, setGithub] = useState<Awaited<
    ReturnType<typeof githubScraperStatus>
  > | null>(null);
  // The panel opens on the state of things, not on a queue.
  const router = useRouter();
  const params = useSearchParams();
  const tab = adminView(params.get('view'));
  const part = analyticsPart(params.get('part'));
  const setTab = useCallback(
    (id: string) => router.push(adminHref(id), { scroll: false }),
    [router],
  );
  /* The list's filters start from the address, so a refresh or a link keeps them. */
  const [submissionView, setSubmissionView] = useState<SubmissionView>(
      () =>
        submissionViews.find(([id]) => id === params.get('list'))?.[0] ??
        'submissions',
    ),
    [status, setStatus] = useState(() => {
      const asked = params.get('status') ?? '';
      return asked === 'all' || asked in statusFilters ? asked : 'review';
    }),
    [sourceFilter, setSourceFilter] = useState(() => {
      const asked = params.get('source') ?? '';
      return asked in listingSourceNames ? asked : '';
    }),
    [query, setQuery] = useState(() =>
      params.get('view') === 'submissions'
        ? ''
        : (params.get('q') ?? '').slice(0, 200),
    ),
    /* Kept apart from the catalogue's search: words left there must not hide a new submission. */
    [submissionQuery, setSubmissionQuery] = useState(() =>
      params.get('view') === 'submissions'
        ? (params.get('q') ?? '').slice(0, 200)
        : '',
    ),
    [page, setPage] = useState(() => pageParam(params.get('page'))),
    [listTab, setListTab] = useState(tab),
    [picked, setPicked] = useState<Set<string>>(() => new Set()),
    [jobs, setJobs] = useState<AdminJob[]>([]),
    [total, setTotal] = useState(0),
    [counts, setCounts] = useState({
      pending: 0,
      published: 0,
      review: 0,
      archived: 0,
      paused: 0,
      manual: 0,
      blocked: 0,
      submissions: 0,
      imported: 0,
      'submissions-published': 0,
      'submissions-closed': 0,
      'submissions-all': 0,
      reports: 0,
    } as Record<string, number>),
    [sources, setSources] = useState<AdminSource[]>([]),
    [runs, setRuns] = useState<SourceRun[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [billingVersion, setBillingVersion] = useState(0),
    [selected, setSelected] = useState<AdminJob | null>(null),
    [placement, setPlacement] = useState<PlacementTier>('standard'),
    [draft, setDraft] = useState<Vacancy | null>(null),
    /* A vacancy being taken off the site straight from its list row. */
    [removing, setRemoving] = useState<AdminJob | null>(null),
    /* A submission being published straight from its list row. */
    [approving, setApproving] = useState<AdminJob | null>(null),
    /* What to do once unsaved edits are given up. */
    [leaving, setLeaving] = useState<(() => void) | null>(null),
    [openedEmail, setOpenedEmail] = useState(''),
    [confirm, setConfirm] = useState<{
      action: string;
      itemId?: string;
      targetId?: string;
    } | null>(null);
  /* A confirmation reads once and leaves; an error stays until the next action. */
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(''), 6000);
    return () => clearTimeout(timer);
  }, [message]);
  // Another section's list starts from its first page.
  if (listTab !== tab) {
    setListTab(tab);
    setPage(1);
  }
  /* Only the newest request may fill the list: an earlier, slower search used to land after
     a later one and leave rows that did not match the words in the field. */
  const latest = useRef(0);
  const load = useCallback(async () => {
    const run = ++latest.current;
    let moved = false;
    setLoading(true);
    setPicked(new Set());
    try {
      const [a, b] = await Promise.all([
        tab === 'vacancies'
          ? request(
              `/api/admin/jobs?status=${status}&q=${encodeURIComponent(query)}&page=${page}&source=${sourceFilter}`,
            )
          : tab === 'submissions'
            ? request(
                `/api/admin/jobs?status=${submissionView}&q=${encodeURIComponent(submissionQuery)}&page=${page}`,
              )
            : Promise.resolve(null),
        request('/api/admin/sources'),
      ]);
      if (run !== latest.current) return a?.jobs as AdminJob[] | undefined;
      const pages = a ? Math.max(1, Math.ceil(a.total / 30)) : 1;
      // The last row of the last page was just decided: show the page before it.
      if (a && page > pages) {
        moved = true;
        setPage(pages);
        return a.jobs as AdminJob[];
      }
      if (a) {
        setJobs(a.jobs);
        setTotal(a.total);
      }
      setCounts(b.summary.counts);
      setSummary(b.summary);
      setScraperMetrics(b.metrics ?? null);
      setSources(b.sources);
      setRuns(b.runs);
      setGithub(b.github);
      setObservedAt(Date.parse(b.observedAt));
      setError('');
      return a?.jobs as AdminJob[] | undefined;
    } catch (e) {
      if (run === latest.current) setError((e as Error).message);
    } finally {
      if (run === latest.current && !moved) setLoading(false);
    }
  }, [status, query, page, sourceFilter, tab, submissionView, submissionQuery]);
  useEffect(() => {
    const t = setTimeout(() => {
      if (tab === 'vacancies')
        writeUrl({
          status: status === 'review' ? null : status,
          source: sourceFilter,
          q: query.trim(),
          page: page > 1 ? page : null,
        });
      if (tab === 'submissions')
        writeUrl({
          list: submissionView === 'submissions' ? null : submissionView,
          q: submissionQuery.trim(),
          page: page > 1 ? page : null,
        });
      void load();
    }, 250);
    return () => clearTimeout(t);
  }, [
    load,
    tab,
    status,
    sourceFilter,
    query,
    page,
    submissionView,
    submissionQuery,
  ]);
  /* The list is not reloaded on a timer. A full editorial snapshot is the most
     expensive query this application runs and it is never cached, so a tab left
     open all day paid for a few hundred of them; worse, the list moved under
     whoever was reading it. Every action already reloads, and the refresh
     button is beside the search field. */
  /* One decision at a time, even when two clicks land before the buttons go grey. */
  const working = useRef(false);
  const approveRow = async (job: AdminJob) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await request('/api/admin/jobs', {
        id: job.id,
        version: job.version,
        action: 'publish',
        draft: job.draft,
        // The paid package, exactly as the editor reads it. The form's own choice may be
        // older than the invoice, and publishing with it gave the paid place up.
        placement: defaultPlacement(job),
      });
      setMessage(
        `„${job.draft.title}“ გამოქვეყნდა.${result.publicationEmailQueued ? ' წერილი დაემატა გაგზავნის რიგს.' : ''}`,
      );
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setApproving(null);
      setBusy(false);
      working.current = false;
    }
  };
  const rejectRow = async (job: AdminJob, value: Record<string, unknown>) => {
    const result = await request('/api/admin/jobs', {
      id: job.id,
      version: job.version,
      action: 'reject',
      ...value,
    });
    setMessage(
      `„${job.draft.title}“ უარყოფილია.${result.rejectionEmailQueued ? ' წერილი დაემატა გაგზავნის რიგს.' : ''}`,
    );
    await load();
  };
  /* Answers with the failure, so a form that started the action can keep what was typed. */
  const act = async (
    action: string,
    extras: Record<string, unknown> = {},
  ): Promise<string | undefined> => {
    if (!selected || working.current) return;
    working.current = true;
    const selectedIndex = jobs.findIndex((job) => job.id === selected.id);
    const nextJob =
      ['publish', 'reject', 'archive'].includes(action) &&
      ['vacancies', 'submissions'].includes(tab) &&
      selectedIndex >= 0
        ? jobs[selectedIndex + 1]
        : undefined;
    setBusy(true);
    setError('');
    try {
      const result = await request('/api/admin/jobs', {
        id: selected.id,
        version: selected.version,
        action,
        ...(['save', 'publish'].includes(action)
          ? {
              draft,
              ...(selected.submitted_at
                ? { notificationEmail: selected.notification_email }
                : {}),
            }
          : {}),
        /* Chosen only while pending. Publishing edits to a live submission
           sends none, so the server keeps the placement it already has
           instead of changing the existing package. */
        ...(action === 'publish' &&
        selected.requested_placement &&
        selected.status === 'pending'
          ? { placement }
          : {}),
        ...extras,
      });
      const keepEditor = [
        'confirm-payment',
        'confirm-refund',
        'save',
        'apply-source',
      ].includes(action);
      if (!nextJob && !keepEditor) setSelected(null);
      setBillingVersion((v) => v + 1);
      setConfirm(null);
      setMessage(
        action === 'publish'
          ? result.publicationEmailQueued
            ? 'ვაკანსია გამოქვეყნდა. წერილი დაემატა გაგზავნის რიგს.'
            : 'ვაკანსია გამოქვეყნდა.'
          : action === 'reject'
            ? result.rejectionEmailQueued ? 'განცხადება უარყოფილია. წერილი დაემატა გაგზავნის რიგს.' : 'განცხადება უარყოფილია.'
            : (doneMessages[action] ?? 'ცვლილება შენახულია.'),
      );
      const refreshedJobs = await load();
      if (keepEditor) {
        const refreshed =
          refreshedJobs?.find((job) => job.id === selected.id) ??
          (await request(`/api/admin/jobs?status=all&id=${selected.id}`))
            .jobs[0];
        if (refreshed) {
          setSelected({
            ...refreshed,
            notification_email: selected.notification_email,
          });
          // What was saved is now the starting point; a payment leaves the edits alone.
          if (['save', 'apply-source'].includes(action)) {
            setDraft(refreshed.draft);
            setOpenedEmail(selected.notification_email || '');
          }
        }
      }
      if (nextJob) {
        const next = refreshedJobs?.find((job) => job.id === nextJob.id);
        if (next) openJob(next);
        else setSelected(null);
      }
    } catch (e) {
      setError((e as Error).message);
      setConfirm(null);
      return (e as Error).message;
    } finally {
      setBusy(false);
      working.current = false;
    }
  };
  const rejectSelected = async (value: Record<string, unknown>) => {
    const failed = await act('reject', value);
    if (failed) throw Error(failed);
  };
  const publishAll = async () => {
    setBusy(true);
    setError('');
    let published = 0;
    let skipped = 0;
    try {
      const { items } = await request('/api/admin/jobs/bulk');
      for (let start = 0; start < items.length; start += 20) {
        const { results } = await request(
          '/api/admin/jobs/bulk',
          items.slice(start, start + 20),
        );
        published += results.filter(
          (r: { published: boolean }) => r.published,
        ).length;
        skipped += results.filter(
          (r: { published: boolean }) => !r.published,
        ).length;
        setMessage(`გამოქვეყნდა ${published} / ${items.length}. მიმდინარეობს…`);
      }
      setMessage(
        `გამოქვეყნდა ${published} ვაკანსია.${skipped ? ` გამოტოვდა ${skipped}: ვადაგასულია ან შესასწორებელია.` : ''}`,
      );
    } catch (e) {
      setMessage(`გამოქვეყნდა ${published} ვაკანსია.`);
      setError(
        `${(e as Error).message}. შეგიძლია ხელახლა გაუშვა: უკვე გამოქვეყნებული ჩანაწერები აღარ დამუშავდება.`,
      );
    } finally {
      setBusy(false);
      setConfirm(null);
      await load();
    }
  };
  /* The count beside the overview: the same grouped findings its attention list shows. */
  const noop = () => {};
  const attention = attentionItems({
    sources,
    now: observedAt,
    waiting: counts.submissions ?? 0,
    reports: counts.reports ?? 0,
    go: noop,
    onAct: noop,
    onReview: noop,
  }).items.length;
  const sourceAction = async (
    s: { id: Source['id'] | 'all' },
    body: Record<string, unknown>,
  ) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const d = await request('/api/admin/sources', { id: s.id, ...body });
      setMessage(d.message || 'წყაროს პარამეტრები შენახულია.');
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const change = <K extends keyof Vacancy>(key: K, value: Vacancy[K]) =>
    setDraft((d) => (d ? { ...d, [key]: value } : d));
  const commonInterval =
    sources.length && new Set(sources.map((s) => s.interval_minutes)).size === 1
      ? sources[0].interval_minutes
      : null;
  // Where the open record sits in the list behind it, for stepping through the queue.
  const selectedPosition =
    selected && ['vacancies', 'submissions'].includes(tab)
      ? jobs.findIndex((job) => job.id === selected.id)
      : -1;
  const openJob = (j: AdminJob) => {
    setSelected(j);
    setDraft(j.draft);
    setOpenedEmail(j.notification_email || '');
    setPlacement(defaultPlacement(j));
    setError('');
  };
  const dirty =
    !!selected &&
    !!draft &&
    (contentOf(draft) !== contentOf(selected.draft) ||
      (selected.notification_email || '') !== openedEmail);
  useUnsaved(dirty);
  const leaveEditor = (next: () => void) =>
    dirty ? setLeaving(() => next) : next();
  /* Each record is read from its beginning, not from where the last one was left. */
  const editor = useRef<HTMLDivElement>(null);
  const selectedId = selected?.id;
  useEffect(() => {
    editor.current?.scrollTo({ top: 0 });
  }, [selectedId]);
  /* Opens the editor over whichever section is showing; closing it leaves the admin there. */
  const openJobById = async (id: string) => {
    try {
      const data = await request(
        `/api/admin/jobs?status=all&id=${encodeURIComponent(id)}`,
      );
      const job = data.jobs[0] as AdminJob | undefined;
      if (!job) throw Error('ვაკანსია ვერ მოიძებნა');
      openJob(job);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ჩატვირთვა ვერ მოხერხდა');
    }
  };
  const submission = !!selected?.submitted_at;
  const waitingChange =
    !!selected?.needs_review && selected.status === 'published';
  const [insightsRound, setInsightsRound] = useState(0);
  const markTest = async (test: boolean) => {
    if (!selected) return;
    setBusy(true);
    setError('');
    try {
      await request('/api/admin/submissions', { id: selected.id, test });
      setSelected({ ...selected, is_test: test });
      setInsightsRound((n) => n + 1); // the form's statistics leave test posts out
      setMessage(test ? 'მონიშნულია ტესტად' : 'დაბრუნდა ნამდვილ განცხადებებში');
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const vacancyStats = useVacancyAnalytics(
    tab === 'submissions' && !loading ? jobs.map((job) => job.id) : [],
    jobs,
  );
  /* Only JOBX's own vacancies carry statistics: an imported one's employer is not ours and
     never sees them. The open one also gets its daily series. */
  const selectedStats = useVacancyAnalytics(
    submission && selected ? [selected.id] : [],
    jobs,
    true,
  );
  /* Imported vacancies can be decided a page at a time; employer submissions are always
     read one by one. The selection belongs to the rows on screen and ends with them. */
  const selectable = tab === 'vacancies' && !loading && jobs.length > 0;
  // A company's own submission may be paid for, so it is decided one at a time.
  const pickable = jobs.filter((j) => !j.submitted_at);
  const pickedJobs = jobs.filter((j) => picked.has(j.id));
  const bulkSelected = async (action: 'publish' | 'archive' | 'reject') => {
    setBusy(true);
    setError('');
    let done = 0;
    const failed: string[] = [];
    try {
      if (action === 'publish') {
        const { results } = await request(
          '/api/admin/jobs/bulk',
          pickedJobs
            .filter((j) => j.status === 'pending')
            .map((j) => ({ id: j.id, version: j.version })),
        );
        for (const r of results as { published: boolean; reason?: string }[])
          if (r.published) done++;
          else failed.push(r.reason || 'გამოტოვდა');
      } else
        for (const j of pickedJobs)
          try {
            await request('/api/admin/jobs', {
              id: j.id,
              version: j.version,
              action,
            });
            done++;
          } catch (e) {
            failed.push((e as Error).message);
          }
      setMessage(
        `${action === 'publish' ? 'გამოქვეყნდა' : action === 'archive' ? 'არქივში გადავიდა' : 'უარყოფილია'} ${done} ვაკანსია${failed.length ? `. ვერ შესრულდა ${failed.length}: ${[...new Set(failed)].slice(0, 2).join('; ')}` : ''}.`,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setConfirm(null);
      setPicked(new Set());
      await load();
    }
  };
  /* "Delete" from the list archives: the vacancy leaves the site, automation stops
     touching it, so the scraper does not bring it back, and it can be restored from
     the archive. A hard delete would let the next import create it again. */
  const removeRow = async (job: AdminJob) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    try {
      await request('/api/admin/jobs', { id: job.id, version: job.version, action: 'archive' });
      setMessage(
        `„${job.draft.title}“ საიტიდან წაიშალა. დასაბრუნებლად გახსენი არქივში.`,
      );
      if (selected?.id === job.id) setSelected(null);
      setRemoving(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
      setRemoving(null);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  const removable = (j: AdminJob) => !['archived', 'rejected', 'merged'].includes(j.status);
  const jobList = () => (
    <>
      {loading ? (
        <SkeletonRows rows={4} block label="ვაკანსიები იტვირთება" />
      ) : !jobs.length ? (
        <div className="empty">
          <Layers3 size={20} />
          {tab === 'submissions' ? (
            <>
              <h3>
                {submissionQuery.trim()
                  ? 'ამ ძებნით განცხადება ვერ მოიძებნა'
                  : submissionView === 'submissions'
                  ? 'ახალი განცხადება არ არის'
                  : 'ამ სიაში ვაკანსია არ არის'}
              </h3>
              {submissionQuery.trim() ? (
                <button
                  type="button"
                  className="ds-btn ds-btn--secondary ds-btn--sm"
                  onClick={() => {
                    setPage(1);
                    setSubmissionQuery('');
                  }}
                >
                  ძებნის გასუფთავება
                </button>
              ) : (
                <p>JOBX-ზე ფორმით გაგზავნილი ვაკანსია აქ გამოჩნდება.</p>
              )}
            </>
          ) : (
            <>
              <h3>
                {query.trim() || sourceFilter
                  ? 'ამ ძებნით ვაკანსია ვერ მოიძებნა'
                  : status === 'review'
                    ? 'შესამოწმებელი არაფერია'
                    : 'ამ სიაში ვაკანსია არ არის'}
              </h3>
              {(query.trim() || sourceFilter || status !== 'all') && (
                <button
                  type="button"
                  className="ds-btn ds-btn--secondary ds-btn--sm"
                  onClick={() => {
                    setPage(1);
                    if (query.trim() || sourceFilter) {
                      setQuery('');
                      setSourceFilter('');
                    } else setStatus('all');
                  }}
                >
                  {query.trim() || sourceFilter
                    ? 'ძებნის გასუფთავება'
                    : 'ყველა ვაკანსიის ნახვა'}
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <div
          className={`admin-table ds-appear-list${selectable ? ' is-selectable' : ''}`}
        >
          <div className="admin-table-head" aria-hidden="true">
            {selectable && (
              <Checkbox
                checked={picked.size > 0 && picked.size === pickable.length}
                indeterminate={
                  picked.size > 0 && picked.size < pickable.length
                }
                disabled={!pickable.length}
                onCheckedChange={(on) =>
                  setPicked(
                    on ? new Set(pickable.map((j) => j.id)) : new Set(),
                  )
                }
                aria-label="ყველას მონიშვნა"
              />
            )}
            <div className="admin-table-cols">
              <span>ვაკანსია</span>
              <span>{tab === 'submissions' ? 'გაგზავნა' : 'წყარო'}</span>
              <span>ქალაქი</span>
              <span className="num">ხელფასი</span>
              <span>სტატუსი</span>
            </div>
            <span className="admin-row-actions-head">მოქმედება</span>
          </div>
          {jobs.map((j) => {
            const flags = jobFlags(j);
            return (
              <div
                className={`admin-row${picked.has(j.id) ? ' is-picked' : ''}`}
                key={j.id}
              >
                {selectable && (
                  <Checkbox
                    checked={picked.has(j.id)}
                    disabled={!!j.submitted_at}
                    title={
                      j.submitted_at
                        ? 'კომპანიის გამოგზავნილი ვაკანსია ცალკე განიხილება'
                        : undefined
                    }
                    onCheckedChange={(on) =>
                      setPicked((current) => {
                        const next = new Set(current);
                        if (on) next.add(j.id);
                        else next.delete(j.id);
                        return next;
                      })
                    }
                    aria-label={`${j.draft.title} — მონიშვნა`}
                  />
                )}
                <button className="admin-job" onClick={() => openJob(j)}>
                  <span className="admin-row-title">
                    <CompanyLogo
                      company={j.draft.company}
                      url={j.draft.logoUrl}
                    />
                    <span>
                      <strong>{j.draft.title}</strong>
                      <small>{j.draft.company}</small>
                      {j.status === 'rejected' && (j as AdminJob & { rejection?: JobRejection }).rejection && <small className="admin-rejection-reason">{rejectionText((j as AdminJob & { rejection: JobRejection }).rejection.reason, (j as AdminJob & { rejection: JobRejection }).rejection.note)}</small>}
                    </span>
                  </span>
                  <span className="admin-row-meta">
                    {j.submitted_at ? time(j.submitted_at) : j.draft.source}
                    {tab === 'submissions' && j.status !== 'pending' && (
                      <small
                        title={
                          vacancyStats?.error ||
                          'ნახვები — სულ, შეგროვებული ისტორია'
                        }
                      >
                        {vacancyStats?.data?.[j.id]?.total.view ?? '—'} ნახვა
                      </small>
                    )}
                  </span>
                  <span className="admin-row-meta" title={j.draft.city}>
                    {j.draft.city || <em>დასაზუსტებელია</em>}
                  </span>
                  <span className="admin-row-meta num" title={j.draft.salary}>
                    {j.draft.salary || <em>—</em>}
                  </span>
                  <span className="admin-row-status">
                    {j.submitted_at && j.status === 'pending' ? (
                      <span className="status status-pending">
                        დადასტურებას ელოდება
                      </span>
                    ) : (
                      <span className={`status status-${j.status}`}>
                        {names[j.status]}
                      </span>
                    )}
                    {flags.slice(0, 1).map((flag) => (
                      <span
                        key={flag.label}
                        className={`ds-badge${flag.tone ? ` ds-badge--${flag.tone}` : ''}`}
                      >
                        {flag.label}
                      </span>
                    ))}
                    {flags.length > 1 && (
                      <span
                        className="ds-badge"
                        title={flags
                          .slice(1)
                          .map((flag) => flag.label)
                          .join('\n')}
                      >
                        +{flags.length - 1}
                      </span>
                    )}
                  </span>
                </button>
                <span className="admin-row-actions">
                  <button
                    type="button"
                    className="ds-btn ds-btn--ghost ds-btn--icon ds-btn--sm"
                    aria-label={`${j.draft.title} — რედაქტირება`}
                    title="რედაქტირება"
                    onClick={() => openJob(j)}
                  >
                    <Pencil size={16} aria-hidden="true" />
                  </button>
                  {removable(j) && (
                    <button
                      type="button"
                      className="ds-btn ds-btn--ghost ds-btn--icon ds-btn--sm admin-ghost-danger"
                      aria-label={`${j.draft.title} — საიტიდან წაშლა`}
                      title="საიტიდან წაშლა"
                      disabled={busy}
                      onClick={() => setRemoving(j)}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  )}
                </span>
                {tab === 'submissions' && submissionView === 'submissions-published' && <AutoPublishMark key={j.id} id={j.id} value={(j as AdminJob & AutoPublishedJob).autoPublished} />}
                {tab === 'submissions' &&
                  submissionView === 'submissions' &&
                  j.status === 'published' && (
                    <div className="admin-quick-moderation">
                      <div className="admin-quick-buttons">
                        <button
                          type="button"
                          className="ds-btn ds-btn--primary ds-btn--sm"
                          onClick={() => openJob(j)}
                        >
                          ცვლილების ნახვა
                        </button>
                      </div>
                    </div>
                  )}
                {tab === 'submissions' && submissionView === 'submissions' && j.status === 'pending' && (
                  <QuickModeration
                    disabled={busy}
                    unpaid={!placementIsReady(j, defaultPlacement(j))}
                    onPublish={() => setApproving(j)}
                    onReject={(value) => rejectRow(j, value)}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
      {selectable && picked.size > 0 && (
        <section className="admin-bulk-bar" aria-label="მონიშნული">
          <span>{picked.size} მონიშნულია</span>
          <button
            type="button"
            className="ds-btn ds-btn--primary ds-btn--sm"
            disabled={busy || !pickedJobs.some((j) => j.status === 'pending')}
            onClick={() => setConfirm({ action: 'bulk-selected-publish' })}
          >
            <Check size={16} aria-hidden="true" />
            გამოქვეყნება
          </button>
          <button
            type="button"
            className="ds-btn ds-btn--secondary ds-btn--sm"
            disabled={busy}
            onClick={() => setConfirm({ action: 'bulk-selected-archive' })}
          >
            არქივში
          </button>
          <button
            type="button"
            className="ds-btn ds-btn--ghost ds-btn--sm admin-ghost-danger"
            disabled={busy}
            onClick={() => setConfirm({ action: 'bulk-selected-reject' })}
          >
            უარყოფა
          </button>
          <button
            type="button"
            className="ds-btn ds-btn--ghost ds-btn--icon ds-btn--sm"
            aria-label="მონიშვნის მოხსნა"
            title="მონიშვნის მოხსნა"
            onClick={() => setPicked(new Set())}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </section>
      )}
      <div className="admin-pagination">
        <span className="admin-pagination-count">
          {loading || !total
            ? ''
            : `${(page - 1) * 30 + 1}–${Math.min(page * 30, total)} / ${total}`}
        </span>
        <button
          type="button"
          className="ds-btn ds-btn--secondary ds-btn--sm"
          disabled={page === 1}
          onClick={() => setPage((p) => p - 1)}
        >
          წინა
        </button>
        <span>
          {page} / {Math.max(1, Math.ceil(total / 30))}
        </span>
        <button
          type="button"
          className="ds-btn ds-btn--secondary ds-btn--sm"
          disabled={page * 30 >= total}
          onClick={() => setPage((p) => p + 1)}
        >
          შემდეგი
        </button>
      </div>
    </>
  );
  return (
    <div className="admin-page admin-shell">
      <AdminNavigation
        active={tab}
        counts={{
          control: attention,
          submissions: counts.submissions,
          reports: counts.reports,
          vacancies: counts.review,
          removals: counts.removals,
        }}
      />
      <main className="admin-main">
        {error && !selected && (
          <div role="alert" className="notice">
            {error}
          </div>
        )}
        {message && (
          <output className="admin-toast">
            <Check size={16} aria-hidden="true" />
            {message}
            <button
              type="button"
              onClick={() => setMessage('')}
              aria-label="შეტყობინების დახურვა"
            >
              <X size={16} />
            </button>
          </output>
        )}
        {tab === 'control' && (
          <section className="admin-panel">
            <SectionHeading title="მიმოხილვა">
              რა გაჩერდა და რა გასაკეთებელია; დეტალები დანარჩენ განყოფილებებშია.
            </SectionHeading>
            <OverviewPanel
              sources={sources}
              now={observedAt}
              busy={busy}
              counts={counts}
              go={setTab}
              onReview={(source) => {
                setStatus('review');
                setSourceFilter(source);
                setQuery('');
                setPage(1);
                setTab('vacancies');
              }}
              onAct={(source, body) =>
                void sourceAction({ id: source as Source['id'] | 'all' }, body)
              }
            />
          </section>
        )}
        {tab === 'submissions' && (
          <section className="admin-panel">
            <SectionHeading title="განაცხადები">
              დამსაქმებლების ახალი ვაკანსიები და გამოქვეყნებულში შეტანილი ცვლილებები;
              საიტზე შენი დადასტურებით ჩნდება.
            </SectionHeading>
            <fieldset
              className="admin-chips admin-chips--scroll"
              aria-label="ჩვენი ვაკანსიების სტატუსი"
            >
              {submissionViews.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className="ds-chip"
                  aria-pressed={submissionView === key}
                  onClick={() => {
                    setPage(1);
                    setSubmissionView(key);
                  }}
                >
                  {label} <b>{counts[key] ?? 0}</b>
                </button>
              ))}
            </fieldset>
            <div className="admin-toolbar">
              <div className="admin-search">
                <Search size={16} />
                <input
                  aria-label="განაცხადის ძებნა"
                  placeholder="პოზიცია ან კომპანია"
                  value={submissionQuery}
                  onChange={(e) => {
                    setPage(1);
                    setSubmissionQuery(e.target.value);
                  }}
                />
              </div>
            </div>
            {jobList()}
            <Link
              className="admin-related-link"
              href={adminHref('performance')}
            >
              გამოქვეყნებული ვაკანსიების შედეგები →
            </Link>
          </section>
        )}
        {tab === 'vacancies' && (
          <section className="admin-panel">
            <SectionHeading title="ვაკანსიების კატალოგი">
              შემოტანილი ვაკანსიები: რაც შემოწმებას ან ხელით მართვას სჭირდება.
            </SectionHeading>
            <fieldset
              className="admin-chips admin-chips--scroll"
              aria-label="ვაკანსიების სტატუსი"
            >
              {(
                [['all', 'ყველა'], ...Object.entries(statusFilters)] as [
                  string,
                  string,
                ][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className="ds-chip"
                  aria-pressed={status === key}
                  onClick={() => {
                    setPage(1);
                    setStatus(key);
                  }}
                >
                  {label}
                  {typeof counts[key] === 'number' && (
                    <b>
                      {key === 'pending'
                        ? counts.imported
                        : counts[key]}
                    </b>
                  )}
                </button>
              ))}
            </fieldset>
            <div className="admin-toolbar">
              <div className="admin-search">
                <Search size={16} />
                <input
                  aria-label="ვაკანსიის ძებნა ადმინში"
                  placeholder="პოზიცია ან კომპანია"
                  value={query}
                  onChange={(e) => {
                    setPage(1);
                    setQuery(e.target.value);
                  }}
                />
              </div>
              <Choice
                label="წყარო"
                value={
                  sourceFilter
                    ? listingSourceNames[
                        sourceFilter as keyof typeof listingSourceNames
                      ] || sourceFilter
                    : 'ყველა'
                }
                onChange={(v) => {
                  setPage(1);
                  setSourceFilter(
                    Object.entries(listingSourceNames).find(
                      ([, n]) => n === v,
                    )?.[0] || '',
                  );
                }}
                options={Object.values(listingSourceNames)}
              />
              <button
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--icon"
                onClick={() => void load()}
                aria-label="სიის განახლება"
              >
                <RefreshCw size={16} />
              </button>
              <button
                className="ds-btn ds-btn--secondary admin-bulk"
                disabled={
                  busy || loading || counts.imported <= 0
                }
                onClick={() => setConfirm({ action: 'bulk-publish' })}
              >
                {busy
                  ? 'მიმდინარეობს…'
                  : `შემოტანილის გამოქვეყნება (${counts.imported})`}
              </button>
            </div>
            {jobList()}
          </section>
        )}
        {tab === 'reports' && (
          <section className="admin-panel">
            <SectionHeading title="დარღვევები">
              მომხმარებლების შეტყობინებები: ვადაგასული, არასწორი ან დუბლიკატი.
            </SectionHeading>
            {tab === 'reports' && (
              <ReportsSection
                onChange={() => void load()}
                onOpenJob={(id) => void openJobById(id)}
              />
            )}
          </section>
        )}
        {tab === 'tracking' && (
          <section className="admin-panel">
            <SectionHeading title="ტრეკინგის პარამეტრები">
              ანალიტიკისა და მარკეტინგის მართვა
            </SectionHeading>
            <TrackingSettings />
          </section>
        )}
        {tab === 'customers' && (
          <section className="admin-panel">
            <SectionHeading title="კონტაქტები">
              JOBX-ზე განცხადების განმთავსებლები, კონტაქტები და ვაკანსიების
              ისტორია.
            </SectionHeading>
            <EmployerContacts
              refresh={billingVersion}
              onReview={(id) => void openJobById(id)}
            />
          </section>
        )}
        {tab === 'billing' && (
          <section className="admin-panel">
            <SectionHeading title="ინვოისები და გადახდები">
              ფასიანი განთავსებები, ინვოისები და შემოსავალი.
            </SectionHeading>
            {tab === 'billing' && (
              <BillingSettings
                refresh={billingVersion}
                onReview={(id) => void openJobById(id)}
              />
            )}
          </section>
        )}
        {tab === 'sources' && (
          <section className="admin-panel">
            <SectionHeading title="სკრაპერები">
              თითოეული წყაროს მდგომარეობა. პარამეტრების სანახავად დააჭირე წყაროს
              სახელს.
            </SectionHeading>
            <div className="ops-toolbar" aria-label="სკრაპერის მართვა">
              <p className="ops-toolbar-meta">
                <span>
                  {commonInterval ? (
                    `ყოველ ${commonInterval / 60} საათში`
                  ) : sources.length ? (
                    'განსხვავებული ინტერვალი'
                  ) : (
                    <SkeletonNumber />
                  )}
                </span>
                <span>
                  ავტომატური:{' '}
                  <b>
                    {sources.filter((s) => s.enabled && s.auto_enabled).length}{' '}
                    / {sources.length}
                  </b>
                </span>
                {github?.latest && (
                  <a href={github.latest.url} target="_blank" rel="noreferrer">
                    <ExternalLink size={14} aria-hidden="true" />
                    GitHub: {time(github.latest.startedAt)} ·{' '}
                    {github.latest.status === 'completed'
                      ? github.latest.conclusion === 'success'
                        ? 'დასრულდა'
                        : 'შედეგი შესამოწმებელია'
                      : 'რიგშია / მიმდინარეობს'}
                  </a>
                )}
              </p>
              <div className="ops-toolbar-actions">
                <button
                  className="ds-btn ds-btn--secondary ds-btn--icon"
                  disabled={loading || busy}
                  onClick={() => void load()}
                  aria-label="შედეგების განახლება"
                  title="შედეგების განახლება"
                >
                  <RefreshCw size={16} />
                </button>
                <button
                  className="ds-btn ds-btn--secondary"
                  disabled={busy}
                  onClick={() =>
                    sources.some((s) => s.auto_enabled)
                      ? setConfirm({ action: 'pause-all-sources' })
                      : void sourceAction(
                          { id: 'all' },
                          { action: 'configure', autoEnabled: true },
                        )
                  }
                >
                  {sources.some((s) => s.auto_enabled)
                    ? 'ავტომატური ძებნის შეჩერება'
                    : 'ავტომატური ძებნის ჩართვა'}
                </button>
                <button
                  className="ds-btn ds-btn--primary"
                  disabled={
                    busy ||
                    !sources.some((s) => s.enabled) ||
                    sources.some(
                      (s) =>
                        !!s.requested_at ||
                        sourceHealth(s, observedAt).tone === 'blue',
                    )
                  }
                  onClick={() =>
                    void sourceAction({ id: 'all' }, { action: 'run' })
                  }
                >
                  <RefreshCw size={16} />
                  ყველას შემოწმება
                </button>
              </div>
            </div>
            {github && !github.available && (
              <p className="ops-note">
                GitHub-ის სტატუსი დროებით ვერ ჩაიტვირთა; ქვემოთ ბაზაში შენახული
                შედეგებია.
              </p>
            )}
            {github && !github.dispatchConfigured && (
              <p className="ops-note">
                პირდაპირი გაშვების კავშირი არ არის; მოთხოვნა GitHub-ის შემდეგ
                ავტომატურ ციკლში შესრულდება.
              </p>
            )}
            <dl className="ops-stats" aria-label="ბოლო 24 საათი">
              <div>
                <dt>ახალი · 24სთ</dt>
                <dd>{summary?.imported ?? <SkeletonNumber />}</dd>
              </div>
              <div>
                <dt>განახლებული</dt>
                <dd>{summary?.changed ?? <SkeletonNumber />}</dd>
              </div>
              <div>
                <dt>ვერ დამუშავდა</dt>
                <dd data-bad={(summary?.failed ?? 0) > 0 || undefined}>
                  {summary?.failed ?? <SkeletonNumber />}
                </dd>
              </div>
              <div>
                <dt>დასრულებული გაშვება</dt>
                <dd>{summary?.completed_runs ?? <SkeletonNumber />}</dd>
              </div>
              <div className="ops-stats-time">
                <dt>განახლდა</dt>
                <dd>
                  {observedAt ? (
                    time(new Date(observedAt).toISOString())
                  ) : (
                    <SkeletonNumber />
                  )}
                </dd>
              </div>
            </dl>
            {!sources.length ? (
              <SkeletonRows rows={10} label="წყაროები იტვირთება" />
            ) : (
              <div className="ops-table-wrap">
                <table className="ops-table ops-sources">
                  <thead>
                    <tr>
                      <th scope="col">წყარო</th>
                      <th scope="col">მდგომარეობა</th>
                      <th scope="col" className="ops-num">
                        ახალი · 24სთ
                      </th>
                      <th scope="col" className="ops-num">
                        7 დღე
                      </th>
                      <th scope="col">ბოლო წარმატება</th>
                      <th scope="col">შემდეგი</th>
                      <th scope="col" className="ops-num">
                        რიგში
                      </th>
                      <th scope="col" className="ops-num">
                        შეცდომა
                      </th>
                      <th scope="col">
                        <span className="sr-only">მოქმედებები</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sources.map((s) => {
                      const health = sourceHealth(s, observedAt);
                      const next = !s.enabled
                        ? '—'
                        : s.requested_at
                          ? 'გაშვების რიგშია'
                          : !s.auto_enabled
                            ? 'მხოლოდ მოთხოვნით'
                            : Date.parse(s.next_run_at) <= observedAt
                              ? ['hrgov', 'worknet'].includes(s.id)
                                ? 'ლოკალური შემოწმების მოლოდინში'
                                : 'ავტომატური გაშვების მოლოდინში'
                              : time(s.next_run_at);
                      const waiting = next.endsWith('მოლოდინში');
                      const runLabel = s.requested_at
                        ? 'გაშვების რიგშია'
                        : github?.dispatchConfigured &&
                            !['hrgov', 'worknet'].includes(s.id)
                          ? 'ახლავე შემოწმება'
                          : 'შემოწმების მოთხოვნა';
                      return (
                        <tr key={s.id} data-off={!s.enabled || undefined}>
                          <th scope="row" className="ops-name">
                            <button
                              type="button"
                              className="ops-name-button"
                              onClick={() => setSourceSheet(s.id)}
                            >
                              {s.name}
                            </button>
                          </th>
                          <td className="ops-state" title={health.label}>
                            <span className="ops-dot" data-tone={health.tone} />
                            {health.label}
                          </td>
                          <td
                            className="ops-num"
                            data-label="ახალი · 24სთ"
                            data-zero={!s.imported_24h || undefined}
                          >
                            {s.imported_24h ?? 0}
                          </td>
                          <td
                            className="ops-num"
                            data-label="7 დღე"
                            data-zero={!s.imported_7d || undefined}
                          >
                            {s.imported_7d ?? 0}
                          </td>
                          <td className="ops-time" data-label="ბოლო წარმატება">
                            {time(s.last_success_at)}
                          </td>
                          <td
                            className="ops-time"
                            data-label="შემდეგი"
                            title={next}
                          >
                            {waiting ? 'მოლოდინში' : next}
                          </td>
                          <td
                            className="ops-num"
                            data-label="რიგში"
                            title={
                              typeof s.due === 'number' && s.due !== s.queued
                                ? `${s.due} მზადაა`
                                : undefined
                            }
                          >
                            {s.queued}
                            {typeof s.due === 'number' &&
                              s.due !== s.queued && (
                                <span className="ops-muted"> ({s.due})</span>
                              )}
                          </td>
                          <td
                            className="ops-num"
                            data-label="შეცდომა"
                            data-bad={!!s.errored || undefined}
                          >
                            {s.errored || 0}
                          </td>
                          <td className="ops-actions">
                            <button
                              className="ds-btn ds-btn--ghost ds-btn--icon ds-btn--sm"
                              disabled={
                                busy ||
                                !s.enabled ||
                                !!s.requested_at ||
                                health.tone === 'blue'
                              }
                              onClick={() =>
                                void sourceAction(s, { action: 'run' })
                              }
                              aria-label={`${s.name}: ${runLabel}`}
                              title={runLabel}
                            >
                              <RefreshCw size={16} />
                            </button>
                            <button
                              className="ds-btn ds-btn--ghost ds-btn--icon ds-btn--sm"
                              onClick={() => setSourceSheet(s.id)}
                              aria-label={`${s.name}: პარამეტრები და დეტალები`}
                              title="პარამეტრები და დეტალები"
                            >
                              <SlidersHorizontal size={16} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <details className="ops-params">
              <summary>
                <ChevronDown
                  className="admin-summary-mark"
                  aria-hidden="true"
                />
                პარამეტრები
                <span>ინტერვალი, ლიმიტები, 7 დღის შემოტანა</span>
              </summary>
              <div className="ops-params-body">
                <div className="scraper-preferences">
                  <label htmlFor="all-sources-interval">
                    ყველა წყაროს ინტერვალი
                    <SelectField
                      id="all-sources-interval"
                      disabled={busy || !sources.length}
                      value={
                        commonInterval == null ? '' : String(commonInterval)
                      }
                      placeholder="წყაროებს განსხვავებული ინტერვალი აქვს"
                      options={intervalOptions}
                      onChange={(v) =>
                        void sourceAction(
                          { id: 'all' },
                          { action: 'configure', intervalMinutes: Number(v) },
                        )
                      }
                    />
                  </label>
                  <a
                    href="https://console.neon.tech/app/projects/plain-sky-34116949"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink size={14} aria-hidden="true" />
                    ბაზის მოხმარება
                  </a>
                </div>
                <ScraperLimits
                  sources={sources}
                  busy={busy}
                  global
                  onSave={(values) =>
                    void sourceAction(
                      { id: 'all' },
                      { action: 'configure', ...values },
                    )
                  }
                />
                <ScraperMetricsPanel metrics={scraperMetrics} />
                <p className="admin-helper">
                  შედეგები წუთში ერთხელ ახლდება, მხოლოდ გახსნილ ჩანართში.
                  დაგეგმილი გაშვება ზოგჯერ იგვიანებს; სახელმწიფო წყაროებისთვის
                  Mac ჩართული უნდა იყოს. შეჩერება ახალ გაშვებებს ეხება —
                  მიმდინარე ციკლი სრულდება; სრულად გასაჩერებლად გამორთე „წყაროს
                  გამოყენება“. დროებითი შეცდომები რიგში რჩება და შემდეგ ციკლში
                  მოწმდება.
                </p>
              </div>
            </details>
            <Sheet
              open={!!sourceSheet}
              onOpenChange={(open) => {
                if (!open) setSourceSheet(null);
              }}
            >
              <SheetContent className="edit-sheet ops-sheet">
                {(() => {
                  const s = sources.find((x) => x.id === sourceSheet);
                  if (!s) return null;
                  const health = sourceHealth(s, observedAt);
                  return (
                    <>
                      <SheetHeader>
                        <SheetDescription className="ops-state">
                          <span className="ops-dot" data-tone={health.tone} />
                          {health.label}
                        </SheetDescription>
                        <SheetTitle className="detail-title">
                          {s.name}
                        </SheetTitle>
                      </SheetHeader>
                      <div className="ops-sheet-body">
                        <dl className="ops-facts">
                          <div>
                            <dt>ბოლო წარმატება</dt>
                            <dd>{time(s.last_success_at)}</dd>
                          </div>
                          <div>
                            <dt>ბოლო აქტივობა</dt>
                            <dd>
                              {time(
                                s.latest_run?.started_at || s.last_started_at,
                              )}
                            </dd>
                          </div>
                          {!!s.latest_run && (
                            <div>
                              <dt>ბოლო შედეგი</dt>
                              <dd>
                                {names[s.latest_run.status] ||
                                  s.latest_run.status}{' '}
                                · ახალი {s.latest_run.imported} · შეცვლილი{' '}
                                {s.latest_run.changed}
                              </dd>
                            </div>
                          )}
                          <div>
                            <dt>აღმოჩენილი · რიგში</dt>
                            <dd>
                              {s.discovered ?? s.imported} · {s.queued}
                              {typeof s.due === 'number' && s.due !== s.queued
                                ? ` (${s.due} მზადაა)`
                                : ''}
                              {s.errored ? ` · ${s.errored} შეცდომით` : ''}
                            </dd>
                          </div>
                          <div>
                            <dt>დამუშავებული · საიტზე</dt>
                            <dd>
                              {s.imported} · {s.published_count ?? '—'}
                            </dd>
                          </div>
                          {!!s.removed_count && (
                            <div>
                              <dt>წყაროდან მოხსნილი</dt>
                              <dd>{s.removed_count}</dd>
                            </div>
                          )}
                          <div>
                            <dt>წყაროს მითითებული რაოდენობა</dt>
                            <dd>{s.reported_total ?? 'არ არის მითითებული'}</dd>
                          </div>
                          <div>
                            <dt>გავლილი გვერდები · 24სთ</dt>
                            <dd>{s.observed_pages ?? 0}</dd>
                          </div>
                        </dl>
                        <p className="admin-helper">
                          წყაროს საერთო რაოდენობა შეიძლება შეიცავდეს
                          დუბლიკატებსა და ვადაგასულ განცხადებებს.
                        </p>
                        {s.last_error && (
                          <div className="notice">
                            <p>
                              ბოლო შემოწმება სრულად ვერ დასრულდა. სისტემა
                              ავტომატურად გადაამოწმებს.
                            </p>
                            <details>
                              <summary>
                                <ChevronDown
                                  className="admin-summary-mark"
                                  aria-hidden="true"
                                />
                                შემოწმების დეტალები
                              </summary>
                              <p>{runMessage(s.last_error)}</p>
                            </details>
                          </div>
                        )}
                        {!!s.top_errors?.length && (
                          <details className="source-errors">
                            <summary>
                              <ChevronDown
                                className="admin-summary-mark"
                                aria-hidden="true"
                              />
                              ყველაზე ხშირი პასუხი წყაროდან ({s.errored})
                            </summary>
                            <ul>
                              {s.top_errors.map((e) => (
                                <li key={e.message}>
                                  <b>{e.count}</b> {runMessage(e.message)}
                                </li>
                              ))}
                            </ul>
                            <small>
                              მოხსნილი განცხადება (404/410) ნორმალურია —
                              ჩანაწერი არქივში გადადის. სხვა შეცდომა მზარდი
                              ინტერვალით მოწმდება.
                            </small>
                          </details>
                        )}
                        {!!s.deferred_runs && (
                          <div className="source-repair-note">
                            <strong>ამ ქსელიდან წყარო არ პასუხობს</strong>
                            <p>
                              ბოლო სამ დღეში {s.deferred_runs} გაშვება ვერ
                              დაუკავშირდა წყაროს. სახელმწიფო წყაროების
                              შემოტანისთვის Mac ჩართული უნდა იყოს.
                            </p>
                          </div>
                        )}
                        {!!s.refresh_pending && (
                          <div className="source-repair-note">
                            <strong>
                              სრული ტექსტის განახლება: {s.refresh_pending}
                            </strong>
                            <p>
                              {s.refresh_retrying || 0} განცხადება განმეორებით
                              შემოწმებას ელოდება. ეს ახალი ვაკანსიების ძებნას
                              აღარ აჩერებს.
                            </p>
                            <button
                              className="ds-btn ds-btn--ghost ds-btn--sm"
                              disabled={busy || !s.enabled}
                              onClick={() =>
                                void sourceAction(s, { action: 'retry' })
                              }
                            >
                              პრობლემურის ხელახალი შემოწმება
                            </button>
                          </div>
                        )}
                        {(s.quality_warning || !!s.quality_held) && (
                          <div className="source-quality-note">
                            <strong>ავტომატური ხელახალი შემოწმება</strong>
                            <p>
                              {s.quality_held
                                ? `${s.quality_held} განცხადების ცვლილება დამატებით მოწმდება. მანამდე შენარჩუნებულია ბოლო სანდო მონაცემები.`
                                : 'წყაროს რაოდენობა უჩვეულოდ შეიცვალა. დაფარვა ხელახლა მოწმდება.'}
                            </p>
                            <small>
                              ხელით დადასტურება საჭირო არ არის; ვადაგასული და
                              ხანგრძლივად გადაუმოწმებელი განცხადებები იხსნება.
                            </small>
                          </div>
                        )}
                        <div className="ops-switches">
                          <label
                            className="check-row"
                            htmlFor={`source-enabled-${s.id}`}
                          >
                            <Checkbox
                              id={`source-enabled-${s.id}`}
                              checked={s.enabled}
                              disabled={busy}
                              onCheckedChange={(v) =>
                                void sourceAction(s, {
                                  action: 'configure',
                                  enabled: v,
                                })
                              }
                            />
                            წყაროს გამოყენება
                          </label>
                          <label
                            className="check-row"
                            htmlFor={`source-auto-${s.id}`}
                          >
                            <Checkbox
                              id={`source-auto-${s.id}`}
                              checked={s.auto_enabled}
                              disabled={busy}
                              onCheckedChange={(v) =>
                                void sourceAction(s, {
                                  action: 'configure',
                                  autoEnabled: v,
                                })
                              }
                            />
                            ახალი ვაკანსიების ავტომატური ძებნა
                          </label>
                          <label
                            className="check-row"
                            htmlFor={`source-publish-${s.id}`}
                          >
                            <Checkbox
                              id={`source-publish-${s.id}`}
                              checked={!!s.auto_publish}
                              disabled={busy}
                              onCheckedChange={(v) =>
                                void sourceAction(s, {
                                  action: 'configure',
                                  autoPublish: v,
                                })
                              }
                            />
                            შემოწმებული ვაკანსიების ავტომატური გამოქვეყნება
                          </label>
                        </div>
                        <div className="interval-row">
                          <span>სიის შემოწმება</span>
                          <SelectField
                            label={`${s.name}: შემოწმების ინტერვალი`}
                            value={String(s.interval_minutes)}
                            disabled={busy}
                            options={intervalOptions}
                            onChange={(v) =>
                              void sourceAction(s, {
                                action: 'configure',
                                intervalMinutes: Number(v),
                              })
                            }
                          />
                        </div>
                        <ScraperLimits
                          sources={[s]}
                          busy={busy}
                          onSave={(values) =>
                            void sourceAction(s, {
                              action: 'configure',
                              ...values,
                            })
                          }
                        />
                        <p className="admin-helper">
                          რეჟიმი: მხოლოდ ახალი ვაკანსიები. ერთხელ შენახული
                          ჩანაწერი აღარ მოწმდება.
                        </p>
                        <button
                          className="ds-btn ds-btn--secondary"
                          disabled={
                            busy ||
                            !s.enabled ||
                            !!s.requested_at ||
                            health.tone === 'blue'
                          }
                          onClick={() =>
                            void sourceAction(s, { action: 'run' })
                          }
                        >
                          <RefreshCw size={16} />
                          {s.requested_at
                            ? 'გაშვების რიგშია'
                            : github?.dispatchConfigured &&
                                !['hrgov', 'worknet'].includes(s.id)
                              ? 'ახლავე შემოწმება'
                              : 'შემოწმების მოთხოვნა'}
                        </button>
                      </div>
                    </>
                  );
                })()}
              </SheetContent>
            </Sheet>
          </section>
        )}
        {tab === 'resumes' && (
          <section className="admin-panel">
            <SectionHeading title="რეზიუმეები">
              შენახული რეზიუმეები და Swipe-ით გაგზავნილი CV-ები.
            </SectionHeading>
            {tab === 'resumes' && <ResumesPanel />}
          </section>
        )}
        {tab === 'removals' && (
          <section>
            <SectionHeading title="ამოღება და ბლოკირება">
              მოძებნე ვაკანსიები, ამოიღე საიტიდან და აკრძალე მათი ხელახლა დამატება.
            </SectionHeading>
            <RemovalsPanel onChange={() => void load()} />
          </section>
        )}
        {['analytics', 'performance', 'posting'].includes(tab) && (
          <section className="admin-panel">
            <SectionHeading title="ანალიტიკა">
              ნახვები, კონტაქტები, ძებნა და JOBX-ზე განთავსებული ვაკანსიები.
            </SectionHeading>
            <nav
              className="admin-section-tabs"
              aria-label="ანალიტიკის ანგარიშები"
            >
              {analyticsParts.map(([id, label]) => (
                <Link
                  key={id}
                  href={analyticsPartHref(id)}
                  aria-current={
                    tab === 'analytics' && part === id ? 'page' : undefined
                  }
                >
                  {label}
                </Link>
              ))}
              {analyticsViews.slice(1).map(([id, label]) => (
                <Link
                  key={id}
                  href={adminHref(id)}
                  aria-current={tab === id ? 'page' : undefined}
                >
                  {label}
                </Link>
              ))}
            </nav>
            {tab === 'analytics' && <AnalyticsPanel part={part} />}
            {tab === 'performance' && (
              <SubmissionPerformance onOpen={(id) => void openJobById(id)} />
            )}
            {tab === 'posting' && <PostingInsights key={insightsRound} />}
          </section>
        )}
        {tab === 'history' && (
          <section className="admin-panel">
            <SectionHeading title="ცვლილებების ჟურნალი">
              ვინ რა შეცვალა და როდის.
            </SectionHeading>
            {tab === 'history' && (
              <HistoryPanel onOpenJob={(id) => void openJobById(id)} />
            )}
          </section>
        )}
        {tab === 'employers' && (
          <section className="admin-panel">
            <SectionHeading title="კომპანიების გვერდები">
              ერთი კომპანიის სხვადასხვაგვარად დაწერილი სახელები; გაერთიანება ან
              გამოყოფა.
            </SectionHeading>
            {tab === 'employers' && <EmployersPanel />}
          </section>
        )}
        {tab === 'runs' && (
          <section className="admin-panel">
            <SectionHeading title="სკრაპერის ისტორია">
              ბოლო გაშვებები წყაროების მიხედვით, უახლესი პირველი.
            </SectionHeading>
            {loading && !runs.length ? (
              <SkeletonRows rows={8} label="გაშვებები იტვირთება" />
            ) : runs.length ? (
              <div className="ops-table-wrap">
                <table className="ops-table ops-runs">
                  <thead>
                    <tr>
                      <th scope="col">წყარო</th>
                      <th scope="col">სტატუსი</th>
                      <th scope="col">დაწყება</th>
                      <th scope="col" className="ops-num">
                        ახალი
                      </th>
                      <th scope="col" className="ops-num">
                        შეცვლილი
                      </th>
                      <th scope="col" className="ops-num">
                        შეცდომა
                      </th>
                      <th scope="col">შეტყობინება</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runs.map((r) => {
                      const message = r.error ? runMessage(r.error) : '';
                      return (
                        <tr key={r.id}>
                          <th scope="row" className="ops-name">
                            {listingSourceNames[
                              r.source_id as keyof typeof listingSourceNames
                            ] || r.source_id}
                          </th>
                          <td
                            className="ops-state"
                            title={names[r.status] || r.status}
                          >
                            <span className="ops-dot" data-tone={r.status} />
                            {names[r.status] || r.status}
                          </td>
                          <td className="ops-time">
                            <time dateTime={r.started_at}>
                              {time(r.started_at)}
                            </time>
                          </td>
                          <td className="ops-num" data-label="ახალი">
                            {r.imported}
                          </td>
                          <td className="ops-num" data-label="შეცვლილი">
                            {r.changed}
                          </td>
                          <td
                            className="ops-num"
                            data-label="შეცდომა"
                            data-bad={r.failed > 0 || undefined}
                          >
                            {r.failed}
                          </td>
                          <td className="ops-message" title={message}>
                            {message || <span className="ops-muted">—</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty">
                <History size={20} aria-hidden="true" />
                <h3>გაშვება ჯერ არ ყოფილა</h3>
                <p>წყაროს პირველი შემოწმების შემდეგ შედეგი აქ გამოჩნდება.</p>
              </div>
            )}
          </section>
        )}
      </main>
      <Sheet
        open={!!selected}
        onOpenChange={(open) => {
          if (!open && !busy) leaveEditor(() => setSelected(null));
        }}
      >
        {/* Focus stays on the sheet: with one vacancy in the list it used to land on the
            e-mail field halfway down, past everything there was to read. */}
        <SheetContent className="edit-sheet" ref={editor} initialFocus={editor}>
          <SheetHeader>
            <SheetDescription>
              {[
                submission ? 'დამსაქმებლის განცხადება' : 'ვაკანსია',
                selected?.draft.company,
                submission && selected?.status === 'pending'
                  ? 'დადასტურებას ელოდება'
                  : selected
                    ? names[selected.status]
                    : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </SheetDescription>
            <SheetTitle className="detail-title">
              {selected?.draft.title ||
                (submission
                  ? 'დამსაქმებლის განცხადების შემოწმება'
                  : 'ვაკანსიის შემოწმება')}
            </SheetTitle>
            {selectedPosition >= 0 && (
              <div className="sheet-stepper">
                <span>
                  {selectedPosition + 1} / {jobs.length}
                </span>
                <button
                  type="button"
                  className="ds-btn ds-btn--ghost ds-btn--icon ds-btn--sm"
                  aria-label="წინა ვაკანსია"
                  title="წინა ვაკანსია"
                  disabled={busy || selectedPosition <= 0}
                  onClick={() =>
                    leaveEditor(() => openJob(jobs[selectedPosition - 1]))
                  }
                >
                  <ChevronUp size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="ds-btn ds-btn--ghost ds-btn--icon ds-btn--sm"
                  aria-label="შემდეგი ვაკანსია"
                  title="შემდეგი ვაკანსია"
                  disabled={busy || selectedPosition >= jobs.length - 1}
                  onClick={() =>
                    leaveEditor(() => openJob(jobs[selectedPosition + 1]))
                  }
                >
                  <ChevronDown size={16} aria-hidden="true" />
                </button>
              </div>
            )}
          </SheetHeader>
          {selected && draft && (
            <div className="edit-body">
              {(submission || selected.invoice) && (
                <SubmissionPayment
                  job={selected}
                  tier={placement}
                  busy={busy}
                  onTier={setPlacement}
                  onConfirm={(action) => setConfirm({ action })}
                  onPublish={() => setConfirm({ action: 'publish' })}
                />
              )}
              {/* Asked while the submission waits for a decision; once it is
                  published the answer is given, unless it was marked a test. */}
              {submission &&
                (selected.status === 'pending' || selected.is_test) && (
                  <div className="submission-test">
                    <span>
                      {selected.is_test
                        ? 'მონიშნულია ტესტად: სტატისტიკასა და შემოსავალში არ ითვლება.'
                        : 'ნამდვილი დამსაქმებლის განცხადებაა? თუ ეს შენი ცდა იყო, მონიშნე ტესტად.'}
                    </span>
                    <button
                      type="button"
                      className="ds-btn ds-btn--secondary"
                      disabled={busy}
                      onClick={() => void markTest(!selected.is_test)}
                    >
                      {selected.is_test
                        ? 'ნამდვილად დაბრუნება'
                        : 'ტესტად მონიშვნა'}
                    </button>
                  </div>
                )}
              {waitingChange && <WaitingChange job={selected} />}
              {submission && <SubmissionSummary job={selected} draft={draft} />}
              {/* Once published, the placement was decided; only a running one is worth a line. */}
              {submission &&
                selected.status !== 'pending' &&
                selected.placement_expires_at && (
                  <p className="notice editor-notice">
                    {selected.placement_active
                      ? `${placementLabels[selected.placement_tier]} აქტიურია ${time(selected.placement_expires_at)}-მდე.`
                      : `${placementLabels[selected.placement_tier]}-ის ვადა დასრულებულია. განთავსება უფასოა.`}
                  </p>
                )}
              {submission && (
                <section className="notice editor-notice">
                  <label htmlFor="admin-notification-email">
                    ელფოსტა შეტყობინებისთვის *
                  </label>
                  <input
                    id="admin-notification-email"
                    type="email"
                    className="ds-input"
                    maxLength={254}
                    required
                    disabled={busy}
                    value={selected.notification_email || ''}
                    onChange={(e) =>
                      setSelected({
                        ...selected,
                        notification_email: e.target.value,
                      })
                    }
                  />
                  <p>პირადი საკონტაქტო მისამართი. საჯარო ვაკანსიაში არ ჩანს.</p>
                </section>
              )}
              <EditorWrap
                submission={submission}
                pending={selected.status === 'pending'}
              >
                <div className="editor-logo-row">
                  <CompanyLogo company={draft.company} url={draft.logoUrl} />
                  <div>
                    <strong>{draft.company}</strong>
                    <p>
                      {selected.requested_placement
                        ? 'ატვირთული ლოგო'
                        : 'ლოგო პირველწყაროდან'}
                      {selected.status !== 'published' &&
                        ' · გამოქვეყნებამდე გადაამოწმე'}
                    </p>
                  </div>
                  {draft.logoUrl && (
                    <button
                      className="ds-btn ds-btn--secondary"
                      type="button"
                      disabled={busy}
                      onClick={() => change('logoUrl', '')}
                    >
                      ლოგოს მოცილება
                    </button>
                  )}
                </div>
                {!submission && (
                  <div
                    className={
                      selected.automation_paused || !selected.automation_managed
                        ? 'notice editor-notice'
                        : 'automation-state editor-notice'
                    }
                  >
                    <strong>
                      {selected.automation_paused ||
                      !selected.automation_managed
                        ? 'ეს ჩანაწერი ხელით იმართება'
                        : 'ეს ჩანაწერი ავტომატურად იმართება'}
                    </strong>
                    <p>
                      {selected.automation_paused ||
                      !selected.automation_managed
                        ? 'წყაროს ახალი ტექსტი საჯარო ვერსიას აღარ ცვლის. ავტომატურ მართვას დაბრუნებისას წყაროს ბოლო შემოწმებული ვერსია აქვეყნებს ჩანაწერს და შენი რედაქცია გადაიწერება.'
                        : 'წყაროს ცვლილება ავტომატურად ქვეყნდება, ვადაგასული და მოხსნილი ჩანაწერი კი არქივდება. ქვემოთ ნებისმიერი შენახვა ამ ავტომატიზაციას აჩერებს.'}
                      {selected.automation_reason
                        ? ' მიზეზი: ' +
                          (automationReasons[selected.automation_reason] ||
                            selected.automation_reason) +
                          '.'
                        : ''}
                    </p>
                    <small>
                      ბოლო ავტომატური შემოწმება:{' '}
                      {time(selected.automation_checked_at)}
                    </small>
                    {!selected.items.some((i) => i.source_id === 'jobx') &&
                      (selected.automation_paused ||
                        !selected.automation_managed) && (
                        <button
                          className="ds-btn ds-btn--secondary ds-btn--sm"
                          disabled={busy}
                          onClick={() =>
                            setConfirm({ action: 'resume-automation' })
                          }
                        >
                          ავტომატურ მართვას დაბრუნება
                        </button>
                      )}
                  </div>
                )}
                {!!draft.warnings?.length && (
                  <div className="notice">
                    {draft.warnings.map((w) => (
                      <p key={w}>{w}</p>
                    ))}
                    <button
                      className="ds-btn ds-btn--secondary"
                      onClick={() => change('warnings', [])}
                    >
                      გადავამოწმე
                    </button>
                  </div>
                )}
                {!submission && (
                  <div className="editor-source-links">
                    {selected.items.map((i) => (
                      <a
                        key={i.id}
                        href={i.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <ExternalLink size={14} />
                        {listingSourceNames[
                          i.source_id as keyof typeof listingSourceNames
                        ] || i.source_id}
                      </a>
                    ))}
                  </div>
                )}
                <div className="edit-form">
                  <label className="full-width">
                    პოზიცია
                    <input
                      className="ds-input"
                      value={draft.title}
                      onChange={(e) => change('title', e.target.value)}
                    />
                  </label>
                  <label>
                    კომპანია
                    <input
                      className="ds-input"
                      value={draft.company}
                      onChange={(e) => change('company', e.target.value)}
                    />
                  </label>
                  <label>
                    ქალაქი
                    <input
                      className="ds-input"
                      value={draft.city}
                      onChange={(e) => change('city', e.target.value)}
                    />
                  </label>
                  <label htmlFor="edit-category">
                    მიმართულება
                    {/* A form field, not a filter: no "ყველა" entry, which here
                        silently meant "სხვა" or "not given". */}
                    <SelectField
                      id="edit-category"
                      value={draft.category}
                      onChange={(v) => change('category', v)}
                      options={[...categories]}
                    />
                  </label>
                  <label htmlFor="edit-mode">
                    სამუშაო რეჟიმი
                    <SelectField
                      id="edit-mode"
                      value={draft.mode || unset}
                      options={[
                        { value: unset, label: 'არ არის მითითებული' },
                        'ადგილზე',
                        'დისტანციური',
                        'ჰიბრიდული',
                      ]}
                      onChange={(v) => change('mode', v === unset ? '' : v)}
                    />
                  </label>
                  <label>
                    განაკვეთი
                    <input
                      className="ds-input"
                      value={draft.employmentType || ''}
                      onChange={(e) => change('employmentType', e.target.value)}
                      placeholder="სრული განაკვეთი, ნახევარი განაკვეთი…"
                    />
                  </label>
                  <label>
                    ხელფასი (როგორც წყაროშია)
                    <input
                      className="ds-input"
                      value={draft.salary}
                      onChange={(e) => change('salary', e.target.value)}
                    />
                  </label>
                  <label>
                    მინიმალური თანხა
                    <input
                      className="ds-input"
                      type="number"
                      min="0"
                      value={draft.salaryMin ?? ''}
                      onChange={(e) =>
                        change(
                          'salaryMin',
                          e.target.value === '' ? null : Number(e.target.value),
                        )
                      }
                    />
                  </label>
                  <label>
                    ვალუტა
                    <input
                      className="ds-input"
                      placeholder="GEL / USD / EUR"
                      value={draft.currency}
                      onChange={(e) =>
                        change('currency', e.target.value.toUpperCase())
                      }
                    />
                  </label>
                  <label htmlFor="edit-period">
                    ანაზღაურების სიხშირე
                    <SelectField
                      id="edit-period"
                      value={draft.salaryPeriod || unset}
                      options={[
                        { value: unset, label: 'არ არის მითითებული' },
                        'თვე',
                        'საათი',
                        'დღე',
                        'კვირა',
                        'წელი',
                      ]}
                      onChange={(v) =>
                        change('salaryPeriod', v === unset ? '' : v)
                      }
                    />
                  </label>
                  <label htmlFor="edit-deadline">
                    ბოლო ვადა
                    <DateField
                      id="edit-deadline"
                      value={draft.deadline}
                      onChange={(v) => change('deadline', v)}
                    />
                  </label>
                  <label className="full-width">
                    აღწერა
                    <textarea
                      className="ds-input"
                      rows={13}
                      value={draft.description}
                      onChange={(e) => change('description', e.target.value)}
                    />
                  </label>
                  <label className="full-width">
                    კომპანიის ლოგოს მისამართი
                    <input
                      className="ds-input"
                      value={draft.logoUrl || ''}
                      onChange={(e) => change('logoUrl', e.target.value)}
                      placeholder="https://…"
                    />
                  </label>
                </div>
                <CompanyEditor
                  key={draft.company}
                  name={draft.company}
                  sourceLogo={
                    draft.logoUrl ||
                    selected.items.find((i) => i.raw?.logoUrl)?.raw.logoUrl
                  }
                />
                {!!draft.facts?.length && (
                  <details className="raw-details">
                    <summary>
                      <ChevronDown
                        className="admin-summary-mark"
                        aria-hidden="true"
                      />
                      დამატებითი პირობების რედაქტირება ({draft.facts.length})
                    </summary>
                    <div className="metadata-editor">
                      {draft.facts.map((f, index) => (
                        <div key={index}>
                          <label>
                            {f.label}
                            <textarea
                              rows={2}
                              value={f.value}
                              onChange={(e) =>
                                change(
                                  'facts',
                                  draft.facts!.map((v, k) =>
                                    k === index
                                      ? { ...v, value: e.target.value }
                                      : v,
                                  ),
                                )
                              }
                            />
                          </label>
                          <button
                            type="button"
                            className="ds-btn ds-btn--danger ds-btn--sm"
                            onClick={() =>
                              change(
                                'facts',
                                draft.facts!.filter((_, k) => k !== index),
                              )
                            }
                          >
                            წაშლა
                          </button>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
                {!!draft.applicationLinks?.length && (
                  <details className="raw-details">
                    <summary>
                      <ChevronDown
                        className="admin-summary-mark"
                        aria-hidden="true"
                      />
                      განცხადების ბმულები ({draft.applicationLinks.length})
                    </summary>
                    <div className="metadata-editor">
                      {draft.applicationLinks.map((link, index) => (
                        <div key={index}>
                          <label>
                            {link.label}
                            <input
                              value={link.url}
                              onChange={(e) =>
                                change(
                                  'applicationLinks',
                                  draft.applicationLinks!.map((v, k) =>
                                    k === index
                                      ? { ...v, url: e.target.value }
                                      : v,
                                  ),
                                )
                              }
                            />
                          </label>
                          <button
                            type="button"
                            className="ds-btn ds-btn--danger ds-btn--sm"
                            onClick={() =>
                              change(
                                'applicationLinks',
                                draft.applicationLinks!.filter(
                                  (_, k) => k !== index,
                                ),
                              )
                            }
                          >
                            წაშლა
                          </button>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
                {!submission && (
                  <details className="raw-details">
                    <summary>
                      <ChevronDown
                        className="admin-summary-mark"
                        aria-hidden="true"
                      />
                      წყაროს ბოლო ვერსიის შედარება
                    </summary>
                    {selected.items.map((i) => (
                      <div key={i.id}>
                        <p>
                          {listingSourceNames[
                            i.source_id as keyof typeof listingSourceNames
                          ] || i.source_id}{' '}
                          · შემოწმდა {time(i.last_checked_at)}
                          {Number.isFinite(Date.parse(i.next_check_at ?? ''))
                            ? ` · შემდეგი ${time(i.next_check_at)}`
                            : ' · ხელახლა აღარ მოწმდება'}
                          {i.failures
                            ? ` · წარუმატებელი ცდა: ${i.failures}`
                            : ''}
                        </p>
                        {i.error && <p className="notice">{i.error}</p>}
                        {i.quality_warning && (
                          <p className="notice">
                            ხარისხის შემოწმება: {i.quality_warning}
                          </p>
                        )}
                        {!!i.raw?.warnings?.length && (
                          <div className="notice">
                            {i.raw.warnings.map((w) => (
                              <p key={w}>{w}</p>
                            ))}
                          </div>
                        )}
                        <CompanyLogo
                          company={i.raw?.company || ''}
                          url={i.raw?.logoUrl}
                        />
                        <h3>{i.raw?.title}</h3>
                        <p>
                          {i.raw?.salary} · {i.raw?.city} · {i.raw?.deadline}
                        </p>
                        <p className="raw-text">{i.raw?.description}</p>
                        {!!i.raw?.facts?.length && (
                          <div className="editor-extra-facts">
                            {i.raw.facts.map((f) => (
                              <div key={f.label}>
                                <strong>{f.label}</strong>
                                <span>{f.value}</span>
                              </div>
                            ))}
                          </div>
                        )}
                        <button
                          className="ds-btn ds-btn--secondary"
                          disabled={
                            busy || !i.raw || i.raw.company !== draft.company
                          }
                          onClick={() =>
                            setDraft(
                              (d) =>
                                d && {
                                  ...d,
                                  logoUrl: i.raw.logoUrl || '',
                                  employmentType: i.raw.employmentType || '',
                                  facts: i.raw.facts || [],
                                  applicationLinks:
                                    i.raw.applicationLinks || [],
                                  warnings: i.raw.warnings || [],
                                },
                            )
                          }
                        >
                          მხოლოდ ლოგოსა და დამატებითი დეტალების ჩასმა
                        </button>
                        <button
                          className="ds-btn ds-btn--secondary"
                          disabled={busy}
                          onClick={() =>
                            setConfirm({ action: 'apply-source', itemId: i.id })
                          }
                        >
                          წყაროს ვერსიის ჩასმა რედაქციაში
                        </button>
                      </div>
                    ))}
                  </details>
                )}
              </EditorWrap>
              <JobHistory jobId={selected.id} />
              {selected.duplicates.length > 0 && (
                <div className="duplicates">
                  <h3>შესაძლო დუბლიკატები</h3>
                  <p>
                    შეადარე პირობები და ვადები. გაერთიანება ორივე წყაროს ბმულს
                    შეინარჩუნებს.
                  </p>
                  {selected.duplicates.map((d) => (
                    <div key={d.id}>
                      <span>
                        {d.company} — {d.title}
                      </span>
                      <button
                        className="ds-btn ds-btn--secondary"
                        onClick={() =>
                          setConfirm({ action: 'merge', targetId: d.id })
                        }
                      >
                        გაერთიანება
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {/* Statistics come after the decision material: a pending submission has none. */}
              {submission && selected.status !== 'pending' && (
                <VacancyAnalyticsBlock
                  key={selected.id}
                  data={selectedStats?.data?.[selected.id]}
                  error={selectedStats?.error}
                />
              )}
              {submission && selected.status === 'pending' ? (
                <div className="editor-actions submission-actions">
                  {error && (
                    <p role="alert" className="notice editor-error">
                      {error}
                    </p>
                  )}
                  <button
                    className="ds-btn ds-btn--primary"
                    disabled={busy || !placementIsReady(selected, placement)}
                    onClick={() => setConfirm({ action: 'publish' })}
                  >
                    <Check size={16} aria-hidden="true" />
                    გამოქვეყნება
                  </button>
                  {submission ? <RejectMenu key={selected.id} disabled={busy} onReject={rejectSelected} /> : <button className="ds-btn ds-btn--ghost admin-ghost-danger" disabled={busy} onClick={() => setConfirm({ action: 'reject' })}>უარყოფა</button>}
                  <button
                    className="ds-btn ds-btn--secondary"
                    disabled={busy}
                    onClick={() => void act('save')}
                  >
                    რედაქციის შენახვა
                  </button>
                </div>
              ) : (
                <div className="editor-actions">
                  {error && (
                    <p role="alert" className="notice editor-error">
                      {error}
                    </p>
                  )}
                  {/* On a live vacancy the same action publishes the edits; a
                      check mark and "გამოქვეყნება" read as if it were not live. */}
                  <button
                    className="ds-btn ds-btn--primary"
                    disabled={busy || !placementIsReady(selected, placement)}
                    onClick={() => setConfirm({ action: 'publish' })}
                  >
                    {selected.status === 'published' ? (
                      'ცვლილებების გამოქვეყნება'
                    ) : (
                      <>
                        <Check size={16} aria-hidden="true" />
                        გამოქვეყნება
                      </>
                    )}
                  </button>
                  <button
                    className="ds-btn ds-btn--secondary"
                    disabled={busy}
                    onClick={() => void act('save')}
                  >
                    რედაქციის შენახვა
                  </button>
                  <button
                    className="ds-btn ds-btn--ghost"
                    disabled={busy}
                    onClick={() => setConfirm({ action: 'archive' })}
                  >
                    არქივში გადატანა
                  </button>
                  {/* Refusing a change is not refusing the vacancy: this button takes it off the site. */}
                  {submission && waitingChange ? null : submission ? <RejectMenu key={selected.id} disabled={busy} onReject={rejectSelected} /> : <button className="ds-btn ds-btn--ghost admin-ghost-danger" disabled={busy} onClick={() => setConfirm({ action: 'reject' })}>უარყოფა</button>}
                  {['archived', 'rejected'].includes(selected.status) && (
                    <button
                      className="ds-btn ds-btn--ghost"
                      disabled={busy}
                      onClick={() => void act('restore')}
                    >
                      არქივიდან დაბრუნება
                    </button>
                  )}
                  {waitingChange && (
                    <button
                      className="ds-btn ds-btn--ghost"
                      disabled={busy}
                      onClick={() => setConfirm({ action: 'dismiss-update' })}
                    >
                      არსებული ვერსიის დატოვება
                    </button>
                  )}
                </div>
              )}
              <p className="admin-helper">
                {submission
                  ? 'განცხადება ქვეყნდება ადმინისტრატორის დადასტურების შემდეგ. პირველი გამოქვეყნებისას დამსაქმებელს ავტომატურად ეგზავნება წერილი ვაკანსიის ბმულით.'
                  : 'ხელით შენახვა ამ ჩანაწერის ავტომატურ განახლებას აჩერებს. საჯარო ვერსიის შესაცვლელად გამოიყენე გამოქვეყნება. შეტყობინებები არ იგზავნება.'}
              </p>
            </div>
          )}
        </SheetContent>
      </Sheet>
      <Dialog
        open={!!confirm}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirm(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {confirm?.action === 'pause-all-sources'
                ? 'ყველა წყაროზე ავტომატური ძებნა შევაჩეროთ?'
                : confirm?.action === 'bulk-publish'
                  ? `შემოტანილი ვაკანსიები გამოვაქვეყნოთ (${counts.imported})?`
                  : confirm?.action.startsWith('bulk-selected-')
                    ? `${picked.size} მონიშნული ვაკანსია ${confirm.action.endsWith('publish') ? 'გამოვაქვეყნოთ' : confirm.action.endsWith('archive') ? 'არქივში გადავიტანოთ' : 'უარვყოთ'}?`
                    : confirm?.action === 'publish'
                      ? submission
                        ? waitingChange
                          ? 'გამოვაქვეყნოთ ცვლილება?'
                          : 'გამოვაქვეყნოთ ვაკანსია?'
                        : 'გამოვაქვეყნოთ ეს ვერსია?'
                      : confirm?.action === 'dismiss-update'
                        ? 'დავტოვოთ არსებული ვერსია?'
                      : confirm?.action === 'reject' && submission
                        ? 'უარვყოფთ განცხადებას?'
                        : confirm?.action === 'merge'
                          ? 'გავაერთიანოთ ვაკანსიები?'
                          : confirm?.action === 'resume-automation'
                            ? 'ავტომატურ მართვას დავუბრუნოთ?'
                            : confirm?.action === 'confirm-payment'
                              ? 'ჩარიცხვის დადასტურება'
                              : confirm?.action === 'confirm-refund'
                                ? 'თანხის დაბრუნების დადასტურება'
                                : 'დაადასტურე ცვლილება'}
            </DialogTitle>
            <DialogDescription>
              {confirm?.action === 'pause-all-sources'
                ? 'ყველა წყაროზე შეჩერდება დაგეგმილი ავტომატური ძებნა. ხელახლა ჩართვა ამავე ღილაკით შეგიძლია.'
                : confirm?.action === 'confirm-payment'
                  ? `დაადასტურე მხოლოდ ინვოისი ${selected?.invoice ? invoiceNumber(selected.invoice.number) : ''}-ის სრული თანხის (${selected?.invoice?.amount_gel ?? ''} ₾) რეალურად ჩარიცხვის შემდეგ. ვაკანსია შემდეგ ცალკე ქვეყნდება.`
                  : confirm?.action === 'confirm-refund'
                    ? 'დაადასტურე მხოლოდ უკვე შესრულებული საბანკო დაბრუნება. ღილაკი თანხას არ რიცხავს.'
                    : confirm?.action === 'bulk-selected-publish'
                      ? 'გამოქვეყნდება მხოლოდ მოლოდინში მყოფი მონიშნული ჩანაწერები; ვადაგასული და არასწორი გამოტოვდება. შეტყობინებები არ გაიგზავნება.'
                      : confirm?.action === 'bulk-publish'
                        ? 'გამოქვეყნდება წყაროებიდან შემოტანილი ყველა მოლოდინში მყოფი ვაკანსია, ყველა გვერდიდან და ფილტრის მიუხედავად. დამსაქმებლის განცხადებები ამაში არ შედის; ისინი ცალ-ცალკე დასტურდება. ვადაგასული, არასწორი და გაუქმებული წყაროს ჩანაწერები გამოტოვდება. შეტყობინებები არ გაიგზავნება.'
                        : confirm?.action === 'publish'
                          ? selected?.status === 'published'
                            ? 'ახალი ტექსტი საიტზე ძველს ჩაანაცვლებს. წერილი არ გაიგზავნება.'
                          : submission && !selected?.is_test
                            ? 'ვაკანსია საიტზე გამოჩნდება და დამსაქმებლისთვის შეტყობინება მომზადდება.'
                            : 'ეს რედაქცია საიტზე გამოჩნდება. შეტყობინებები არ გაიგზავნება.'
                          : confirm?.action === 'dismiss-update'
                            ? `შეთავაზებული ცვლილება წაიშლება და საიტზე ახლანდელი ტექსტი დარჩება.${selected?.employer_edit ? ' დამსაქმებელს წერილი არ ეგზავნება.' : ''}`
                          : confirm?.action === 'apply-source'
                            ? 'წყაროს ტექსტი შენახულ რედაქციას ჩაანაცვლებს. საჯარო ვერსია უცვლელი დარჩება.'
                            : confirm?.action === 'merge'
                              ? 'არჩეული ვაკანსიის რედაქცია დარჩება, ამ ჩანაწერის წყაროები კი მას მიემატება.'
                              : confirm?.action === 'resume-automation'
                                ? 'წყაროს ბოლო შემოწმებული ვერსია ჩაანაცვლებს შენს რედაქციას და შემდგომ ცვლილებებსაც ავტომატურად გამოაქვეყნებს. ვადაგასული ან მოხსნილი ჩანაწერი არქივში გადავა.'
                                : 'ჩანაწერი საჯარო სიაში აღარ გამოჩნდება. აღდგენა ადმინიდან შეგიძლია.'}
            </DialogDescription>
          </DialogHeader>
          <div className="confirm-actions">
            <button
              className="ds-btn ds-btn--secondary"
              disabled={busy}
              onClick={() => setConfirm(null)}
            >
              გაუქმება
            </button>
            <button
              className={`ds-btn ds-btn--primary${/archive|reject|merge/.test(confirm?.action ?? '') ? ' admin-danger-btn' : ''}`}
              disabled={busy}
              onClick={() =>
                confirm &&
                (confirm.action === 'pause-all-sources'
                  ? void sourceAction(
                      { id: 'all' },
                      { action: 'configure', autoEnabled: false },
                    ).finally(() => setConfirm(null))
                  : confirm.action === 'bulk-publish'
                    ? void publishAll()
                    : confirm.action.startsWith('bulk-selected-')
                      ? void bulkSelected(
                          confirm.action.slice('bulk-selected-'.length) as
                            | 'publish'
                            | 'archive'
                            | 'reject',
                        )
                      : void act(confirm.action, {
                          itemId: confirm.itemId,
                          targetId: confirm.targetId,
                        }))
              }
            >
              დადასტურება
            </button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!approving}
        onOpenChange={(open) => {
          if (!open && !busy) setApproving(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>გამოვაქვეყნოთ ვაკანსია?</DialogTitle>
            <DialogDescription>
              {approving &&
                `„${approving.draft.title}“ (${approving.draft.company}) საიტზე გამოჩნდება. განთავსება: ${placementLabels[defaultPlacement(approving)]}.${approving.is_test ? '' : ' დამსაქმებელს წერილი გაეგზავნება.'}`}
            </DialogDescription>
          </DialogHeader>
          <div className="confirm-actions">
            <button
              className="ds-btn ds-btn--secondary"
              disabled={busy}
              onClick={() => setApproving(null)}
            >
              გაუქმება
            </button>
            <button
              className="ds-btn ds-btn--primary"
              disabled={busy}
              onClick={() => approving && void approveRow(approving)}
            >
              გამოქვეყნება
            </button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!leaving}
        onOpenChange={(open) => {
          if (!open) setLeaving(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>შეუნახავი ცვლილებებია</DialogTitle>
            <DialogDescription>
              თუ ახლა გახვალ, ამ ვაკანსიაში შეტანილი ცვლილებები დაიკარგება.
            </DialogDescription>
          </DialogHeader>
          <div className="confirm-actions">
            <button
              className="ds-btn ds-btn--secondary"
              onClick={() => setLeaving(null)}
            >
              რედაქტირების გაგრძელება
            </button>
            <button
              className="ds-btn ds-btn--primary admin-danger-btn"
              onClick={() => {
                leaving?.();
                setLeaving(null);
              }}
            >
              ცვლილებების გარეშე გასვლა
            </button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!removing}
        onOpenChange={(open) => {
          if (!open && !busy) setRemoving(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>ვაკანსია საიტიდან წავშალოთ?</DialogTitle>
            <DialogDescription>
              „{removing?.draft.title}“{removing?.draft.company ? ` (${removing.draft.company})` : ''} საიტზე
              აღარ გამოჩნდება და წყაროდან ხელახლა აღარ შემოვა. ჩანაწერი არქივში
              გადავა, საიდანაც საჭიროების შემთხვევაში აღდგება.
            </DialogDescription>
          </DialogHeader>
          <div className="confirm-actions">
            <button
              className="ds-btn ds-btn--secondary"
              disabled={busy}
              onClick={() => setRemoving(null)}
            >
              გაუქმება
            </button>
            <button
              className="ds-btn ds-btn--primary admin-danger-btn"
              disabled={busy}
              onClick={() => removing && void removeRow(removing)}
            >
              წაშლა
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
