import { load } from 'cheerio';
import { sourceNames } from '../../lib/types';
import { safeExternalUrl, safeLogoUrl } from '../../lib/vacancy-media';
import { cleanText, tbilisiDate, UnavailableVacancy } from './index';
import type { ListedLink, SourceModule } from './module';

/* findjobs.ge is mostly a mirror: about 70 of its 5,400 listings are posted there by the
   employer, the rest are copied from other Georgian boards and the page does not say which.
   Only its own postings are read. The job sitemap lists exactly those (a mirrored page is
   `noindex` and is left out of it), four addresses a vacancy - one per language - with a
   last-modified day but no publication date; that comes from the vacancy page. */
const sitemap = 'https://findjobs.ge/sitemap-jobs-1.xml';
const text = (value: string) => value.replace(/\s+/g, ' ').trim();

// The page prints short month names ("13 დეკ", "13 იან 2027"); each is the start of the full one.
const months = [
  'იან',
  'თებ',
  'მარ',
  'აპრ',
  'მაი',
  'ივნ',
  'ივლ',
  'აგვ',
  'სექ',
  'ოქტ',
  'ნოე',
  'დეკ',
];
function shortDate(value: string, year: number) {
  const match = value.trim().match(/^(\d{1,2})\s+(\S+?)\.?(?:\s+(\d{4}))?$/);
  if (!match) return '';
  const month = months.findIndex((name) => match[2].startsWith(name)) + 1;
  if (!month) return '';
  const result = `${Number(match[3]) || year}-${String(month).padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  return Number.isFinite(Date.parse(result)) &&
    new Date(result).toISOString().slice(0, 10) === result
    ? result
    : '';
}

const periods: [RegExp, string][] = [
  [/საათში/, 'საათი'],
  [/დღეში/, 'დღე'],
  [/კვირაში/, 'კვირა'],
  [/თვეში/, 'თვე'],
  [/წელიწადში/, 'წელი'],
];

export const findjobs: SourceModule = {
  config: {
    origin: 'https://findjobs.ge',
    list: sitemap,
    sitemap: null, // The job sitemap is already the complete listing of the board's own postings.
    hosts: ['findjobs.ge'],
  },
  // Only the Georgian address identifies a vacancy; /en/, /ru/ and /tr/ are translations of it.
  externalId: (u) =>
    u.hostname === 'findjobs.ge'
      ? (u.pathname.match(/^\/vacancy\/([0-9A-Z]{8})(?:-[a-z0-9-]*)?\/?$/)?.[1] ??
        null)
      : null,
  // The board redirects the bare reference to the address with its slug.
  publicUrl: (id) => `https://findjobs.ge/vacancy/${id}`,
  detailRequestUrl: (url) => url,
  listingUrl: () => sitemap,
  listingInfo: () => ({ reportedTotal: null, pageSize: null, totalPages: 1 }),
  listLinks(xml) {
    const $ = load(xml, { xml: true });
    const links = new Map<string, ListedLink & { modified: string }>();
    $('url').each((_, el) => {
      try {
        const u = new URL($(el).children('loc').text().trim());
        const id = this.externalId(u);
        if (u.protocol === 'https:' && id && !links.has(id))
          links.set(id, {
            externalId: id,
            url: `https://findjobs.ge${u.pathname}`,
            modified: text($(el).children('lastmod').text()),
          });
      } catch {
        /* Ignore malformed sitemap entries. */
      }
    });
    // Most recently changed first. `lastmod` also moves when an employer edits or lifts a
    // listing, so it only orders the list: the posting day is read from the vacancy page.
    return [...links.values()]
      .sort((a, b) => b.modified.localeCompare(a.modified))
      .map(({ externalId, url }) => ({ externalId, url }));
  },
  parseDetail(html, url) {
    const $ = load(html);
    const id = this.externalId(new URL(url));
    const canonical = $('link[rel="canonical"]').attr('href');
    const head = $('article > header').first();
    if (
      !id ||
      !canonical ||
      this.externalId(new URL(canonical, url)) !== id ||
      text(head.find('.vac-meta .font-mono').first().text()) !== id
    )
      throw Error('Findjobs vacancy identity missing or mismatched');
    // "პირდაპირი" marks a vacancy the employer wrote for this board; "გარე განცხადება" one
    // copied from another site. The original board is not named, so a copy cannot be told
    // from an hr.ge or cv.ge one and none is taken.
    const own = head.find('.vac-head .ledger-flag--own').length > 0;
    const copied = /გარე განცხადება/.test(head.find('.vac-head .tag').text());
    if (copied && !own) throw new UnavailableVacancy();
    if (!own) throw Error('Findjobs vacancy origin not stated');
    const facts$ = $('article .vac-facts').first();
    // A closed listing keeps its page but can no longer be applied to.
    if (!facts$.find('a[data-top-apply]').length) throw new UnavailableVacancy();

    const today = tbilisiDate();
    const year = Number(today.slice(0, 4));
    const ends = facts$
      .find('.scale-ends span')
      .map((_, el) => text($(el).text()))
      .get();
    // A listing past its last day loses the scale; the header line still carries the day.
    const headerLine = $('.vac-meta span')
      .map((_, el) => text($(el).text()))
      .get();
    const posted =
      [...ends, ...headerLine]
        .find((s) => s.startsWith('გამოქვეყნდა '))
        ?.slice(12) ?? '';
    // The posting day is printed without a year; a listing lives thirty days, so a date
    // that would lie ahead of today belongs to last year.
    let datePosted = shortDate(posted, year);
    if (datePosted && datePosted > today)
      datePosted = shortDate(posted, year - 1);
    if (!datePosted) throw Error('Findjobs publication date missing');
    // "ბოლო ვადა" is the employer's own deadline. "ბოლო დღე" is only the day the listing
    // itself runs out unless renewed, so it is kept as a fact and not as a deadline.
    const postedYear = Number(datePosted.slice(0, 4));
    const end = (label: string) => {
      const raw = ends.find((s) => s.startsWith(label))?.slice(label.length);
      if (!raw) return '';
      let day = shortDate(raw, postedYear);
      if (day && day < datePosted) day = shortDate(raw, postedYear + 1);
      return day;
    };
    const deadline = end('ბოლო ვადა: ');
    const lastDay = end('ბოლო დღე: ');

    // Chips run city, employment type, category, role; only the category is always there.
    // A notice chip ("მხოლოდ 18+") may stand before them; it is not a place.
    const chips = head.find('.chip:not(.chip-brand)');
    const lead = chips
      .slice(0, Math.max(0, chips.index(head.find('.chip.cat-chip').first())))
      .map((_, el) => text($(el).text()))
      .get();
    const place = lead[0] || '';
    const category = text(head.find('.chip.cat-chip').first().text());

    const pay = facts$.find('.vac-facts-pay').first();
    const salary = text(pay.text());
    // One figure or a range, always in lari; the lower end is the filter value. The period
    // is taken only when the page prints it beside the figure.
    const amount = text(pay.find('.vac-pay').text()).match(
      /^₾(\d[\d,]*)(?:\s*[-–]\s*(\d[\d,]*))?$/,
    );
    const low = amount ? Number(amount[1].replace(/,/g, '')) : NaN;
    const high = amount?.[2] ? Number(amount[2].replace(/,/g, '')) : low;
    const priced = low > 0 && high >= low && high <= 100000000;

    const body = $('article div.space-y-4').first();
    const applicationLinks: { label: string; url: string }[] = [];
    body.find('a[href]').each((_, el) => {
      const href = safeExternalUrl($(el).attr('href') || '', url);
      if (href)
        applicationLinks.push({
          label: text($(el).text()).slice(0, 150) || new URL(href).hostname,
          url: href,
        });
    });
    const facts = [
      { label: 'კატეგორია', value: category },
      { label: 'განცხადების ბოლო დღე', value: lastDay },
      // The board translates a listing written in another language and says so on the page.
      {
        label: 'თარგმანი',
        value: /ავტომატურად ნათარგმნია/.test($('article').text())
          ? 'ავტომატურად ნათარგმნია ორიგინალი განცხადებიდან'
          : '',
      },
    ].filter((fact) => fact.value);
    return {
      title: text(head.find('h1').first().text()),
      company: text(
        head.find('.vac-head a[href^="/company/"]').first().text(),
      ),
      // "სხვა" is the board's bucket for every town it has no page for, not a place.
      city: ['სხვა', 'დისტანციური', 'საზღვარგარეთ'].includes(place) ? '' : place,
      category: '',
      salary,
      salaryMin: priced ? low : null,
      currency: priced ? 'GEL' : '',
      salaryPeriod: priced
        ? (periods.find(([label]) => label.test(salary))?.[1] ?? '')
        : '',
      mode: place === 'დისტანციური' ? place : '',
      employmentType: lead[1] || '',
      description: cleanText(body.html() || ''),
      logoUrl: safeLogoUrl(
        head.find('.vac-head img[src^="/employer-logo/"]').attr('src') || '',
        url,
      ),
      facts,
      applicationLinks,
      url,
      source: sourceNames.findjobs,
      datePosted,
      deadline,
    };
  },
};
