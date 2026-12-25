'use client';
import './overview.css';
import { SkeletonNumber, SkeletonRows } from '../skeleton';
import { adminFetch } from '@/lib/admin-request';
import { useUrlState, writeUrl } from './url-state';
import { MeasureChart } from './measure-chart';
import { QuickModeration } from './reject-menu';
import type { RejectionReason } from '@/lib/job-rejection';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Ban,
  TrendingDown,
  Check,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Clock3,
  Flag,
  Inbox,
  ListChecks,
  Mail,
  Pause,
  Phone,
  RefreshCw,
  RotateCcw,
  Timer,
  Terminal,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { placementLabels } from '@/lib/placement';
import { attentionList, whenText, type Attention } from '@/lib/admin-attention';
import {
  bucketLabel,
  changeOf,
  mergeSeries,
  rangeLabel,
  type Change,
} from '@/lib/admin-home';
import { companyInitials } from '../company-logo';
import { isLocalLogoUrl } from '@/lib/vacancy-media';
import { listingSourceNames, type Source } from '@/lib/types';
import type {
  AdminOverview,
  HomeSubmission,
  OverviewPeriod,
} from '@/lib/server/admin-overview';
import type { AnalyticsSummary, Ranked } from '@/lib/server/analytics';

const periods: [OverviewPeriod, string][] = [
  [1, 'დღეს'],
  [7, '7 დღე'],
  [30, '30 დღე'],
];
const whole = new Intl.NumberFormat('ka-GE');
type Rejection = { reason: RejectionReason; note: string };
const hours = (value: string | null, now: number) =>
  value ? (now - Date.parse(value)) / 3600000 : Infinity;

type Item = {
  id: string;
  tone: 'crit' | 'warn';
  icon: LucideIcon;
  title: string;
  detail?: string;
  action?: {
    label: string;
    run: () => void;
    primary?: boolean;
    /** Only a meaningful mark: the action re-runs or retries something. */
    icon?: LucideIcon;
  };
};

/* The findings, grouped so seven stopped scrapers read as one problem with one button, and the
   queue that means money and a client — an employer waiting for approval — comes first. */
export function attentionItems({
  sources,
  now,
  waiting,
  reports,
  removals = 0,
  review = 0,
  go,
  onAct,
  onReview,
}: {
  sources: Source[];
  now: number;
  waiting: number;
  reports: number;
  removals?: number;
  review?: number;
  go: (tab: string) => void;
  onAct: (source: string, body: Record<string, unknown>) => void;
  onReview: (source: string) => void;
}) {
  const found = now ? attentionList(sources, now) : [];
  const items: Item[] = [];
  if (waiting)
    items.push({
      id: 'submissions',
      tone: 'crit',
      icon: Inbox,
      title: `${waiting} განცხადება ელოდება დადასტურებას`,
      action: {
        label: waiting > 1 ? 'ყველას ნახვა' : 'განხილვა',
        run: () => go('submissions'),
        primary: true,
      },
    });
  const name = (a: Attention) => a.title.split(' — ')[0];
  const stopped = found.filter(
    (a) => a.severity === 'stopped' && a.action?.kind === 'run',
  );
  if (stopped.length)
    items.push({
      id: 'stopped',
      tone: 'crit',
      icon: CircleAlert,
      title:
        stopped.length === 1
          ? stopped[0].title
          : `${stopped.length} წყარო გაჩერდა`,
      detail:
        stopped.length === 1 ? stopped[0].detail : stopped.map(name).join(', '),
      action: {
        label: stopped.length === 1 ? 'შემოწმება' : 'ყველას შემოწმება',
        icon: RefreshCw,
        run: () =>
          stopped.length === 1
            ? onAct(stopped[0].action!.source, { action: 'run' })
            : onAct('all', { action: 'run' }),
      },
    });
  for (const a of found.filter((a) => a.severity === 'stopped' && !a.action))
    items.push({
      id: a.id,
      tone: 'crit',
      icon: Terminal,
      title: a.title,
      detail: 'ეს წყარო ოფისის Mac-იდან იკრიფება: შეამოწმე, რომ ჩართულია.',
    });
  for (const a of found.filter((a) => a.severity === 'stuck'))
    items.push({
      id: a.id,
      tone: 'warn',
      icon: Clock3,
      title: a.title,
      detail: a.detail,
      action: {
        label: 'ხელახლა',
        icon: RotateCcw,
        run: () => onAct(a.action!.source, { action: 'retry' }),
      },
    });
  for (const a of found.filter((a) => a.severity === 'tired'))
    items.push({
      id: a.id,
      tone: 'warn',
      icon: Pause,
      title: a.title,
      detail: a.detail,
      action: {
        label: 'ინტერვალის გაზრდა',
        icon: Timer,
        run: () => {
          const current =
            sources.find((s) => s.id === a.action!.source)?.interval_minutes ||
            180;
          onAct(a.action!.source, {
            action: 'configure',
            intervalMinutes: Math.min(1440, current * 2),
          });
        },
      },
    });
  /* Several quiet sources are one thing to look at, not a row each. */
  const slow = found.filter((a) => a.severity === 'slow');
  if (slow.length)
    items.push({
      id: 'slow',
      tone: 'warn',
      icon: TrendingDown,
      title:
        slow.length === 1
          ? slow[0].title
          : `${slow.length} წყაროდან ვაკანსიები შემცირდა`,
      detail:
        slow.length === 1
          ? slow[0].detail
          : `${slow.map(name).join(', ')}: ბოლო 24 საათში ჩვეულებრივზე ბევრად ნაკლები შემოვიდა.`,
      action: { label: 'წყაროების ნახვა', run: () => go('sources') },
    });
  if (reports)
    items.push({
      id: 'reports',
      tone: 'warn',
      icon: Flag,
      title: `${reports} შეტყობინება ვაკანსიის პრობლემაზე`,
      action: { label: 'განხილვა', run: () => go('reports') },
    });
  if (removals)
    items.push({
      id: 'removals',
      tone: 'warn',
      icon: Ban,
      title: `${removals} მოთხოვნა ვაკანსიების ამოღებაზე`,
      action: { label: 'განხილვა', run: () => go('removals') },
    });
  if (review)
    items.push({
      id: 'review',
      tone: 'warn',
      icon: ListChecks,
      title: `${whole.format(review)} შემოტანილი ვაკანსია შესამოწმებელია`,
      detail: 'ავტომატურად ვერ გამოქვეყნდა.',
      action: { label: 'შემოწმება', run: () => go('vacancies') },
    });
  // The total above already covers these; by source they are named only when there is no total.
  for (const a of review
    ? []
    : found.filter((a) => a.action?.kind === 'review'))
    items.push({
      id: a.id,
      tone: 'warn',
      icon: CircleAlert,
      title: a.title,
      detail: a.detail,
      action: { label: 'შემოწმება', run: () => onReview(a.action!.source) },
    });
  return { items };
}

/* The five numbers the page opens on, each with a colour of its own, as a search report shows
   them: a number is switched on to draw its curve, and several can be read together. The
   colours follow the measure everywhere on the page and were checked in every pairing for
   colour-blind separation, on the light and the dark surface; no green or yellow among them. */
const measures = [
  { key: 'view', name: 'ვაკანსიის ნახვა', tab: 'analytics', color: 1 },
  {
    key: 'contact',
    name: 'კონტაქტი დამსაქმებელთან',
    tab: 'analytics',
    color: 2,
  },
  { key: 'imported', name: 'ახალი ვაკანსიები', tab: 'runs', color: 3 },
  {
    key: 'submissions',
    name: 'დამსაქმებლების განცხადებები',
    tab: 'submissions',
    color: 4,
  },
  { key: 'revenue', name: 'შემოსავალი', tab: 'billing', color: 5 },
] as const;
type Measure = (typeof measures)[number];
type MeasureKey = Measure['key'];
const amount = (key: MeasureKey, value: number) =>
  key === 'revenue' ? `${whole.format(value)} ₾` : whole.format(value);

/* A number arriving counts up to its value once; someone who asked for less motion, or a tab
   nobody is looking at, gets the value at once. */
function useCount(target: number | undefined) {
  const [shown, setShown] = useState<number>();
  const last = useRef(0);
  useEffect(() => {
    if (target === undefined) return;
    const from = last.current;
    const still =
      document.hidden ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const started = performance.now();
    let frame = 0;
    const step = (time: number) => {
      const progress = still ? 1 : Math.min(1, (time - started) / 650);
      setShown(Math.round(from + (target - from) * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    last.current = target;
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return target === undefined ? undefined : (shown ?? 0);
}

function Trend({ change }: { change: Change }) {
  return (
    <span className="home-trend" data-direction={change.direction}>
      {change.direction === 'up' && (
        <ArrowUpRight size={14} aria-hidden="true" />
      )}
      {change.direction === 'down' && (
        <ArrowDownRight size={14} aria-hidden="true" />
      )}
      <span className="sr-only">
        {change.direction === 'up'
          ? 'ზრდა'
          : change.direction === 'down'
            ? 'კლება'
            : ''}
      </span>
      {change.text}
    </span>
  );
}

function Kpi({
  measure,
  value,
  change,
  note,
  on,
  onToggle,
}: {
  measure: Measure;
  value: number | undefined;
  change: Change | null;
  note: string;
  on: boolean;
  onToggle: () => void;
}) {
  const shown = useCount(value);
  return (
    <button
      type="button"
      aria-pressed={on}
      className="home-kpi"
      data-color={measure.color}
      onClick={onToggle}
    >
      <span className="home-kpi-name">
        <i aria-hidden="true">{on && <Check size={12} strokeWidth={3} />}</i>
        {measure.name}
      </span>
      <strong>
        {shown === undefined ? <SkeletonNumber /> : amount(measure.key, shown)}
      </strong>
      <span className="home-kpi-note">
        {change && <Trend change={change} />}
        <span>{note}</span>
      </span>
    </button>
  );
}

const statusText = (job: HomeSubmission) =>
  job.edited
    ? 'ცვლილება ელოდება'
    : job.status === 'pending'
      ? 'ელოდება დადასტურებას'
      : job.status === 'published'
        ? 'საიტზეა'
        : job.status === 'rejected'
          ? 'უარყოფილია'
          : 'არქივშია';

/* Who sent what. A row opens the vacancy for a decision; the sender's phone and address are
   their own links, so calling back takes one press. */
function Submissions({
  jobs,
  waiting,
  now,
  busy,
  onOpen,
  onAll,
  onPublish,
  onReject,
}: {
  jobs: HomeSubmission[] | undefined;
  waiting: number;
  now: number;
  busy: boolean;
  onOpen: (id: string) => void;
  onAll: () => void;
  onPublish: (id: string) => void;
  onReject: (id: string, value: Rejection) => Promise<void>;
}) {
  return (
    <section className="home-card home-subs">
      <header>
        <h2>
          დამსაქმებლების განცხადებები
          {waiting > 0 && (
            <small className="home-waits">
              <i aria-hidden="true" />
              ელოდება {whole.format(waiting)}
            </small>
          )}
        </h2>
        <button
          type="button"
          className={`ds-btn ds-btn--sm ${waiting ? 'ds-btn--primary' : 'ds-btn--ghost'}`}
          onClick={onAll}
        >
          ყველას ნახვა
        </button>
      </header>
      {!jobs ? (
        <div className="home-empty">
          <SkeletonRows rows={4} />
        </div>
      ) : !jobs.length ? (
        <p className="home-empty">
          <Inbox size={20} aria-hidden="true" />
          ჯერ არცერთ დამსაქმებელს არ გამოუგზავნია ვაკანსია.
        </p>
      ) : (
        <ul className="ds-appear-list">
          {jobs.map((job) => {
            const named = job.sender || job.company;
            return (
              <li key={job.id} data-waits={job.waits || undefined}>
                <button
                  type="button"
                  className="home-sub"
                  onClick={() => onOpen(job.id)}
                >
                  <span className="home-avatar" aria-hidden="true">
                    {isLocalLogoUrl(job.logo) ? (
                      // oxlint-disable-next-line next/no-img-element -- a 40px mark from our own store; the optimiser would only add a request.
                      <img src={job.logo} alt="" loading="lazy" />
                    ) : (
                      companyInitials(job.company || job.title)
                    )}
                  </span>
                  <span className="home-sub-text">
                    <b>{job.title || 'უსათაურო ვაკანსია'}</b>
                    <small>
                      {[
                        job.company,
                        job.placement && placementLabels[job.placement],
                        job.invoice === 'pending' && 'ინვოისი გადასახდელია',
                        job.invoice === 'paid' && 'გადახდილია',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                  <span className="home-sub-state">
                    <b>{statusText(job)}</b>
                    <small>{whenText(hours(job.since, now))}</small>
                  </span>
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
                <p className="home-from">
                  <UserRound size={14} aria-hidden="true" />
                  <span>
                    {job.sender ||
                      (job.registered
                        ? 'კომპანიის ანგარიშიდან'
                        : 'ფორმით, ანგარიშის გარეშე')}
                  </span>
                  {job.phone && (
                    <a href={`tel:${job.phone.replace(/[^\d+]/g, '')}`}>
                      <Phone size={14} aria-hidden="true" />
                      <span className="sr-only">დარეკვა {named}-თან: </span>
                      {job.phone}
                    </a>
                  )}
                  {job.email && (
                    <a href={`mailto:${job.email}`}>
                      <Mail size={14} aria-hidden="true" />
                      {job.email}
                    </a>
                  )}
                </p>
                {/* A new vacancy is decided here; an edit of a live one is read first, so it
                    keeps only its row, which opens the comparison. */}
                {!!job.waits && !job.edited && (
                  <QuickModeration
                    disabled={busy}
                    onPublish={() => onPublish(job.id)}
                    onReject={(value) => onReject(job.id, value)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

type BarRow = { key: string; label: string; href?: string; value: number };
/* A short ranked list: the bar ranks a row before its number is read. */
function Bars({
  rows,
  unit,
  color,
}: {
  rows: BarRow[];
  unit: string;
  color?: number;
}) {
  const highest = Math.max(1, ...rows.map((row) => row.value));
  return (
    <ol className="home-bars" data-color={color}>
      {rows.map((row, index) => (
        <li key={row.key}>
          {row.href ? (
            <a
              href={row.href}
              target="_blank"
              rel="noreferrer"
              title={row.label}
            >
              {row.label}
            </a>
          ) : (
            <span title={row.label}>{row.label}</span>
          )}
          <b>
            {whole.format(row.value)}
            <span className="sr-only"> {unit}</span>
          </b>
          <i
            aria-hidden="true"
            style={{
              width: `${row.value ? Math.max(2, (row.value / highest) * 100) : 0}%`,
              animationDelay: `${index * 50}ms`,
            }}
          />
        </li>
      ))}
    </ol>
  );
}

const uuidPattern = /[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}/gi;
const vacancyLabel = (row: Ranked) => {
  const clean = (text = '') =>
    text.replace(uuidPattern, '').replace(/\s+/g, ' ').trim();
  const title = clean(row.title);
  const company = clean(row.company);
  return title
    ? `${title}${company ? ` · ${company}` : ''}`
    : 'წაშლილი ვაკანსია';
};

export function OverviewPanel({
  sources,
  now,
  busy,
  counts,
  go,
  onAct,
  onReview,
  onOpenJob,
  onPublishJob,
  onRejectJob,
}: {
  sources: Source[];
  now: number;
  busy: boolean;
  counts: Record<string, number>;
  go: (tab: string) => void;
  onAct: (source: string, body: Record<string, unknown>) => void;
  onReview: (source: string) => void;
  onOpenJob: (id: string) => void;
  /** Opens the publish confirmation for a waiting vacancy. */
  onPublishJob: (id: string) => void;
  onRejectJob: (id: string, value: Rejection) => Promise<void>;
}) {
  const [asked, ask] = useUrlState('days', '1', ['1', '7', '30']);
  const days = Number(asked) as OverviewPeriod;
  /* Which curves are on, kept in the address so a refresh keeps them; one is always on. */
  const params = useSearchParams();
  const [chosen, setChosen] = useState<MeasureKey[]>(() => {
    const asked = (params.get('show') ?? '').split(',');
    const known = measures
      .map((m) => m.key)
      .filter((key) => asked.includes(key));
    return known.length ? known : ['view'];
  });
  const toggle = (key: MeasureKey) => {
    const next = chosen.includes(key)
      ? chosen.filter((item) => item !== key)
      : measures
          .map((m) => m.key)
          .filter((k) => k === key || chosen.includes(k));
    if (!next.length) return;
    setChosen(next);
    writeUrl({ show: next.join(',') === 'view' ? null : next.join(',') });
  };
  const [round, setRound] = useState(0);
  const [data, setData] = useState<AdminOverview | null>(null);
  const [activity, setActivity] = useState<{
    days: OverviewPeriod;
    data: AnalyticsSummary;
  } | null>(null);
  const [error, setError] = useState('');
  // The queue and the money follow every refresh of the panel.
  useEffect(() => {
    const controller = new AbortController();
    void adminFetch<AdminOverview>(`/api/admin/overview?days=${days}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((body) => {
        setData(body);
        setError('');
      })
      .catch((e) => {
        if (e.name !== 'AbortError') setError(e.message);
      });
    return () => controller.abort();
  }, [days, now, round]);
  /* The reading report is the heavier one: it is asked for when the period changes or the
     admin presses refresh, not on every tick of the panel. */
  useEffect(() => {
    const controller = new AbortController();
    void adminFetch<AnalyticsSummary>(
      `/api/admin/analytics?${days === 1 ? 'period=today' : `days=${days}`}`,
      { signal: controller.signal },
    )
      .then((body) => setActivity({ days, data: body }))
      .catch(() => {});
    return () => controller.abort();
  }, [days, round]);

  const shown = data?.days === days ? data : null;
  const read = activity?.days === days ? activity.data : null;
  // While a new period loads, the frame keeps the last one, dimmed, instead of jumping.
  const frame = shown ?? data;
  const points = useMemo(
    () => mergeSeries(frame?.series ?? [], read?.activity),
    [frame, read],
  );
  const compared = read?.comparison?.available ? read.comparison : null;
  const totals = read?.totals;
  const contact =
    totals && totals.call + totals.cv + totals.email + totals.apply;
  const values: Record<MeasureKey, number | undefined> = {
    view: totals?.view,
    contact,
    imported: shown?.imported.now,
    submissions: shown?.submissions.now,
    revenue: shown?.revenue.now,
  };
  const press = (m: NonNullable<typeof compared>['current']) =>
    m.call + m.cv + m.email + m.apply;
  const changes: Record<MeasureKey, Change | null> = {
    view: compared && changeOf(compared.current.view, compared.previous.view),
    contact:
      compared && changeOf(press(compared.current), press(compared.previous)),
    imported: shown && changeOf(shown.imported.now, shown.imported.before),
    submissions:
      shown && changeOf(shown.submissions.now, shown.submissions.before),
    revenue: shown && changeOf(shown.revenue.now, shown.revenue.before, '₾'),
  };
  const notes: Record<MeasureKey, string> = {
    view: 'გახსნილი ვაკანსიები',
    contact:
      totals && totals.view
        ? `ნახვების ${Math.round(((contact ?? 0) / totals.view) * 1000) / 10}%`
        : 'ზარი, წერილი, განაცხადი',
    imported: shown
      ? `არქივში ${whole.format(shown.archived.now)}`
      : 'წყაროებიდან',
    submissions: shown?.submissions.waiting
      ? `ელოდება ${whole.format(shown.submissions.waiting)}`
      : 'საიტის ფორმით და ანგარიშით',
    revenue: shown?.revenue.awaiting
      ? `გადასახდელია ${whole.format(shown.revenue.awaiting)} ₾`
      : 'გადახდილი ინვოისები',
  };
  const on = measures.filter((m) => chosen.includes(m.key));

  const { items } = attentionItems({
    sources,
    now,
    waiting: 0,
    reports: counts.reports ?? 0,
    removals: counts.removals ?? 0,
    review: counts.review ?? 0,
    go,
    onAct,
    onReview,
  });
  const late = new Set(
    attentionList(sources, now)
      .filter((a) => a.severity !== 'note')
      .map((a) => a.id.split(':')[0]),
  );
  // Only what is meant to be collecting; the switched-off ones are in the sources section.
  const active = sources
    .filter(
      (s) => s.enabled && !s.retired && (s.auto_enabled || late.has(s.id)),
    )
    .sort(
      (a, b) =>
        Number(late.has(b.id)) - Number(late.has(a.id)) ||
        (b.imported_24h ?? 0) - (a.imported_24h ?? 0),
    );
  const ways: BarRow[] = totals
    ? [
        { key: 'cv', label: 'CV ელფოსტით', value: totals.cv },
        {
          key: 'apply',
          label: 'განაცხადი კომპანიის საიტზე',
          value: totals.apply,
        },
        { key: 'call', label: 'დარეკვა', value: totals.call },
        { key: 'email', label: 'სხვა ელფოსტა', value: totals.email },
        {
          key: 'swipe',
          label: 'Swipe-ით გაგზავნილი CV',
          value: read?.swipe?.sends ?? 0,
        },
      ].sort((a, b) => b.value - a.value)
    : [];
  const viewed: BarRow[] = (read?.views ?? []).slice(0, 5).map((row) => ({
    key: row.value,
    label: vacancyLabel(row),
    href: row.title ? `/vacancies/${row.value}` : undefined,
    value: row.count,
  }));
  const searched: BarRow[] = (read?.searches ?? []).slice(0, 5).map((row) => ({
    key: row.value,
    label: row.value,
    value: row.count,
  }));
  const details: [string, string, BarRow[], string, string, number?][] = [
    [
      'როგორ დაუკავშირდნენ დამსაქმებელს',
      'ღილაკზე დაჭერები ვაკანსიის გვერდზე.',
      ways.some((row) => row.value) ? ways : [],
      'ჯერ',
      'ამ პერიოდში არავის დაუჭერია.',
      2,
    ],
    [
      'ყველაზე ნანახი ვაკანსიები',
      totals ? `სულ ${whole.format(totals.view)} ნახვა.` : '',
      viewed,
      'ნახვა',
      'ამ პერიოდში ვაკანსია არ გაუხსნიათ.',
      1,
    ],
    [
      'რას ეძებენ',
      totals
        ? `სულ ${whole.format(totals.search)} ძებნა, უშედეგო ${whole.format(totals.search_empty)}.`
        : '',
      searched,
      'ძებნა',
      'ამ პერიოდში სიტყვით არ უძებნიათ.',
    ],
  ];

  return (
    <div className="home measure-colors" aria-busy={!shown || undefined}>
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}

      <div className="home-bar">
        <fieldset className="home-periods" aria-label="პერიოდი">
          {periods.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={days === value}
              onClick={() => ask(String(value) as '1' | '7' | '30')}
            >
              {label}
            </button>
          ))}
        </fieldset>
        <p>
          {frame
            ? `${rangeLabel(frame.from, frame.to, frame.unit)} · თბილისის დრო · შედარება წინა ${days === 1 ? 'დღის იმავე დროსთან' : `${days} დღესთან`}`
            : '\u00a0'}
        </p>
        <button
          type="button"
          className="ds-btn ds-btn--secondary ds-btn--sm"
          disabled={!shown}
          onClick={() => setRound((value) => value + 1)}
        >
          <RefreshCw size={16} aria-hidden="true" />
          განახლება
        </button>
      </div>

      <section
        className="home-card home-stats"
        data-stale={!shown || undefined}
      >
        <fieldset
          className="home-kpis"
          aria-label="გრაფიკზე ნაჩვენები მაჩვენებლები"
        >
          {measures.map((m) => (
            <Kpi
              key={m.key}
              measure={m}
              value={values[m.key]}
              change={changes[m.key]}
              note={notes[m.key]}
              on={chosen.includes(m.key)}
              onToggle={() => toggle(m.key)}
            />
          ))}
        </fieldset>
        <div id="home-chart">
          {frame ? (
            <MeasureChart
              points={points}
              shown={on}
              label={(bucket) => bucketLabel(bucket, frame.unit)}
              format={amount}
              wide={frame.unit === 'hour' ? 7 : 6}
              from={frame.unit === 'hour' ? '-დან' : ''}
            />
          ) : (
            <div className="home-chart home-chart-wait">
              <SkeletonRows rows={1} block label="გრაფიკი იტვირთება" />
            </div>
          )}
          <button
            type="button"
            className="ds-btn ds-btn--ghost ds-btn--sm home-more"
            onClick={() => go(on[0].tab)}
          >
            დაწვრილებით
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      </section>

      <Submissions
        jobs={data?.recent}
        waiting={counts.submissions ?? 0}
        now={now}
        busy={busy}
        onOpen={onOpenJob}
        onAll={() => go('submissions')}
        onPublish={onPublishJob}
        onReject={async (id, value) => {
          await onRejectJob(id, value);
          setRound((value_) => value_ + 1);
        }}
      />

      <div className="home-side">
        <section className="home-card home-todo" id="overview-attention">
          <header>
            <h2>გასაკეთებელი</h2>
          </header>
          {!now ? (
            <div className="home-empty">
              <SkeletonRows rows={3} />
            </div>
          ) : !items.length ? (
            <p className="home-empty">
              <CircleCheck size={20} aria-hidden="true" />
              სხვა არაფერი გელოდება.
            </p>
          ) : (
            <ul className="ds-appear-list">
              {items.map((item) => (
                <li key={item.id} data-tone={item.tone}>
                  <item.icon size={18} aria-hidden="true" />
                  <div className="home-todo-text">
                    <b>{item.title}</b>
                    {item.detail && <p>{item.detail}</p>}
                  </div>
                  {item.action && (
                    <button
                      type="button"
                      className="ds-btn ds-btn--secondary ds-btn--sm"
                      disabled={busy}
                      onClick={item.action.run}
                    >
                      {item.action.icon && (
                        <item.action.icon size={16} aria-hidden="true" />
                      )}
                      {item.action.label}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="home-card">
          <header>
            <h2>
              წყაროები <small>ბოლო 24 საათი</small>
            </h2>
            <button
              type="button"
              className="ds-btn ds-btn--ghost ds-btn--sm"
              onClick={() => go('sources')}
            >
              ყველას ნახვა
            </button>
          </header>
          {!now ? (
            <div className="home-empty">
              <SkeletonRows rows={3} />
            </div>
          ) : !active.length ? (
            <p className="home-empty">ავტომატური წყარო ჩართული არ არის.</p>
          ) : (
            <ul className="home-sources">
              {active.map((s) => (
                <li key={s.id} data-late={late.has(s.id) || undefined}>
                  <span>
                    {listingSourceNames[
                      s.id as keyof typeof listingSourceNames
                    ] || s.name}
                  </span>
                  <small>{whenText(hours(s.last_success_at, now))}</small>
                  <b title="ახალი ვაკანსია 24 საათში">
                    +{whole.format(s.imported_24h ?? 0)}
                  </b>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="home-details" data-stale={!read || undefined}>
        {details.map(([title, hint, rows, unit, empty, color]) => (
          <section className="home-card" key={title}>
            <header>
              <h2>{title}</h2>
            </header>
            {!read && !activity ? (
              <div className="home-empty">
                <SkeletonRows rows={3} />
              </div>
            ) : rows.length ? (
              <>
                <Bars rows={rows} unit={unit} color={color} />
                {hint && <p className="home-hint">{hint}</p>}
              </>
            ) : (
              <p className="home-empty">{empty}</p>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
