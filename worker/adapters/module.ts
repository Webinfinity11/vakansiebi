import type { Vacancy } from '../../lib/types';

/** The source says this vacancy no longer exists (removed, closed, cancelled or not a vacancy). */
export class UnavailableVacancy extends Error {
  constructor() {
    super('Source vacancy unavailable');
  }
}

/* The page parsed and the vacancy is still there — the advertiser simply wrote
   no description. Not a broken source and not a withdrawn posting: there is
   nothing here worth publishing, and there never will be unless the advertiser
   comes back and writes it. Kept apart from a structural failure so that three
   of these in a row cannot halt a healthy run, and so the scraper's red is
   still worth looking at. */
export class UnpublishableVacancy extends Error {
  constructor(reason: string) {
    super(reason);
  }
}

/** What a listing page already says about a vacancy before its detail is fetched. */
export type ListingHints = {
  /** Actual publication date printed by the source listing. */
  datePosted?: string;
  city?: string;
  /** Catalogue category the source's own classification maps to. */
  category?: string;
  /** The source's own label, kept as a visible fact. */
  categoryLabel?: string;
  salaried?: boolean;
  /** Tbilisi day the id first appeared on the newest listing pages, for a board that
      publishes no posting date. Stored once; a later listing never moves it. */
  firstListed?: string;
};
export type ListedLink = {
  externalId: string;
  url: string;
  hints?: ListingHints;
};
export type ListingInfo = {
  /** Exact source-reported listing total. Null means the source did not expose one. */
  reportedTotal: number | null;
  pageSize: number | null;
  totalPages: number | null;
};
export type SourceConfig = {
  origin: string;
  list: string;
  sitemap: string | null;
  hosts: string[];
};
/**
 * A self-contained source. Public vacancy URLs identify records and are what the catalogue
 * links to; `detailRequestUrl` maps one to the document that is actually fetched, which for a
 * JSON-backed board is its public API rather than a client-rendered page.
 */
export type SourceModule = {
  config: SourceConfig;
  /** Complete current employer board: one fetch contains every role and its details. */
  listingSnapshot?: boolean;
  /** Vacancy id from a public vacancy URL on an allowed host, or null. */
  externalId(url: URL): string | null;
  publicUrl(id: string): string;
  detailRequestUrl(url: string): string;
  listingUrl(page: number): string;
  listingInfo(text: string): ListingInfo;
  listLinks(text: string): ListedLink[];
  /** Verified closed records can explain why an otherwise valid page has no active links. */
  closedListingIds?(text: string): string[];
  /** Source-specific parse; the shared tail in `parseDetail` normalises and validates. */
  parseDetail(text: string, url: string, hints?: ListingHints): Vacancy;
  /**
   * For a small board that renews a vacancy under the same id by moving its posting date, and
   * whose listing entry is the whole record: each listed id's own document, as `parseDetail`
   * reads it. The worker then walks the whole listing and re-dates what the board re-dated.
   */
  listedDocuments?(text: string): Map<string, string>;
  /**
   * The source has no listing of its own: each "page" is the career board of one employer we
   * already know, in a fixed order. Pages are read in rotation from a stored cursor, an empty
   * board is ordinary, and one board that fails does not stop the others.
   */
  employerBoards?: boolean;
  /** Statuses, besides 404 and 410, with which this board answers for a withdrawn vacancy. */
  goneStatuses?: readonly number[];
  /** Larger JSON pages (embedded logos) need more room than an HTML page. */
  maxResponseBytes?: number;
};
