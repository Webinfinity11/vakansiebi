import { explicitWorkCity } from '../../lib/work-location';
import { load } from 'cheerio';
import { sourceNames, type Vacancy } from '../../lib/types';
import { safeLogoUrl } from '../../lib/vacancy-media';
import { cleanText, tbilisiDate, UnavailableVacancy } from './index';
import type { ListedLink, ListingInfo, SourceModule } from './module';

// bemor.io is a Next.js app whose board lives on jobs.bemor.io. robots.txt allows the pages
// and disallows `/api/`, so only the two public pages are read:
//  - the board (`https://jobs.bemor.io/`, where `bemor.io/jobs` redirects) carries every open
//    vacancy in its page state as one `initialJobs` array (113 on 2026-12-28, about 3 MB),
//    ordered by a promotion score rather than by date;
//  - a vacancy page is server-rendered with its own `JobPosting` record.
// A vacancy is addressed by its slug, which may hold Georgian letters. The id is the decoded
// slug; it is percent-encoded again whenever an address is built, so both spellings of one
// address give one id. User ids, application questions and package fields are never read.
const ORIGIN = 'https://bemor.io';
const BOARD = 'https://jobs.bemor.io';
const HOSTS = ['bemor.io', 'jobs.bemor.io'];
const SLUG = /^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u;

type Card = {
  slug?: unknown;
  status?: unknown;
  hidden_at?: unknown;
  deleted_at?: unknown;
  created_at?: unknown;
  location?: unknown;
  salary?: unknown;
  currency?: unknown;
};
type Posting = {
  '@type'?: unknown;
  '@id'?: unknown;
  url?: unknown;
  title?: unknown;
  datePosted?: unknown;
  validThrough?: unknown;
  employmentType?: unknown;
  hiringOrganization?: { name?: unknown; logo?: unknown } | null;
  jobLocation?: { address?: { addressLocality?: unknown } | null } | null;
};

const MODES: Record<string, string> = {
  'on-site': 'ადგილზე',
  hybrid: 'ჰიბრიდული',
  remote: 'დისტანციური',
};
const EMPLOYMENT: Record<string, string> = {
  FULL_TIME: 'სრული განაკვეთი',
  PART_TIME: 'ნახევარი განაკვეთი',
};

const str = (v: unknown) =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
/** "თბილისი, საქართველო" and "Tbilisi, Georgia" name the city first. */
const cityOf = (v: unknown) => {
  const first = str(v).split(',')[0].trim();
  // The board writes the town in either alphabet; the catalogue keeps the Georgian name.
  return (
    explicitWorkCity({
      description: '',
      facts: [{ label: 'ქალაქი', value: first }],
    }) || first
  );
};

function slugOf(segment: string) {
  try {
    const slug = decodeURIComponent(segment).normalize('NFC');
    return slug.length <= 200 && SLUG.test(slug) ? slug : null;
  } catch {
    return null; // A broken percent sequence is not a vacancy address.
  }
}

/** The source's instants are UTC; a bare date is already a calendar day. */
function tbilisiDay(value: unknown) {
  const text = str(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  if (!/^\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})$/.test(text))
    return '';
  const time = Date.parse(text);
  return Number.isFinite(time) ? tbilisiDate(new Date(time)) : '';
}

// The pay field is free text beside a currency sign ("1800", "1200–1400", "1000-1500 + ჩაი",
// "0", and once "$$" with "$$90,000-$120,000"). Only a lari figure is taken as stated; the
// board names no pay period, so none is assumed.
function salary(sign: string, value: string) {
  const empty = { salary: '', salaryMin: null, currency: '', salaryPeriod: '' };
  const amount = value.match(/^(\d{2,7})(?:\s*[-–]\s*(\d{2,7}))?(?!\d)/);
  const low = amount ? Number(amount[1]) : 0;
  const high = amount?.[2] ? Number(amount[2]) : low;
  if (sign !== '₾' || !low || high < low) return empty;
  return { ...empty, salary: `${value} ₾`, salaryMin: low, currency: 'GEL' };
}

/** The page state Next.js streams as `self.__next_f.push([1,"…"])` string chunks, joined. */
function pageState(html: string) {
  const mark = 'self.__next_f.push([1,';
  let state = '';
  for (let at = html.indexOf(mark); at >= 0; at = html.indexOf(mark, at + 1)) {
    const start = at + mark.length;
    if (html[start] !== '"') continue;
    let end = start + 1;
    while (end < html.length && html[end] !== '"')
      end += html[end] === '\\' ? 2 : 1;
    try {
      state += JSON.parse(html.slice(start, end + 1)) as string;
    } catch {
      /* A cut-off chunk: the array is then incomplete and nothing is listed. */
    }
  }
  return state;
}

/** The JSON array stored under `key`, found by matching its brackets outside strings. */
function arrayAt(state: string, key: string): unknown[] | null {
  const found = state.indexOf(`"${key}":[`);
  if (found < 0) return null;
  const start = found + key.length + 3;
  let depth = 0;
  let quoted = false;
  for (let i = start; i < state.length; i++) {
    const c = state[i];
    if (quoted) {
      if (c === '\\') i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '[') depth++;
    else if (c === ']' && --depth === 0) {
      try {
        const value: unknown = JSON.parse(state.slice(start, i + 1));
        return Array.isArray(value) ? value : null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function posting($: ReturnType<typeof load>): Posting | null {
  let found: Posting | null = null;
  $('script[type="application/ld+json"]').each((_, el) => {
    if (found) return;
    try {
      const data = JSON.parse($(el).text()) as Posting | null;
      if (data && typeof data === 'object' && data['@type'] === 'JobPosting')
        found = data;
    } catch {
      /* Not JSON: ignore. */
    }
  });
  return found;
}

export const bemor: SourceModule = {
  config: {
    origin: ORIGIN,
    list: `${BOARD}/`,
    sitemap: null, // The site's sitemap names no vacancies.
    hosts: HOSTS,
  },
  // `/jobs/<slug>` is the address the board links and the one each vacancy's own record
  // states. The bare `jobs.bemor.io/<slug>` it redirects to is not accepted: a single path
  // segment there is also how the site's other pages are addressed.
  externalId(u) {
    if (!HOSTS.includes(u.hostname) || u.search) return null;
    const segment = u.pathname.match(/^\/jobs\/([^/]+)\/?$/)?.[1];
    return segment ? slugOf(segment) : null;
  },
  publicUrl: (id) => `${ORIGIN}/jobs/${encodeURIComponent(id)}`,
  // The public address answers with two redirects; this is where they end.
  detailRequestUrl(url) {
    const id = this.externalId(new URL(url));
    if (!id) throw Error('Invalid bemor.io vacancy URL');
    return `${BOARD}/${encodeURIComponent(id)}`;
  },
  listingUrl: () => `${BOARD}/`,
  // The board prints a `totalJobs` figure (166 beside 113 listed cards on 2026-12-28) that is
  // not the number of vacancies it lists, so no total is reported.
  listingInfo: (): ListingInfo => ({
    reportedTotal: null,
    pageSize: null,
    totalPages: 1,
  }),
  listLinks(html): ListedLink[] {
    const cards = (arrayAt(pageState(html), 'initialJobs') || []) as Card[];
    const links = new Map<string, ListedLink & { created: string }>();
    for (const card of cards) {
      const id =
        card && typeof card === 'object' ? slugOf(str(card.slug)) : null;
      if (
        !id ||
        links.has(id) ||
        card.status !== 'open' ||
        card.hidden_at != null ||
        card.deleted_at != null
      )
        continue;
      const posted = tbilisiDay(card.created_at);
      const city = cityOf(card.location);
      links.set(id, {
        externalId: id,
        url: this.publicUrl(id),
        hints: {
          ...(posted ? { datePosted: posted } : {}),
          ...(city ? { city } : {}),
          salaried: !!salary(str(card.currency), str(card.salary)).salaryMin,
        },
        // An unreadable instant sorts last instead of ahead of the dated cards.
        created: posted ? str(card.created_at) : '',
      });
    }
    // The board orders by promotion; ISO instants sort newest first as text.
    return [...links.values()]
      .sort((a, b) => b.created.localeCompare(a.created))
      .map(({ created: _created, ...link }) => link);
  },
  parseDetail(html, url): Vacancy {
    const $ = load(html);
    const id = this.externalId(new URL(url));
    const data = posting($);
    if (!data) {
      // A removed or unknown slug answers 200 with this page instead of a vacancy.
      if (/^Job Not Found\b/.test(str($('title').first().text())))
        throw new UnavailableVacancy();
      throw Error('bemor.io vacancy data missing');
    }
    const own = (v: unknown) => {
      try {
        return this.externalId(new URL(str(v)));
      } catch {
        return null;
      }
    };
    if (!id || own(data.url) !== id || own(data['@id']) !== id)
      throw Error('bemor.io vacancy identity missing or mismatched');

    const title = str(data.title);
    // The header block of this vacancy: its heading repeats the record's title.
    const header = $('h1')
      .filter((_, el) => str($(el).text()) === title)
      .first()
      .closest('section');
    let mode = '';
    header.find('span').each((_, el) => {
      mode ||= MODES[str($(el).text()).toLowerCase()] || '';
    });
    // The record's own `baseSalary` says "USD per YEAR" for a lari figure, so pay is read
    // from the badge the page shows: a currency sign, then the employer's text.
    let pay = salary('', '');
    header.find('[data-slot="badge"]').each((_, el) => {
      const shown = str($(el).text()).match(/^([₾$€]+)\s+(.+)$/);
      if (shown && !pay.salaryMin) pay = salary(shown[1], shown[2]);
    });
    return {
      title,
      company: str(data.hiringOrganization?.name),
      city: cityOf(data.jobLocation?.address?.addressLocality),
      category: '',
      ...pay,
      mode,
      employmentType: EMPLOYMENT[str(data.employmentType)] || '',
      description: cleanText(
        $('.job-description-content').first().html() || '',
      ),
      facts: [],
      logoUrl: safeLogoUrl(data.hiringOrganization?.logo),
      // Applications are taken on the site itself, behind a sign-in.
      applicationLinks: [],
      url,
      source: sourceNames.bemor,
      datePosted: tbilisiDay(data.datePosted),
      deadline: tbilisiDay(data.validThrough),
    };
  },
};
