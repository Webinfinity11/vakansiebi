import { load } from 'cheerio';
import { sourceNames, type Vacancy } from '../../lib/types';
import { safeLogoUrl } from '../../lib/vacancy-media';
import { explicitWorkCity } from '../../lib/work-location';
import { cleanText, tbilisiDate, UnavailableVacancy } from './index';
import type { ListedLink, ListingInfo, SourceModule } from './module';
import employers from './selfrecruit-employers.json' with { type: 'json' };

// selfrecruit.ge is an applicant-tracking service: every employer has a career board on its own
// subdomain and there is no central list. The boards read are those of employers the catalogue
// already knows (`selfrecruit-employers.json`); the pages never state a company name, so the
// name comes from that list. robots.txt on the subdomains disallows nothing.
//  - board: `https://<sub>.selfrecruit.ge/`, server-rendered, ten cards a page. Only this first
//    page is read. A board without vacancies answers with the same page and no cards.
//  - vacancy: `https://<sub>.selfrecruit.ge/<uuid>`. A closed, removed or unknown vacancy
//    answers 302 to `/?ref=NOVACANCY`, which is the employer's board again (seen 2026-12-28).
// Some employers publish no dates at all (neither the card nor the vacancy page carries them),
// and a vacancy page prints its location only when the employer stored an address for it.
// Applications are made on the vacancy page itself; its form fields are never read.
export const selfrecruitEmployers: readonly { sub: string; name: string }[] =
  employers;

const DOMAIN = 'selfrecruit.ge';
const names = new Map(selfrecruitEmployers.map((e) => [e.sub, e.name]));
const hostOf = (sub: string) => `${sub}.${DOMAIN}`;
const UUID =
  /^\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/?$/i;
const ID =
  /^([a-z0-9-]+)\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/;

const EMPLOYMENT: Record<string, string> = {
  სრული: 'სრული განაკვეთი',
  ნახევარი: 'ნახევარი განაკვეთი',
  არასრული: 'ნახევარი განაკვეთი',
};

const text = (value: string) => value.replace(/\s+/g, ' ').trim();

/** A calendar day that exists, as YYYY-MM-DD; anything else is no date. */
function day(year: string, month: string, date: string) {
  const iso = `${year}-${month}-${date}`;
  const time = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(iso)
    ? iso
    : '';
}

/** The employer's subdomain when the host is one of the listed boards. */
function subOf(hostname: string) {
  const sub = hostname.endsWith(`.${DOMAIN}`)
    ? hostname.slice(0, -DOMAIN.length - 1)
    : '';
  return names.has(sub) ? sub : null;
}

/** The town a location names. Branch names and street addresses name none. */
const townOf = (location: string) =>
  explicitWorkCity({
    description: '',
    facts: [{ label: 'მდებარეობა', value: location }],
  });

export const selfrecruit: SourceModule = {
  config: {
    origin: `https://www.${DOMAIN}`,
    list: `https://${hostOf(selfrecruitEmployers[0].sub)}/`,
    sitemap: null, // The service publishes no list of boards or vacancies.
    hosts: selfrecruitEmployers.map((e) => hostOf(e.sub)),
  },
  // One listing page per employer: page N is the Nth employer's board.
  employerBoards: true,
  // The share links the boards hand out add `?share_channel=…&sig=…`; it is ignored.
  externalId(u) {
    if (u.protocol !== 'https:' || u.port || u.username || u.password)
      return null;
    const sub = subOf(u.hostname);
    const uuid = u.pathname.match(UUID)?.[1];
    return sub && uuid ? `${sub}/${uuid.toLowerCase()}` : null;
  },
  publicUrl(id) {
    const [, sub, uuid] = id.match(ID) || [];
    if (!sub || !names.has(sub)) throw Error('Invalid selfrecruit.ge id');
    return `https://${hostOf(sub)}/${uuid}`;
  },
  detailRequestUrl(url) {
    const id = this.externalId(new URL(url));
    if (!id) throw Error('Invalid selfrecruit.ge vacancy URL');
    return this.publicUrl(id);
  },
  listingUrl(page) {
    const employer = selfrecruitEmployers[page - 1];
    if (!Number.isInteger(page) || !employer)
      throw Error('selfrecruit.ge has no such employer board');
    return `https://${hostOf(employer.sub)}/`;
  },
  // A board's own page count is not followed: only its first page is read.
  listingInfo: (): ListingInfo => ({
    reportedTotal: null,
    pageSize: null,
    totalPages: selfrecruitEmployers.length,
  }),
  listLinks(html): ListedLink[] {
    const $ = load(html);
    const today = tbilisiDate();
    const dated: ListedLink[] = [];
    const undated: ListedLink[] = [];
    const seen = new Set<string>();
    $('.pub-grid .pub-grid-element').each((_, el) => {
      let id: string | null = null;
      try {
        id = this.externalId(new URL($(el).children('a').attr('href') || ''));
      } catch {
        /* A card without a usable address is not a vacancy. */
      }
      if (!id || seen.has(id)) return;
      let location = '';
      let posted = '';
      let deadline = '';
      $(el)
        .find('.jobs_vacancy_badge')
        .each((_, badge) => {
          const value = text($(badge).text());
          location ||= value.match(/^ლოკაცია:\s*(.+)$/)?.[1] || '';
          const range = value.match(
            /^ვადა:\s*(\d{4})-(\d{2})-(\d{2})\s+-\s+(\d{4})-(\d{2})-(\d{2})$/,
          );
          if (range) {
            posted = day(range[1], range[2], range[3]);
            deadline = day(range[4], range[5], range[6]);
          }
        });
      // The board keeps a vacancy listed a little after its last day.
      if (deadline && deadline < today) return;
      seen.add(id);
      const city = townOf(location);
      const hints = {
        ...(posted ? { datePosted: posted } : {}),
        ...(city ? { city } : {}),
      };
      (posted ? dated : undated).push({
        externalId: id,
        url: this.publicUrl(id),
        ...(Object.keys(hints).length ? { hints } : {}),
      });
    });
    // A board is not strictly in posting order; cards without a date keep their place after
    // the dated ones.
    return [
      ...dated.sort((a, b) =>
        b.hints!.datePosted!.localeCompare(a.hints!.datePosted!),
      ),
      ...undated,
    ];
  },
  parseDetail(html, url): Vacancy {
    const requested = new URL(url);
    const id = this.externalId(requested);
    const sub = subOf(requested.hostname);
    if (!id || !sub) throw Error('Invalid selfrecruit.ge vacancy URL');
    const $ = load(html);
    const root = $('.pub-vac-text').first();
    const ogUrl = $('meta[property="og:url"]').attr('content') || '';
    let stated: URL | null = null;
    try {
      stated = new URL(ogUrl);
    } catch {
      /* No address stated. */
    }
    // A closed, removed or unknown vacancy redirects to the employer's board.
    if (
      !root.length &&
      stated?.hostname === requested.hostname &&
      stated.pathname === '/'
    )
      throw new UnavailableVacancy();
    const action = $('form#fform').attr('action') || '';
    const own = [
      stated ? this.externalId(stated) : null,
      /^\/[^/]/.test(action)
        ? this.externalId(new URL(action, `https://${requested.hostname}/`))
        : null,
    ];
    // Either mark may be absent, but one must be there and neither may name another vacancy.
    if (
      (ogUrl && own[0] !== id) ||
      (action && own[1] !== id) ||
      !own.includes(id)
    )
      throw Error('selfrecruit.ge vacancy identity missing or mismatched');

    let datePosted = '';
    let deadline = '';
    let location = '';
    let employment = '';
    // The header lines are bare <div>s between the title and the description.
    root.children('div:not([class])').each((_, el) => {
      const line = text($(el).text());
      const range = line.match(
        /^(\d{2})-(\d{2})-(\d{4})\s+-\s+(\d{2})-(\d{2})-(\d{4})$/,
      );
      if (range) {
        datePosted = day(range[3], range[2], range[1]);
        deadline = day(range[6], range[5], range[4]);
      }
      location ||= line.match(/^ლოკაცია:\s*(.+)$/)?.[1] || '';
      employment ||= line.match(/^სამუშაო განაკვეთი:\s*(.+)$/)?.[1] || '';
    });
    const canonical = this.publicUrl(id);
    return {
      title: text(root.find('.vacancy_title_inner').first().text()),
      company: names.get(sub) || '',
      city: townOf(location),
      category: '',
      // The pages have no pay field; pay written inside the description stays there.
      salary: '',
      salaryMin: null,
      currency: '',
      salaryPeriod: '',
      mode: '',
      employmentType: EMPLOYMENT[employment] || employment,
      description: cleanText(
        root.find('.pub_vac_text_detail').first().html() || '',
      ),
      facts: location
        ? [{ label: 'ლოკაცია', value: location.slice(0, 300) }]
        : [],
      // The page sets <base href="/">, so the logo's relative address starts at the root.
      logoUrl: safeLogoUrl(
        root.find('.brand-logo img').first().attr('src'),
        canonical,
      ),
      // The vacancy page is the employer's own application form, not a board's copy.
      applicationLinks: [{ label: 'განაცხადის გაგზავნა', url: canonical }],
      url,
      source: sourceNames.selfrecruit,
      datePosted,
      deadline,
    };
  },
};
