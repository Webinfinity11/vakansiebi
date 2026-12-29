import { load } from 'cheerio';
import { sourceNames, type Vacancy } from '../../lib/types';
import { safeLogoUrl } from '../../lib/vacancy-media';
import { cleanText, tbilisiDate, UnavailableVacancy } from './index';
import type { ListedLink, SourceModule } from './module';

// hrgeorgia.ge (unrelated to hr.ge) is a small server-rendered PHP board. Its HTML listing is
// ordered "recommended" (VIP first) and robots.txt forbids the `sort=` parameter, so the
// listing read here is the vacancy sitemap: one request, every active vacancy, each with the
// time it was published. Detail pages carry a schema.org JobPosting whose identifier is the
// vacancy number; the page itself supplies the text, the labels and the contact e-mail.
type Posting = {
  '@type'?: unknown;
  title?: unknown;
  url?: unknown;
  identifier?: { value?: unknown };
  datePosted?: unknown;
  validThrough?: unknown;
  jobLocationType?: unknown;
  hiringOrganization?: { name?: unknown; logo?: unknown };
  jobLocation?: { address?: { addressLocality?: unknown } };
  baseSalary?: {
    currency?: unknown;
    value?: { value?: unknown; minValue?: unknown; maxValue?: unknown };
  };
};

const HOST = 'hrgeorgia.ge';
const ORIGIN = `https://${HOST}`;
const SITEMAP = `${ORIGIN}/sitemap-jobs.xml`;
const str = (v: unknown) =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';

/* The board prints times with Tbilisi's own offset ("2026-12-09T22:02:23+04:00"); the day is
   still taken through the Tbilisi calendar so another offset could never move it. */
function day(v: unknown) {
  const value = str(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  if (!/^\d{4}-\d{2}-\d{2}T/.test(value)) return '';
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? '' : tbilisiDate(time);
}

/** "09.12.2026", as printed beside "გამოქვეყნდა:". */
function printedDay(v: string) {
  const m = v.match(/(\d{2})\.(\d{2})\.(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

const amount = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 100000000
    ? v
    : null;

export const hrgeorgia: SourceModule = {
  config: {
    origin: ORIGIN,
    list: SITEMAP,
    sitemap: null, // The vacancy sitemap is already the complete listing.
    hosts: [HOST],
  },
  externalId: (u) =>
    u.hostname === HOST
      ? (u.pathname.match(/^\/vakansia\/(\d{1,9})(?:-[a-z0-9-]*)?\/?$/)?.[1] ??
        null)
      : null,
  // The number alone answers with a 301 to the address carrying the current slug.
  publicUrl: (id) => `${ORIGIN}/vakansia/${id}`,
  detailRequestUrl: (url) => url,
  listingUrl: () => SITEMAP,
  listingInfo: () => ({ reportedTotal: null, pageSize: null, totalPages: 1 }),
  listLinks(xml): ListedLink[] {
    const $ = load(xml, { xml: true });
    const links = new Map<string, ListedLink>();
    $('url').each((_, el) => {
      try {
        const u = new URL($(el).children('loc').text().trim());
        const id = this.externalId(u);
        if (u.protocol !== 'https:' || !id || links.has(id)) return;
        // `lastmod` matched the vacancy's own publication time to the second on every page
        // compared (2026-12-28). Were it ever an edit time instead it could only be later
        // than the posting, so an old day here always means an old vacancy; the stored date
        // still comes from the detail page alone.
        const posted = day($(el).children('lastmod').text());
        links.set(id, {
          externalId: id,
          url: `${ORIGIN}${u.pathname}`,
          ...(posted ? { hints: { datePosted: posted } } : {}),
        });
      } catch {
        /* Ignore malformed sitemap entries. */
      }
    });
    // Vacancy numbers grow with time, so the highest number is the newest posting.
    return [...links.values()].sort(
      (a, b) => Number(b.externalId) - Number(a.externalId),
    );
  },
  parseDetail(html, url): Vacancy {
    const $ = load(html);
    const id = this.externalId(new URL(url));
    let post: Posting | undefined;
    $('script[type="application/ld+json"]').each((_, el) => {
      try {
        const data = JSON.parse($(el).text()) as Posting;
        if (data?.['@type'] === 'JobPosting') post ??= data;
      } catch {
        /* Other structured data blocks are irrelevant. */
      }
    });
    // A withdrawn vacancy answers with the board's "page not found" card, which is marked
    // noindex and carries neither a posting nor a vacancy heading.
    if (
      !post &&
      !$('.job-main-title').length &&
      /noindex/i.test($('meta[name="robots"]').attr('content') || '')
    )
      throw new UnavailableVacancy();
    let canonical: URL | null = null;
    try {
      canonical = new URL($('link[rel="canonical"]').attr('href') || '', url);
    } catch {
      canonical = null;
    }
    if (
      !id ||
      !post ||
      str(post.identifier?.value) !== id ||
      !canonical ||
      this.externalId(canonical) !== id
    )
      throw Error('hrgeorgia.ge vacancy identity missing or mismatched');

    const head = $('.job-main-header').first();
    const datePosted =
      day(post.datePosted) ||
      printedDay(str(head.find('.meta-row').first().text()));
    if (!datePosted) throw Error('hrgeorgia.ge publication date missing');

    // One label holds both the hours and the place of work: "Remote" is the work mode.
    const kind = str(head.find('.badge-type').first().text());
    const remote =
      /^remote$/i.test(kind) || str(post.jobLocationType) === 'TELECOMMUTE';

    // "ხელფასი: 700–1400 ₾", or "შეთანხმებით" when the employer named no figure. The
    // structured copy calls every figure monthly, a baker's 80 ₾ a shift included, so the
    // pay period is never taken from it.
    const printed = str(head.find('.salary-main').first().text()).replace(
      /^ხელფასი\s*:\s*/,
      '',
    );
    const salary = /\d/.test(printed) ? printed : '';
    const pay = post.baseSalary?.value;
    const low = salary ? (amount(pay?.minValue) ?? amount(pay?.value)) : null;
    const currency = str(post.baseSalary?.currency);

    // The employer card lists the address applications are sent to, when one was given.
    let email = '';
    $('.sidebar-meta a[href^="mailto:"]').each((_, el) => {
      const address = str($(el).text());
      if (!email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) email = address;
    });

    return {
      title: str(head.find('h1.job-main-title').first().text()) || str(post.title),
      company:
        str(head.find('.job-main-company').first().text()) ||
        str(post.hiringOrganization?.name),
      city:
        str(head.find('.badge-city').first().text()) ||
        str(post.jobLocation?.address?.addressLocality),
      category: '',
      salary,
      salaryMin: low,
      currency: low !== null && /^[A-Z]{3}$/.test(currency) ? currency : '',
      salaryPeriod: '',
      mode: remote ? 'დისტანციური' : '',
      employmentType: /^remote$/i.test(kind) ? '' : kind,
      description: [
        cleanText($('#jobDescription').first().html() || ''),
        email ? `ელ-ფოსტა: ${email}` : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
      facts: [],
      logoUrl: safeLogoUrl(post.hiringOrganization?.logo),
      applicationLinks: [],
      url,
      source: sourceNames.hrgeorgia,
      datePosted,
      // No vacancy examined printed a closing date; the standard field is read if one appears.
      deadline: day(post.validThrough),
    };
  },
};
