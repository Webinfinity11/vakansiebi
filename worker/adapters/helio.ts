import { sourceNames, type Vacancy } from "../../lib/types";
import { safeLogoUrl } from "../../lib/vacancy-media";
import { explicitWorkCity } from "../../lib/work-location";
import employers from "./helio-employers.json" with { type: "json" };
import { cleanText, tbilisiDate, UnavailableVacancy } from "./index";
import type { ListedLink, ListingInfo, SourceModule } from "./module";

// Helio (helio-ai.com) is a hiring system, not a job board: it has no central list of
// vacancies. Each employer has a public career board, and `helio-employers.json` names the
// boards of employers whose vacancies the catalogue already carries. Both documents are public
// JSON, served without sign-in:
//   GET https://api.helio-ai.com/apply/companies/<slug>?fetch_child_brands=true&page_id=1
//   GET https://api.helio-ai.com/apply/<token>
// The listing is one page per employer. Only the fields named in `Doc` are read; privacy
// policy text, colours, short links and internal ids are not.
//
// The source publishes no posting date, so none is stored. `status` alone does not say a
// vacancy is open: employers leave finished vacancies `active`, and most `active` ones carry
// an `end_date` in the past. Open means `active` with an `end_date` of today or later.
type Place = { city_name?: unknown; country?: unknown; is_visible?: unknown };
type Doc = {
  public_url_token?: unknown;
  status?: unknown;
  end_date?: unknown;
  job_title_local?: unknown;
  job_title_en?: unknown;
  use_english_title?: unknown;
  description?: unknown;
  company_name?: unknown;
  company_normalized_name?: unknown;
  company_logo?: unknown;
  cities?: unknown;
  branches?: unknown;
  working_schedules?: unknown;
};
type Board = { company_info?: unknown; vacancies?: unknown };

const API = "https://api.helio-ai.com/apply";
const PUBLIC_HOSTS = ["app.helio-ai.com", "www.app.helio-ai.com"];
const TOKEN = /^[a-z0-9]{16}$/;

/** Employer boards read by this source, in listing-page order. */
export const helioEmployers: readonly {
  slug: string;
  name: string;
  pages?: number;
}[] =
  employers;
/*
 * Boards read, in order: one per employer, and the further pages of the few employers whose
 * open vacancies continue past the first twenty (`pages` in the list; on 2026-12-28 eight
 * employers held 104 open vacancies there).
 */
const boards = helioEmployers.flatMap((e) =>
  Array.from({ length: e.pages || 1 }, (_, i) => ({ slug: e.slug, page: i + 1 })),
);
/** The name we already publish this employer under; the source gives the legal entity. */
const knownName = new Map(helioEmployers.map((e) => [e.slug, e.name]));


const str = (v: unknown) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
const list = <T>(v: unknown) =>
  (Array.isArray(v) ? v : []).filter(
    (item): item is T => !!item && typeof item === "object",
  );
const unique = (values: string[]) => [...new Set(values.filter(Boolean))];
function json<T>(text: string): T | null {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as T)
      : null;
  } catch {
    return null;
  }
}

// `end_date` is a timestamp without a zone ("2027-01-20T13:45:22") and it is UTC. Where the
// employer picked a closing day the value is "…T19:59:59", which is 23:59:59 in Tbilisi
// (UTC+4) — 29 of 79 vacancies read on 2026-12-28; the rest carry the time of day the
// vacancy was published, clustered at 05:00–14:00, a Tbilisi working day read in UTC. The
// deadline is therefore the Tbilisi calendar day of that UTC instant: the same day for
// 19:59:59, the next day from 20:00:00.
function endDay(value: unknown) {
  const m = str(value).match(
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.\d+)?(?:Z|\+00:00)?$/,
  );
  if (!m) return "";
  const at = new Date(`${m[1]}T${m[2]}Z`);
  return Number.isNaN(at.getTime()) ? "" : tbilisiDate(at);
}
// Helio's own career board prints every vacancy's cities, branches and schedules. The
// `show_location` / `show_branch` switches are not about that (5 of 641 listed vacancies had
// them on, 2026-12-28) and are not read; a hidden entry is `is_visible: false`.
const places = (d: Doc) =>
  list<Place>(d.cities).filter((c) => c.is_visible !== false);
const inGeorgia = (c: Place) =>
  /^(?:საქართველო|georgia)$/i.test(str(c.country));
// A place the employer typed in has country "other" — in practice a Georgian town, district
// or street ("ბაკურიანი", "დიდი დიღომი") — so it says nothing about the country.
const countryKnown = (c: Place) =>
  !!str(c.country) && !/^other$/i.test(str(c.country));
/** Work abroad: every city the vacancy names is in another country. */
function abroad(d: Doc) {
  const named = places(d);
  return (
    named.length > 0 && named.every((c) => countryKnown(c) && !inGeorgia(c))
  );
}
/** Open for applications in Georgia; the source's `active` is not enough on its own. */
function open(d: Doc) {
  const day = endDay(d.end_date);
  return d.status === "active" && !!day && day >= tbilisiDate() && !abroad(d);
}
const placeNames = (d: Doc) => unique(places(d).map((c) => str(c.city_name)));
/** The vacancy's one city, as the catalogue spells it. */
function city(d: Doc) {
  const shown = places(d).filter((c) => str(c.city_name));
  if (placeNames(d).length !== 1) return "";
  const name = str(shown[0].city_name);
  const known = explicitWorkCity({
    description: "",
    facts: [{ label: "ქალაქი", value: name }],
  });
  // A typed-in place is only a city when the catalogue knows it ("სათავო ოფისი" is not).
  return known || (inGeorgia(shown[0]) ? name : "");
}
function token(url: string) {
  const id = helio.externalId(new URL(url));
  if (!id) throw Error("Invalid Helio vacancy URL");
  return id;
}

export const helio: SourceModule = {
  config: {
    origin: "https://app.helio-ai.com",
    list: boardUrl(1),
    sitemap: null,
    // Only api.helio-ai.com is fetched; the others are where vacancy links point.
    hosts: ["api.helio-ai.com", ...PUBLIC_HOSTS, "hel-ai.com"],
  },
  /** The listing is one page per employer board, not a paged list of one board. */
  employerBoards: true,
  // hel-ai.com short codes are per-channel aliases of a vacancy, not its identity.
  externalId: (u) =>
    u.protocol === "https:" && PUBLIC_HOSTS.includes(u.hostname)
      ? (u.pathname.match(/^\/apply\/([a-z0-9]{16})$/)?.[1] ?? null)
      : null,
  publicUrl: (id) => `https://app.helio-ai.com/apply/${id}`,
  detailRequestUrl: (url) => `${API}/${token(url)}`,
  listingUrl: boardUrl,
  listingInfo: (): ListingInfo => ({
    reportedTotal: null,
    pageSize: null,
    totalPages: boards.length,
  }),
  listLinks(text): ListedLink[] {
    const board = json<Board>(text);
    if (
      !board ||
      !board.company_info ||
      typeof board.company_info !== "object" ||
      !Array.isArray(board.vacancies)
    )
      throw Error("Helio employer board data missing");
    const found = new Map<string, Doc>();
    for (const item of list<Doc>(board.vacancies)) {
      const id = str(item.public_url_token);
      if (TOKEN.test(id) && open(item) && !found.has(id)) found.set(id, item);
    }
    // Latest closing day first, which on this source is the most recently published.
    return [...found]
      .sort(
        ([a, x], [b, y]) =>
          str(y.end_date).localeCompare(str(x.end_date)) || a.localeCompare(b),
      )
      .map(([id, item]) => {
        const place = city(item);
        return {
          externalId: id,
          url: this.publicUrl(id),
          ...(place ? { hints: { city: place } } : {}),
        };
      });
  },
  parseDetail(text, url): Vacancy {
    const d = json<Doc>(text);
    if (!d || d.public_url_token !== token(url))
      throw Error("Helio vacancy data missing or mismatched");
    if (!open(d)) throw new UnavailableVacancy();

    const local = str(d.job_title_local);
    const english = str(d.job_title_en);
    const schedules = unique(
      list<{ job_type_name?: unknown; is_visible?: unknown }>(
        d.working_schedules,
      )
        .filter((s) => s.is_visible !== false)
        .map((s) => str(s.job_type_name)),
    );
    const branches = unique(
      list<{ branch_name?: unknown; is_visible?: unknown }>(d.branches)
        .filter((b) => b.is_visible !== false)
        .map((b) => str(b.branch_name)),
    );
    const place = city(d);
    return {
      title: d.use_english_title === true ? english || local : local || english,
      company:
        knownName.get(str(d.company_normalized_name)) || str(d.company_name),
      city: place,
      category: "",
      // Only a currency code is published, never a figure.
      salary: "",
      salaryMin: null,
      currency: "",
      salaryPeriod: "",
      // The schedule is the employer's free text ("10:00-18:00"), kept as a fact.
      mode: "",
      employmentType: "",
      description: cleanText(
        typeof d.description === "string" ? d.description : "",
      ),
      facts: (
        [
          // Several cities, or a place that is not a catalogue city, stay readable.
          ["ადგილმდებარეობა", place ? "" : placeNames(d).join(", ")],
          ["სამუშაო გრაფიკი", schedules.join(", ")],
          ["ფილიალი", branches.join("; ")],
        ] as const
      )
        .filter(([, value]) => value)
        .map(([label, value]) => ({ label, value })),
      logoUrl: safeLogoUrl(d.company_logo),
      // The vacancy page is the employer's own application form.
      applicationLinks: [{ label: "განაცხადის გაგზავნა", url: this.publicUrl(str(d.public_url_token)) }],
      url,
      source: sourceNames.helio,
      // The source publishes no posting date and none is invented.
      datePosted: "",
      deadline: endDay(d.end_date),
    };
  },
};

function boardUrl(page: number) {
  const board = boards[page - 1];
  if (!Number.isInteger(page) || !board)
    throw Error("Helio employer board page out of range");
  return helioBoardUrl(board.slug, board.page);
}
/**
 * One page of an employer's board. The source serves 20 vacancies a page, roughly newest
 * first, with no total and no "next" marker: a page of 20 may be followed by another, and
 * an empty `vacancies` ends the board. The listing above reads the first page only — on
 * 2026-12-28 that held 372 of the 476 open vacancies; 8 large employers had more further on.
 */
export function helioBoardUrl(slug: string, boardPage = 1) {
  if (!slug || !Number.isInteger(boardPage) || boardPage < 1)
    throw Error("Invalid Helio employer board page");
  return `${API}/companies/${encodeURIComponent(slug)}?fetch_child_brands=true&page_id=${boardPage}`;
}
