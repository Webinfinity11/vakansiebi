'use client';
import { SkeletonRows } from '../skeleton';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { ChevronDown } from 'lucide-react';
import './analytics.css';
import { adminFetch } from '@/lib/admin-request';
import { useUrlState } from './url-state';
import { SwipeAnalytics } from './swipe-analytics';
import {
  buildFunnel,
  resumeLadder,
  resumeLabels,
} from '@/lib/analytics-funnel';
import { groupActions } from '@/lib/analytics-actions';
import {
  comparisonIndicator,
  type ComparisonMetrics,
} from '@/lib/analytics-comparison';
import type { AnalyticsPart } from '@/lib/admin-navigation';
import type {
  ActivityPoint,
  AnalyticsSummary,
  Ranked,
} from '@/lib/server/analytics';

const windows = [
  { period: 'today', label: 'დღეს' },
  { period: 'yesterday', label: 'გუშინ' },
  { period: 7, label: '7 დღე' },
  { period: 30, label: '30 დღე' },
  { period: 90, label: '90 დღე' },
  { period: 365, label: '365 დღე' },
] as const;
type Window = (typeof windows)[number]['period'];

/* Three hues in the documented order, validated against this panel's white
   surface: worst adjacent CVD ΔE 9.2, normal-vision ΔE 27.6. The chart draws one
   of them at a time, named by the selected tab, so identity is never colour
   alone; each keeps its hue whichever tab is open. */
/* One curve at a time, always in the brand blue; the readout greys the others. */
const measures = [
  { key: 'view', name: 'ვაკანსიის ნახვა', short: 'ნახვა' },
  { key: 'call', name: 'დარეკვა', short: 'ზარი' },
  { key: 'mail', name: 'ელფოსტაზე დაჭერა', short: 'ელფოსტა' },
  { key: 'apply', name: 'განაცხადი კომპანიის საიტზე', short: 'საიტზე' },
  { key: 'outbound', name: 'წყაროს საიტზე გადასვლა', short: 'წყარო' },
  { key: 'search', name: 'სიტყვით ძებნა', short: 'ძებნა' },
] as const;
const curve = 'var(--ds-accent)';
type Measure = (typeof measures)[number];

const filterNames: Record<string, string> = {
  query: 'საძიებო სიტყვა',
  city: 'ქალაქი',
  category: 'მიმართულება',
  subcategory: 'ქვემიმართულება',
  source: 'წყარო',
  paid: 'ხელფასი მითითებულია',
  remote: 'დისტანციური',
  sort: 'დალაგება',
  salaryPeriod: 'ანაზღაურების პერიოდი',
  salaryFrom: 'მინიმალური ხელფასი',
  salaryTo: 'მაქსიმალური ხელფასი',
  employment: 'განაკვეთი',
  entryLevel: 'გამოცდილების გარეშე',
  deep: 'აღწერაშიც ძებნა',
  postedWithin: 'გამოქვეყნების თარიღი',
};
const whole = new Intl.NumberFormat('ka-GE');
const share = (part: number, whole_: number) =>
  whole_ > 0 ? `${Math.round((part / whole_) * 1000) / 10}%` : '—';
const months = 'იან,თებ,მარ,აპრ,მაი,ივნ,ივლ,აგვ,სექ,ოქტ,ნოე,დეკ'.split(',');
/** A bucket as a person reads it: an hour inside a day, a date across days. */
function bucketLabel(bucket: string, unit: AnalyticsSummary['unit']) {
  const [date, time] = bucket.split('T');
  const [, month, day] = date.split('-');
  const short = `${Number(day)} ${months[Number(month) - 1]}`;
  return unit === 'hour' ? time : short;
}
function rangeLabel(summary: AnalyticsSummary) {
  if (!summary.from || !summary.to) return '';
  const crossesYear = summary.from.slice(0, 4) !== summary.to.slice(0, 4);
  const day = (bucket: string) =>
    `${bucketLabel(bucket, 'day')}${crossesYear ? ` ${bucket.slice(0, 4)}` : ''}`;
  const hour = (bucket: string) => bucket.split('T')[1];
  return summary.unit === 'hour'
    ? `${day(summary.from)} ${hour(summary.from)} — ${day(summary.to)} ${hour(summary.to)}`
    : `${day(summary.from)} — ${day(summary.to)}, ${hour(summary.to)}-მდე`;
}

/* A vacancy is stored by id; a title that carries that id (an imported title, a test
   row) reads as noise, so the id is taken out, and a row with nothing left is named by
   the first characters of its id instead of the whole of it. */
const uuidPattern = /[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}/gi;
const withoutIds = (text?: string) =>
  (text ?? '').replace(uuidPattern, '').replace(/\s+/g, ' ').trim();
function vacancyName(row: Ranked) {
  return withoutIds(row.title) || `ვაკანსია ${row.value.slice(0, 6)}`;
}

/** Share of the busiest row, 0 to 1. */
const ofHighest = (rows: Ranked[]) => {
  const highest = rows[0]?.count || 1;
  return (count: number) => count / highest;
};

/* Loads only when the tab is opened, so the vacancy list never waits on these counts. */
export function AnalyticsPanel({ part }: { part: AnalyticsPart }) {
  const [asked, ask] = useUrlState(
    'period',
    '7',
    windows.map((w) => String(w.period)),
  );
  const period: Window =
    windows.find((w) => String(w.period) === asked)?.period ?? 7;
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{
    period: Window;
    revision: number;
    data?: AnalyticsSummary;
    error?: string;
  } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const query =
      typeof period === 'number' ? `days=${period}` : `period=${period}`;
    void adminFetch<AnalyticsSummary>(`/api/admin/analytics?${query}`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setState({ period, revision, data });
      })
      .catch((error) => {
        if (error.name !== 'AbortError')
          setState({ period, revision, error: String(error.message || error) });
      });
    return () => controller.abort();
  }, [period, revision]);
  const current =
    state?.period === period && state.revision === revision ? state : null;
  const data = current?.data;
  return (
    <section className="admin-analytics">
      <div className="admin-analytics-bar">
        <fieldset className="admin-chips admin-chips--scroll">
          <legend className="sr-only">პერიოდი</legend>
          {windows.map((w) => (
            <button
              key={w.period}
              type="button"
              className="ds-chip"
              aria-pressed={period === w.period}
              onClick={() => ask(String(w.period))}
            >
              {w.label}
            </button>
          ))}
        </fieldset>
        <button
          type="button"
          className="ds-btn ds-btn--secondary ds-btn--sm"
          disabled={!current}
          onClick={() => setRevision((value) => value + 1)}
        >
          {current?.error ? 'ხელახლა ცდა' : 'განახლება'}
        </button>
        {data && (
          <p className="admin-analytics-range">
            {rangeLabel(data)} · თბილისის დრო
          </p>
        )}
      </div>
      {!current ? (
        <SkeletonRows rows={3} block label="ანალიტიკა იტვირთება" />
      ) : current.error ? (
        <p role="alert" className="admin-error">
          {current.error}
        </p>
      ) : (
        <Report data={data!} group={part} />
      )}
      <details className="aa-diag">
        <summary>როგორ ითვლება მონაცემები</summary>
        <p className="aa-hint">
          ნახვები, ძებნები და ღილაკზე დაჭერები მოქმედებების რაოდენობაა და არა
          უნიკალური ადამიანების. საკონტაქტო ღილაკზე დაჭერა გაგზავნილ განაცხადს
          არ ნიშნავს. ფორმის ნაბიჯები დამოუკიდებლად ითვლება; მათ შორის სხვაობა
          მომხმარებლების დაკარგვას არ ზომავს.
        </p>
        <p className="aa-hint">
          პერიოდები თბილისის კალენდარული დღეებით ითვლება, დღევანდელი დღის
          ჩათვლით. მიმდინარე დღე ჯერ არასრულია. ძებნა ითვლება შეყვანილი სიტყვით;
          მხოლოდ ფილტრით ძებნა აქ არ შედის. ძველ პერიოდებში ტრეკინგის დაწყებამდე
          ნულოვანი დღეები ტრაფიკის არქონას არ ადასტურებს.
        </p>
      </details>
    </section>
  );
}

type Section = {
  title: string;
  group: AnalyticsPart;
  empty?: string;
  node?: ReactNode;
  wide?: boolean;
};

function Report({
  data,
  group,
}: {
  data: AnalyticsSummary;
  group: AnalyticsPart;
}) {
  const totals = data.totals;
  const vacancyRows = (rows: Ranked[]): Row[] => {
    const bar = ofHighest(rows);
    return rows.map((row) => {
      const name = row.title ? vacancyName(row) : '';
      const company = withoutIds(row.company);
      return {
        key: row.value,
        title: name ? `${name}${company ? ` — ${company}` : ''}` : undefined,
        label: name ? (
          <a href={`/vacancies/${row.value}`} target="_blank" rel="noreferrer">
            {name}
            {company && <span className="aa-muted"> · {company}</span>}
          </a>
        ) : (
          <span className="aa-muted">წაშლილი ვაკანსია</span>
        ),
        bar: bar(row.count),
        value: whole.format(row.count),
      };
    });
  };
  const plainRows = (
    rows: Ranked[],
    name = (value: string) => value,
  ): Row[] => {
    const bar = ofHighest(rows);
    return rows.map((row) => ({
      key: row.value,
      label: name(row.value),
      title: name(row.value),
      bar: bar(row.count),
      value: whole.format(row.count),
    }));
  };
  const resume = buildFunnel(data.resume, resumeLadder, resumeLabels);
  /* A funnel whose every step is zero, with nothing else to tell, is one line in the
     quiet list rather than a card of empty bars. */
  const told = (
    report: ReturnType<typeof buildFunnel>,
    rows: Ranked[],
    extra: (value: string) => boolean,
  ) =>
    report.steps.some((step) => step.count > 0) ||
    report.left.length > 0 ||
    report.refused.length > 0 ||
    rows.some((row) => extra(row.value));
  const resumeTold = told(
    resume,
    data.resume,
    (value) =>
      /^(template_|style_|photo_|language_)/.test(value) ||
      value === 'preview' ||
      value === 'cleared',
  );
  const sections: Section[] = [
    {
      title: 'Swipe-ით გაგზავნილი რეზიუმეები',
      group: 'cv',
      wide: true,
      node: data.swipe && <SwipeAnalytics summary={data.swipe} />,
    },
    {
      title: 'უშედეგო ძებნები',
      group: 'search',
      empty: 'არ დაფიქსირებულა',
      node: data.searchPerformance.some((row) => row.empty > 0) && (
        <Card
          title="უშედეგო ძებნები"
          hint="ჯერ ჩანს სიტყვები, რომლებიც ფილტრების გარეშეც ვერაფერს პოულობს. „ფილტრით“ ნიშნავს, რომ ასეთი ვაკანსია არსებობს, მაგრამ არჩეულმა ფილტრებმა (ქალაქი, კატეგორია, ანაზღაურება…) გამორიცხა. ეს გარჩევა 11 დეკემბრიდან აღირიცხება."
        >
          <Rows
            unit="უშედეგო ძებნა"
            rows={data.searchPerformance
              .filter((row) => row.empty > 0)
              .map((row) => {
                const whole_ = row.empty <= row.searches;
                return {
                  key: row.value,
                  label: row.value,
                  title: row.value,
                  bar:
                    row.empty /
                    Math.max(
                      1,
                      ...data.searchPerformance.map((item) => item.empty),
                    ),
                  value: whole.format(row.empty),
                  note:
                    (whole_
                      ? `${share(row.empty, row.searches)} · სულ ${whole.format(row.searches)}`
                      : `სულ ${whole.format(row.searches)} · არასრული`) +
                    (row.filtered > 0
                      ? row.filtered === row.empty
                        ? ' · ყველა ფილტრით'
                        : ` · ფილტრით ${whole.format(row.filtered)}`
                      : ''),
                };
              })}
          />
        </Card>
      ),
    },
    {
      title: 'ყველაზე ხშირი ძებნა',
      group: 'search',
      node: data.searches.length > 0 && (
        <Card title="ყველაზე ხშირი ძებნა">
          <Rows rows={plainRows(data.searches)} unit="ძებნა" />
        </Card>
      ),
    },
    {
      title: 'ყველაზე ნანახი ვაკანსიები',
      group: 'vacancies',
      node: data.views.length > 0 && (
        <Card title="ყველაზე ნანახი ვაკანსიები">
          <Rows rows={vacancyRows(data.views)} unit="ნახვა" />
        </Card>
      ),
    },
    {
      title: 'პირველწყაროზე გადასვლები',
      group: 'vacancies',
      node: data.outbound.length > 0 && (
        <Card title="პირველწყაროზე გადასვლები">
          <Rows rows={vacancyRows(data.outbound)} unit="გადასვლა" />
        </Card>
      ),
    },
    {
      title: 'გამოყენებული ფილტრები',
      group: 'search',
      node: data.filters.length > 0 && (
        <Card title="გამოყენებული ფილტრები">
          <Rows
            rows={plainRows(
              data.filters,
              (value) => filterNames[value] || 'სხვა ფილტრი',
            )}
            unit="გამოყენება"
          />
        </Card>
      ),
    },
    {
      title: 'რეზიუმეს შექმნის მოქმედებები',
      group: 'cv',
      wide: true,
      empty: 'კონსტრუქტორი არ გაუხსნიათ',
      node: resumeTold && (
        <Funnel
          title="რეზიუმეს შექმნის მოქმედებები"
          report={resume}
          extras={
            <>
              {data.resumeStorage && (
                <p className="aa-hint">
                  ამ პერიოდში განახლებული რეზიუმეები:{' '}
                  {whole.format(data.resumeStorage.updated)} — ახალი ჩანაწერების
                  ჩათვლით. ბეჭდვის დაჭერა PDF-ის შენახვას არ ადასტურებს.
                </p>
              )}
              <ResumeExtras rows={data.resume} />
            </>
          }
        />
      ),
    },
  ];
  const visible = sections.filter((section) => section.group === group);
  const quiet = visible.filter((section) => !section.node);
  return (
    <>
      {group === 'overview' && <Overview data={data} />}
      {group !== 'overview' && (
        <p className="aa-hint">
          {group === 'search'
            ? 'არჩეულ პერიოდში შეყვანილი საძიებო სიტყვები, უშედეგო ძებნები და ფილტრების გამოყენება.'
            : group === 'vacancies'
              ? 'რომელ ვაკანსიებს ხსნიან ყველაზე ხშირად და რომლიდან გადადიან წყაროს საიტზე. JOBX-ზე განთავსებულის შედეგები ცალკე ჩანართშია.'
              : 'არჩეულ პერიოდში რეზიუმეს შექმნა და Swipe-ით გაგზავნა. გაგზავნები ელფოსტის სერვისის დასტურით ითვლება.'}
        </p>
      )}
      {group === 'search' && (
        <MetricCards
          items={[
            ['სიტყვით ძებნა', totals.search, 'საძიებო სიტყვის შეყვანით'],
            [
              'უშედეგო ძებნა',
              totals.search_empty,
              `ძებნების ${share(totals.search_empty, totals.search)}`,
            ],
            [
              'ფილტრის გამოყენება',
              totals.filter,
              'არჩეული ან შეცვლილი ფილტრები',
            ],
          ]}
        />
      )}
      {group === 'cv' && data.resumeStorage && (
        <>
          <MetricCards
            items={[
              [
                'ახალი რეზიუმე',
                data.resumeStorage.created,
                'ამ პერიოდში შექმნილი, წაშლილის გარეშე',
              ],
              [
                'CV-ის შენახვა',
                data.resume.find((r) => r.value === 'stored')?.count ?? 0,
                'შენახვის ღილაკი, განმეორებითის ჩათვლით',
              ],
              [
                'სულ ბაზაში',
                data.resumeStorage.active,
                'ახლა შენახული რეზიუმეები',
              ],
            ]}
          />
        </>
      )}
      {group === 'vacancies' && (
        <MetricCards
          items={[
            ['ვაკანსიის ნახვა', totals.view, 'გახსნილი ვაკანსიის გვერდები'],
            [
              'წყაროს საიტზე გადასვლა',
              totals.outbound,
              `ნახვების ${share(totals.outbound, totals.view)}`,
            ],
            ['შენახული ვაკანსია', totals.save, 'ვაკანსია შეინახეს'],
          ]}
        />
      )}
      <div
        className={`aa-grid${group === 'overview' ? ' aa-grid--overview' : ''}`}
      >
        {visible.map(
          (section) =>
            section.node && (
              <div
                key={section.title}
                className={`aa-cell${section.wide ? ' aa-cell--wide' : ''}`}
              >
                {section.node}
              </div>
            ),
        )}
      </div>
      {quiet.length > 0 && (
        <p className="aa-quiet-line">
          <span>ამ პერიოდში მონაცემი არ არის:</span>{' '}
          {quiet.map((section, index) => (
            <span key={section.title}>
              {index > 0 && ' · '}
              <b>{section.title}</b>
              {section.empty && ` — ${section.empty}`}
            </span>
          ))}
        </p>
      )}
      {group === 'overview' && <Diagnostics rows={data.actions} />}
    </>
  );
}

function MetricCards({
  items,
}: {
  items: [string, number | undefined, string, ReactNode?][];
}) {
  return (
    <dl className="aa-metrics">
      {items.map(([label, value, note, change]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            {value === undefined ? '—' : whole.format(value)}
            {change && <span>{change}</span>}
            <span>{note}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A change against the previous window; the exact counts are in its tooltip. */
function Change({ current, previous }: { current: number; previous: number }) {
  const indicator = comparisonIndicator(current, previous);
  const detail = `ახლა ${whole.format(current)}, წინა პერიოდში ${whole.format(previous)}`;
  return (
    <b
      className={`ds-badge${indicator.tone === 'neutral' ? '' : ` ds-badge--${indicator.tone}`}`}
      title={detail}
      aria-label={`${indicator.label}. ${detail}`}
    >
      {indicator.label}
    </b>
  );
}

type ChangeKey = keyof ComparisonMetrics | 'mail';
/** The day a window ends on, from its exclusive end. */
function lastDay(end: string) {
  const day = new Date(`${end.slice(0, 10)}T00:00:00Z`);
  if (end.slice(11) === '00:00') day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}
function days(from: string, to: string) {
  const first = bucketLabel(from, 'day');
  const last = bucketLabel(lastDay(to), 'day');
  return first === last ? first : `${first} — ${last}`;
}

/* The headline answers two questions in order: how many read vacancies, and how many called,
   wrote or applied, each way counted on its own. The headline counts are also the switch
   for the chart. */
function Overview({ data }: { data: AnalyticsSummary }) {
  const comparison = data.comparison?.available ? data.comparison : undefined;
  const change = (key: ChangeKey) => {
    if (!comparison) return null;
    const pick = (m: ComparisonMetrics) =>
      key === 'mail' ? m.cv + m.email : m[key];
    return (
      <Change
        current={pick(comparison.current)}
        previous={pick(comparison.previous)}
      />
    );
  };
  const t = data.totals;
  const compared = !comparison
    ? 'შედარება ჯერ მიუწვდომელია: წინა პერიოდის მონაცემი არ არის.'
    : comparison.mode === 'same-time'
      ? 'შედარება: დღეს და გუშინ, ერთსა და იმავე საათამდე.'
      : comparison.mode === 'full-day'
        ? `შედარება: ${days(comparison.from, comparison.to)} და ${days(comparison.previousFrom, comparison.previousTo)}.`
        : `შედარება: ${days(comparison.from, comparison.to)} და წინა ${days(comparison.previousFrom, comparison.previousTo)}. დღევანდელი არასრული დღე არ ითვლება.`;
  const rows = (
    items: [string, number | undefined, ReactNode][],
  ): Row[] => {
    const highest = Math.max(1, ...items.map(([, count]) => count ?? 0));
    return items.map(([label, count, note]) => ({
      key: label,
      label,
      title: label,
      bar: (count ?? 0) / highest,
      value: count === undefined ? '—' : whole.format(count),
      note,
    }));
  };
  return (
    <>
      <Activity data={data} change={change} />
      <p className="aa-hint aa-compare">{compared}</p>
      <div className="aa-grid">
        <div className="aa-cell">
          <Card
            title="როგორ დაუკავშირდნენ დამსაქმებელს"
            hint="ღილაკზე დაჭერები ვაკანსიის გვერდზე; გაგზავნილ წერილს ან ზარს არ ადასტურებს. Swipe — JOBX-იდან გაგზავნილი CV."
          >
            <Rows
              unit="ჯერ"
              limit={8}
              rows={rows([
                ['CV ელფოსტით', t.cv, change('cv')],
                ['განაცხადი კომპანიის საიტზე', t.apply, change('apply')],
                ['დარეკვა', t.call, change('call')],
                ['სხვა ელფოსტა', t.email, change('email')],
                ['Swipe-ით გაგზავნილი CV', data.swipe?.sends, change('sends')],
              ])}
            />
          </Card>
        </div>
        <div className="aa-cell">
          <Card
            title="სხვა შედეგები"
            hint="რა გააკეთეს ვაკანსიის წაკითხვის გარდა."
          >
            <Rows
              unit="ჯერ"
              limit={8}
              rows={rows([
                ['ვაკანსიის შენახვა', t.save, change('save')],
                ['ძებნის შენახვა', t.saved_search, null],
                [
                  'CV-ის შენახვა',
                  data.resume.find((row) => row.value === 'stored')?.count ?? 0,
                  change('resumeStored'),
                ],
                [
                  'ახალი ვაკანსია ფორმით',
                  data.receivedPosts,
                  change('receivedPosts'),
                ],
              ])}
            />
          </Card>
        </div>
      </div>
    </>
  );
}

function Card({
  title,
  hint,
  aside,
  children,
}: {
  title: string;
  hint?: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="aa-card">
      <header>
        <h3>{title}</h3>
        {aside}
      </header>
      {hint && <p className="aa-hint">{hint}</p>}
      {children}
    </section>
  );
}

type Row = {
  key: string;
  label: ReactNode;
  /** The whole label, for a row cut short by the card's width. */
  title?: string;
  /** Length of the bar behind the row, 0 to 1. */
  bar: number;
  value: string;
  note?: ReactNode;
};

/* A ranked list: the bar behind each row ranks it before a number is read. Long
   lists show their top rows and open the rest in place. */
function Rows({
  rows,
  unit,
  limit = 5,
  tone,
}: {
  rows: Row[];
  unit: string;
  limit?: number;
  tone?: 'danger';
}) {
  const [open, setOpen] = useState(false);
  const shown = open ? rows : rows.slice(0, limit);
  return (
    <>
      <ol className={`aa-rows${tone ? ` aa-rows--${tone}` : ''}`}>
        {shown.map((row) => (
          <li key={row.key}>
            <span
              className="aa-row-bar"
              style={{
                width: `${row.bar > 0 ? Math.max(2, Math.min(100, row.bar * 100)) : 0}%`,
              }}
              aria-hidden="true"
            />
            <span className="aa-row-label" title={row.title}>
              {row.label}
            </span>
            <span className="aa-row-value">
              {row.note && <span className="aa-row-note">{row.note}</span>}
              <b>
                {row.value}
                <span className="sr-only"> {unit}</span>
              </b>
            </span>
          </li>
        ))}
      </ol>
      {rows.length > limit && (
        <button
          type="button"
          className="ds-btn ds-btn--ghost ds-btn--sm aa-more"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? 'ნაკლების ჩვენება' : `მეტის ჩვენება · ${rows.length}`}
        </button>
      )}
    </>
  );
}

/** The plotted top: the highest count rounded up to something a person reads,
    and no further — a curve that peaks at 57 is drawn against 60, not 100. */
function ceiling(highest: number) {
  if (highest <= 4) return 4;
  const size = Math.pow(10, Math.floor(Math.log10(highest)));
  for (const step of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10])
    if (highest <= size * step) return size * step;
  return size * 10;
}

/* The headline: three counts as tabs, and the one chart below drawing the chosen one.
   The chart is drawn at the width it is shown, so its labels keep their real size on
   a phone and on a wide screen alike. */
function Activity({
  data,
  change,
}: {
  data: AnalyticsSummary;
  change: (key: ChangeKey) => ReactNode;
}) {
  const { activity: points, unit, totals } = data;
  const [selected, setSelected] = useState<Measure['key']>('view');
  const totalOf = (key: Measure['key']) =>
    key === 'mail' ? totals.cv + totals.email : totals[key];
  const measure = measures.find((m) => m.key === selected)!;
  /* Contact and source are read against views: the share is what says whether the site
     does its job, more than either count alone. */
  const notes: Record<Measure['key'], string> = {
    view: 'გახსნილი ვაკანსიები',
    call: `ნახვების ${share(totals.call, totals.view)}`,
    mail: `ნახვების ${share(totalOf('mail'), totals.view)}`,
    apply: `ნახვების ${share(totals.apply, totals.view)}`,
    outbound: `ნახვების ${share(totals.outbound, totals.view)}`,
    search: `უშედეგო ${share(totals.search_empty, totals.search)}`,
  };
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (event: KeyboardEvent, index: number) => {
    const step =
      event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + measures.length) % measures.length;
    setSelected(measures[next].key);
    tabs.current[next]?.focus();
  };
  return (
    <section className="aa-chart">
      <div role="tablist" aria-label="მაჩვენებელი" className="aa-tabs">
        {measures.map((m, index) => (
          <button
            key={m.key}
            ref={(node) => {
              tabs.current[index] = node;
            }}
            type="button"
            role="tab"
            id={`aa-tab-${m.key}`}
            aria-selected={m.key === selected}
            aria-controls="aa-chart-panel"
            tabIndex={m.key === selected ? 0 : -1}
            className="aa-tab"
            onClick={() => setSelected(m.key)}
            onKeyDown={(event) => move(event, index)}
          >
            <span className="aa-tab-label">
              <span className="aa-long">{m.name}</span>
              <span className="aa-short" aria-hidden="true">
                {m.short}
              </span>
            </span>
            <span className="aa-tab-value">
              {whole.format(totalOf(m.key))}
            </span>
            <span className="aa-tab-note">
              {change(m.key)}
              <span>{notes[m.key]}</span>
            </span>
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id="aa-chart-panel"
        aria-labelledby={`aa-tab-${measure.key}`}
      >
        <Plot
          points={points}
          unit={unit}
          measure={measure}
          partial={data.period !== 'yesterday'}
        />
      </div>
    </section>
  );
}

function Plot({
  points,
  unit,
  measure,
  partial,
}: {
  points: ActivityPoint[];
  unit: AnalyticsSummary['unit'];
  measure: Measure;
  /** The last point is still being counted, so its drop is not a fall. */
  partial: boolean;
}) {
  const [at, setAt] = useState<number | null>(null);
  const holder = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(760);
  useEffect(() => {
    const node = holder.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry.contentRect.width);
      if (next > 0) setWidth(next);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const box = {
    width,
    height: width < 480 ? 180 : 220,
    top: 12,
    right: 8,
    bottom: 26,
    left: 44,
  };
  const plot = {
    width: box.width - box.left - box.right,
    height: box.height - box.top - box.bottom,
  };
  const top = useMemo(
    () => ceiling(Math.max(1, ...points.map((p) => p[measure.key]))),
    [points, measure],
  );
  const busy = points.some((p) => p[measure.key] > 0);
  const x = (index: number) =>
    box.left +
    (points.length < 2
      ? plot.width / 2
      : (index / (points.length - 1)) * plot.width);
  const y = (value: number) =>
    box.top + plot.height - (value / top) * plot.height;
  const ticks = points.length
    ? [0, Math.floor((points.length - 1) / 2), points.length - 1].filter(
        (index, position, all) => all.indexOf(index) === position,
      )
    : [];
  const line = points
    .map(
      (point, index) =>
        `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(point[measure.key]).toFixed(1)}`,
    )
    .join(' ');
  const open = partial && points.length > 1;
  const settled = open
    ? line.slice(0, line.lastIndexOf(' L'))
    : line;
  const last = open
    ? `M${x(points.length - 2).toFixed(1)},${y(points[points.length - 2][measure.key]).toFixed(1)} L${x(points.length - 1).toFixed(1)},${y(points[points.length - 1][measure.key]).toFixed(1)}`
    : '';
  const area = points.length
    ? `${line} L${x(points.length - 1).toFixed(1)},${y(0).toFixed(1)} L${x(0).toFixed(1)},${y(0).toFixed(1)} Z`
    : '';
  const hovered = at === null ? null : points[at];
  return (
    <figure className="admin-activity aa-plot" ref={holder}>
      <figcaption className="sr-only">
        {measure.name} პერიოდის მიხედვით
      </figcaption>
      {!busy ? (
        <p className="aa-hint aa-plot-empty">
          ამ პერიოდში „{measure.name}“ არ დაფიქსირებულა.
        </p>
      ) : (
        <div className="admin-activity-plot">
          <svg
            viewBox={`0 0 ${box.width} ${box.height}`}
            width={box.width}
            height={box.height}
            /* The same numbers are in the table below, where a screen reader
               reads them one by one instead of guessing at a shape. */
            aria-hidden="true"
            onPointerLeave={() => setAt(null)}
            onPointerMove={(event) => {
              const bounds = event.currentTarget.getBoundingClientRect();
              const inside =
                ((event.clientX - bounds.left) / bounds.width) * box.width;
              const step =
                points.length < 2
                  ? plot.width
                  : plot.width / (points.length - 1);
              setAt(
                Math.max(
                  0,
                  Math.min(
                    points.length - 1,
                    Math.round((inside - box.left) / step),
                  ),
                ),
              );
            }}
          >
            {[0, top / 2, top].map((value) => (
              <g key={value}>
                <line
                  x1={box.left}
                  x2={box.width - box.right}
                  y1={y(value)}
                  y2={y(value)}
                  style={{ stroke: 'var(--ds-line)' }}
                />
                <text x={box.left - 8} y={y(value) + 4} textAnchor="end">
                  {whole.format(value)}
                </text>
              </g>
            ))}
            {ticks.map((index) => (
              <text
                key={index}
                x={x(index)}
                y={box.height - 6}
                textAnchor={
                  index === 0
                    ? 'start'
                    : index === points.length - 1
                      ? 'end'
                      : 'middle'
                }
              >
                {bucketLabel(points[index].bucket, unit)}
              </text>
            ))}
            <path d={area} style={{ fill: curve }} fillOpacity="0.08" />
            {hovered && (
              <line
                className="admin-activity-guide"
                x1={x(at!)}
                x2={x(at!)}
                y1={box.top}
                y2={box.top + plot.height}
              />
            )}
            <path
              fill="none"
              style={{ stroke: curve }}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              d={settled}
            />
            {last && (
              <path
                fill="none"
                style={{ stroke: curve }}
                strokeWidth="2"
                strokeDasharray="4 4"
                strokeLinecap="round"
                d={last}
              />
            )}
            {hovered && (
              <circle
                cx={x(at!)}
                cy={y(hovered[measure.key])}
                r="4"
                style={{ fill: curve, stroke: 'var(--ds-surface)' }}
                strokeWidth="2"
              />
            )}
          </svg>
          {hovered && (
            <div
              className="admin-activity-readout aa-readout"
              style={{
                left: `${Math.min(88, Math.max(12, (x(at!) / box.width) * 100))}%`,
              }}
            >
              <b>{bucketLabel(hovered.bucket, unit)}</b>
              {measures.map((m) => (
                <span
                  key={m.key}
                  className={m.key === measure.key ? undefined : 'aa-muted'}
                >
                  <i
                    style={{
                      background:
                        m.key === measure.key ? curve : 'var(--ds-line-strong)',
                    }}
                    aria-hidden="true"
                  />
                  {m.name}
                  <b>{whole.format(hovered[m.key])}</b>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
      {busy && open && (
        <p className="aa-hint aa-plot-note">
          <i aria-hidden="true" />
          {unit === 'hour'
            ? 'ბოლო საათი ჯერ არ დასრულებულა.'
            : unit === 'week'
              ? 'ბოლო კვირა ჯერ არ დასრულებულა.'
              : 'დღევანდელი დღე ჯერ არ დასრულებულა.'}
        </p>
      )}
      {/* A table ignores the 1px box of .sr-only and widened the phone layout to 565px;
          the wrapper is what gets clipped. */}
      <div className="sr-only">
        <table>
          <caption>აქტივობა პერიოდის მიხედვით</caption>
          <thead>
            <tr>
              <th scope="col">დრო</th>
              {measures.map((m) => (
                <th key={m.key} scope="col">
                  {m.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.bucket}>
                <th scope="row">{point.bucket}</th>
                {measures.map((m) => (
                  <td key={m.key}>{point[m.key]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

function Funnel({
  title,
  report,
  fieldLabels = {},
  extras,
}: {
  title: string;
  report: ReturnType<typeof buildFunnel>;
  /** Readable names for the fields in "ფორმამ არ მიიღო". */
  fieldLabels?: Record<string, string>;
  extras?: ReactNode;
}) {
  return (
    <Card
      title={title}
      hint="მოქმედებები დამოუკიდებლად ითვლება; ყველა ნაბიჯის გავლა აუცილებელი არ არის."
    >
      <Rows
        unit="ჯერ"
        limit={8}
        rows={report.steps.map((step) => ({
          key: step.name,
          label: step.label,
          bar: step.count / Math.max(1, ...report.steps.map((s) => s.count)),
          value: whole.format(step.count),
        }))}
      />
      <details className="aa-details">
        <summary>დამატებითი მოქმედებები და შეცდომები</summary>
        {extras}
        {!!report.left.length && (
          <p className="aa-hint">
            გვერდის დატოვებისას ბოლო ნაბიჯი:{' '}
            {report.left
              .map(
                (step) =>
                  `${step.label === step.name ? 'სხვა ნაბიჯი' : step.label} — ${whole.format(step.count)}`,
              )
              .join(' · ')}
          </p>
        )}
        {!!report.refused.length && (
          <p className="aa-hint">
            ფორმამ არ მიიღო:{' '}
            {report.refused
              .map(
                (step) =>
                  `${fieldLabels[step.name] ?? 'სხვა ველი'} — ${whole.format(step.count)}`,
              )
              .join(' · ')}
          </p>
        )}
      </details>
    </Card>
  );
}

function ResumeExtras({ rows }: { rows: Ranked[] }) {
  const templates = rows
    .filter(({ value }) => value.startsWith('template_'))
    .sort((a, b) => b.count - a.count);
  const styles = rows
    .filter(
      ({ value }) =>
        value.startsWith('style_') ||
        value.startsWith('photo_') ||
        value.startsWith('language_') ||
        value === 'preview',
    )
    .sort((a, b) => b.count - a.count);
  const cleared = rows.find(({ value }) => value === 'cleared');
  const describe = (items: Ranked[]) =>
    items
      .map(
        ({ value, count }) =>
          `${resumeLabels[value] ?? 'სხვა პარამეტრი'} — ${whole.format(count)}`,
      )
      .join(' · ');
  return (
    <>
      {!!templates.length && (
        <p className="aa-hint">შაბლონი: {describe(templates)}</p>
      )}
      {!!styles.length && <p className="aa-hint">სტილი: {describe(styles)}</p>}
      {cleared && <p className="aa-hint">{describe([cleared])}</p>}
    </>
  );
}

/* Public controls and the errors readers meet, by group, folded away: they answer
   "does anyone use this?" when asked, not on every visit. Each row is a count of
   presses — one reader pressing twice is two, and nobody is recognised between
   presses. A control nobody used is still named, because that is a finding too. */
function Diagnostics({ rows }: { rows: Ranked[] }) {
  const groups = groupActions(
    rows,
    (filter) =>
      `ფილტრის მოხსნა უშედეგოდან: ${filterNames[filter] ?? 'სხვა ფილტრი'}`,
  );
  const errors = groups.find((group) => group.title === 'შეცდომები');
  const notFound =
    errors?.rows
      .filter(
        (row) => row.code === 'not_found' || row.code.endsWith('_missing'),
      )
      .reduce((sum, row) => sum + row.count, 0) ?? 0;
  const loadingErrors = (errors?.total ?? 0) - notFound;
  const used = groups
    .filter((group) => group !== errors)
    .reduce((sum, group) => sum + group.total, 0);
  return (
    <details className="aa-diag">
      <summary>
        <ChevronDown className="admin-summary-mark" aria-hidden="true" />
        <span className="aa-diag-title">მოქმედებები და შეცდომები</span>
        <span className="aa-diag-meta">
          სხვა მოქმედებები {whole.format(used)}
          {errors && (
            <>
              {' · '}
              <span className={loadingErrors ? 'aa-danger' : undefined}>
                ჩატვირთვის შეცდომა {whole.format(loadingErrors)}
              </span>
              {' · '}404 პასუხი {whole.format(notFound)}
            </>
          )}
        </span>
      </summary>
      <p className="aa-hint">
        რამდენჯერ დააჭირეს ან შეხვდა, არა რამდენმა ადამიანმა.
      </p>
      <div className="aa-groups">
        {groups.map((group) => {
          const isErrors = group === errors;
          const active = group.rows.filter((row) => row.count > 0);
          const idle = group.rows.filter((row) => !row.count);
          const highest = active[0]?.count || 1;
          return (
            <section key={group.title} className="aa-card aa-group">
              <header>
                <h4>{group.title}</h4>
                <b
                  className={isErrors && group.total ? 'aa-danger' : undefined}
                >
                  {whole.format(group.total)}
                </b>
              </header>
              {active.length > 0 && (
                <Rows
                  unit="ჯერ"
                  tone={isErrors ? 'danger' : undefined}
                  rows={active.map((row) => ({
                    key: row.code,
                    label:
                      row.label === row.code
                        ? 'სხვა მოქმედება (სახელი დასაზუსტებელია)'
                        : row.label,
                    title:
                      row.label === row.code
                        ? 'სხვა მოქმედება (სახელი დასაზუსტებელია)'
                        : row.label,
                    bar: row.count / highest,
                    value: whole.format(row.count),
                  }))}
                />
              )}
              {idle.length > 0 && (
                <p className="aa-hint">
                  {isErrors ? 'არ დაფიქსირებულა' : 'არ გამოუყენებიათ'}:{' '}
                  {idle.map((row) => row.label).join(' · ')}
                </p>
              )}
            </section>
          );
        })}
      </div>
    </details>
  );
}
