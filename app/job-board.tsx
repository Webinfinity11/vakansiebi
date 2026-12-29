"use client";
import { useUi } from "@/app/ui-language";
import { SiteFooter } from "./site-footer";
import { HeroHeading } from "./hero-heading";
import "./board-features.css";
import { VacancySections } from "./vacancy-sections";
import { VacancyStatus } from "./vacancy-status";
import { useSwipe } from "./use-swipe";
import { useAutoLoad } from "./use-auto-load";
import { RecentVacancies } from "./recent-vacancies";
import { SearchSuggest } from "./search-suggest";
import { rememberRecentSearch } from "@/lib/recent-searches";
import {
  changeSavedVacancy,
  readSavedVacancies,
  savedLimitMessage,
  subscribeSavedVacancies,
} from "@/lib/saved-vacancies";
import { englishPageCopy, englishSearchHeading } from "@/lib/ui-landings";
import { landingOf, searchHeading } from "@/lib/seo-landing";
import { nearestCity } from "@/lib/nearest-city";
import { paginationPages } from "@/lib/pagination";
import {
  vacancyCardTitle,
  vacancyCardSalary,
  vacancyCardLocation,
} from "@/lib/vacancy-card-labels";
import Link from "next/link";
import Image from "next/image";
import {
  rememberBoard,
  takeBoard,
  type BoardInitial,
} from "@/lib/board-return-cache";
import { subcategoryFor } from "@/lib/subcategories";
import { SearchFilterFields } from "./search-filter-fields";
import {
  advancedDefaults,
  employmentLabels,
  type AdvancedFilters,
} from "./advanced-filters";
import type { SearchMeta, FilterKey } from "@/lib/server/search-plan";
import { useSearchParams, usePathname } from "next/navigation";
import { englishSearchParams } from "@/lib/locale-path";
import {
  memo,
  Fragment,
  useCallback,
  useMemo,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { PublicHeader } from "./public-header";
import { JobAlertSignup } from "./job-alert-signup";
export { Brand } from "./brand";
import { formatDate } from "./vacancy-text";
import {
  vacancyPath,
  searchReturnPath as baseSearchReturnPath,
  rememberSearch,
  rememberListOrder,
  restoreSearch,
} from "@/lib/vacancy-navigation";
import {
  boardSearchKey,
  readSearch,
  readSearchPage,
  searchParams,
  listPageSize,
} from "@/lib/search-state";
import { track, trackAction } from "@/lib/analytics-client";
import {
  fetchPublicJson,
  isJobsPage,
  loadFailureAction,
  loadFailureMessage,
} from "@/lib/public-load";
import type { ActionCode } from "@/lib/analytics-actions";
import { emptySearchValue } from "@/lib/analytics-actions";
import {
  ChevronDown,
  Search,
  SlidersHorizontal,
  MapPin,
  Layers,
  BriefcaseBusiness,
  Laptop,
  Bookmark,
  Check,
  X,
  Globe2,
  ShieldCheck,
} from "lucide-react";
import { FiltersSheet } from "./filters-sheet";
import { CompanyIdentity } from "./company-identity";
import { ShortcutMark } from "./shortcut-mark";
import { useVacancyActivity } from "./use-vacancy-activity";
import { takeSwipeFilters } from "@/lib/swipe-history";
import { useSiteFeatures } from "./site-features";
import type { SearchFilters } from "@/lib/personal-space";
import type { PublicJob as Job } from "@/lib/types";
import { cityOptions } from "@/lib/cities";

import { Choice } from "./choice";
import { SelectField } from "./select-field";
export { Choice };
// Shared with the search plan, so "სხვა" means a city outside this very list.
const cities: string[] = [...cityOptions];
const dayMs = 86400000;
function daysUntil(date: string) {
  const at = Date.parse(date);
  return Number.isFinite(at) ? Math.ceil((at - Date.now()) / dayMs) : NaN;
}
/* "ახალი" has to mean new to this board, not merely dated today. A classified
   site lets an advertiser lift an old posting back to the top, and its date
   moves with it; 82 vacancies we had been carrying for over three days wore the
   badge on that strength alone. A vacancy is new when the source dates it
   within two days AND it reached us within two days. */
function within(value: string | undefined, days: number) {
  if (!value) return false;
  const at = Date.parse(value);
  const age = Date.now() - at;
  return Number.isFinite(at) && age >= -dayMs && age <= days * dayMs;
}
function isNew(job: { datePosted?: string; createdAt?: string }) {
  return within(job.datePosted, 2) && within(job.createdAt, 2);
}

/* Secondary: the same list, one vacancy at a time, with the CV sent in one tap. */
function DeckInvite({ href, onClose }: { href: string; onClose: () => void }) {
  const { ui } = useUi();
  return (
    <aside className="deck-invite" aria-label="Swipe">
      <span className="deck-invite-mark" aria-hidden="true">
        <Layers size={20} />
      </span>
      <div>
        <strong>{ui("გააგრძელე Swipe-ით")}</strong>
        <p>
          {ui("ვაკანსია ერთ ეკრანზე — გადაწიე და CV ერთი შეხებით გაეგზავნება.")}
        </p>
      </div>
      {/* Either answer ends the invitation for good: it never asks twice. */}
      <Link
        className="ds-btn ds-btn--primary"
        href={href}
        prefetch={false}
        onClick={onClose}
      >
        {ui("დაწყება")}
      </Link>
      <button
        type="button"
        className="deck-invite-close"
        aria-label={ui("დახურვა")}
        onClick={onClose}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </aside>
  );
}
/* One vacancy in the list. On a touch screen the card slides right to save; the reveal
   layer behind it names the action before the finger lifts. */
const JobCard = memo(function JobCard({
  job: j,
  index,
  arrives,
  demo,
  saved,
  seen,
  returnPath,
  onToggleSave,
  onOpen,
}: {
  job: Job;
  index: number;
  arrives: boolean;
  demo: boolean;
  saved: boolean;
  seen: boolean;
  returnPath: string;
  onToggleSave: (id: string) => void;
  onOpen: (job: Job) => void;
}) {
  const { ui, locale } = useUi();
  // Fixed when the card appears: the list the page came with stands still, later cards arrive.
  const [arriving] = useState(arrives);
  const swipe = useSwipe({
    onRight: () => onToggleSave(j.id),
  });
  const salary = vacancyCardSalary(j.salary, j.salaryPeriod, j.source, locale);
  const cardTitle = vacancyCardTitle(j.title, j.source);
  const left = j.deadline ? daysUntil(j.deadline) : NaN;
  const urgent = left >= 0 && left <= 3;
  const style: CSSProperties | undefined = swipe.dx
    ? { transform: `translateX(${swipe.dx}px)` }
    : undefined;
  // A promoted card leading the list names its own placement; its section has no heading.
  const featured = j.placement?.priority ? j.placement.tier : undefined;
  const openHref = vacancyPath(j, { preview: demo, from: returnPath });
  return (
    <div
      className="swipe-shell"
      style={
        {
          "--vacancy-delay": `${index < 8 ? index * 40 : 0}ms`,
        } as CSSProperties
      }
      data-dir={swipe.dx > 0 ? "right" : swipe.dx < 0 ? "left" : undefined}
    >
      <div className="swipe-reveal swipe-reveal-right" aria-hidden="true">
        <Bookmark size={16} /> {saved ? ui("მოხსნა") : ui("შენახვა")}
      </div>
      <article
        className={`job-card swipe-card${j.placement ? ` placement-${j.placement.tier}` : ""}`}
        data-featured={featured}
        data-arriving={arriving || undefined}
        data-long-pay={salary.length > 80 || undefined}
        data-has-pay={Boolean(salary) || undefined}
        style={style}
        data-swiping={swipe.dragging || undefined}
        {...swipe.handlers}
      >
        <div className="job-info">
          {/* The words carry it. A gem beside them read as a sticker on a shop
              window rather than as a job worth reading first. */}
          {featured === "premium" && (
            <span className="featured-label">{ui("SUPER VIP ვაკანსია")}</span>
          )}
          <div className="job-title-row">
            <Link
              className="job-title"
              lang={/[ა-ჰ]/.test(j.title) ? "ka" : undefined}
              // The full name only when the card shortens it: otherwise the tooltip repeated the
              // title and covered the company beneath it.
              title={cardTitle === j.title ? undefined : j.title}
              data-vacancy-id={j.id}
              href={openHref}
              prefetch={false}
              onClick={(event) => {
                if (swipe.suppressClick()) event.preventDefault();
              }}
              onNavigate={(event) => {
                if (swipe.suppressClick()) event.preventDefault();
                else onOpen(j);
              }}
            >
              {cardTitle}
            </Link>
            {j.placement && !j.placement.priority && (
              <span
                className={`placement-badge placement-badge-${j.placement.tier}`}
                title={ui("გამორჩეული განთავსება")}
              >
                {j.placement.tier === "premium" ? ui("SUPER VIP") : "VIP"}
              </span>
            )}
            {featured === "vip" && (
              <span className="placement-badge placement-badge-vip">
                VIP
              </span>
            )}
            {isNew(j) && <span className="job-new">{ui("ახალი")}</span>}
          </div>
          <div className="job-company">
            <CompanyIdentity
              company={j.company}
              logoUrl={j.logoUrl}
              category={j.category}
              href={j.companyPath}
              onOpen={() => onOpen(j)}
              disabled={swipe.dragging}
            />
            {!demo && <VacancyStatus seen={seen} />}
          </div>
          {salary && (
            <span className="salary card-pay-inline" title={salary}>
              {salary}
            </span>
          )}
          <div className="job-meta">
            {j.category !== "სხვა" && (
              <span className="category-tag">{ui(j.category)}</span>
            )}
            {j.city && (
              <span>
                <MapPin size={14} />
                <span className="location-text" title={ui(j.city)}>
                  {ui(vacancyCardLocation(j.city))}
                </span>
              </span>
            )}
            {j.employmentType && (
              <span
                data-usual={
                  j.employmentType === "სრული განაკვეთი" ? "" : undefined
                }
              >
                <BriefcaseBusiness size={14} />
                <span className="meta-text">{ui(j.employmentType)}</span>
              </span>
            )}
            {j.mode && (
              <span data-usual={j.mode === "ადგილზე" ? "" : undefined}>
                <Laptop size={14} />
                <span className="meta-text">{ui(j.mode)}</span>
              </span>
            )}
          </div>
        </div>
        <div className="job-conditions">
          {salary && (
            <span className="salary card-pay-column" title={salary}>
              {salary}
            </span>
          )}
          {/* Both dates read as one range. A date standing alone keeps its label, since nothing
              else would say which of the two it is; screen readers always hear the labels. */}
          {(j.datePosted || j.deadline) && (
            <span className="job-dates">
              {j.datePosted && (
                <time
                  className="job-when"
                  dateTime={j.datePosted}
                  title={ui("გამოქვეყნდა: ") + formatDate(j.datePosted, locale)}
                >
                  {/* On a phone "ახალი" sits here instead of on a line of its own. */}
                  {isNew(j) && (
                    <b className="job-when-new">{ui("ახალი")} · </b>
                  )}
                  <span className={j.deadline ? "sr-only" : undefined}>
                    {ui("გამოქვეყნდა: ")}
                  </span>
                  {formatDate(j.datePosted, locale)}
                </time>
              )}
              {j.datePosted && j.deadline && <span aria-hidden="true">–</span>}
              {j.deadline && (
                <time
                  className={`job-when${urgent ? " is-urgent" : ""}`}
                  dateTime={j.deadline}
                  title={ui("ბოლო ვადა: ") + formatDate(j.deadline, locale)}
                >
                  <span className={j.datePosted ? "sr-only" : undefined}>
                    {ui("ბოლო ვადა: ")}
                  </span>
                  {formatDate(j.deadline, locale)}
                </time>
              )}
            </span>
          )}
        </div>
        <div className="job-side">
          <div className="job-actions">
            {featured === "premium" && (
              <Link
                className="ds-btn ds-btn--primary featured-cta"
                href={openHref}
                prefetch={false}
                aria-label={ui("{0} — ვაკანსიის ნახვა", [j.title])}
                onClick={(event) => {
                  if (swipe.suppressClick()) event.preventDefault();
                }}
                onNavigate={(event) => {
                  if (swipe.suppressClick()) event.preventDefault();
                  else onOpen(j);
                }}
              >
                {ui("ვაკანსიის ნახვა")}
              </Link>
            )}
            <button
              className={`save-button ${saved ? "is-saved" : ""}`}
              aria-label={
                saved
                  ? ui("{0} — შენახულიდან წაშლა", [j.title])
                  : ui("{0} — შენახვა", [j.title])
              }
              aria-pressed={saved}
              onClick={() => onToggleSave(j.id)}
            >
              <Bookmark size={16} />
            </button>
          </div>
        </div>
      </article>
    </div>
  );
});
function VacancySkeletons({ count }: { count: number }) {
  return Array.from({ length: count }, (_, i) => (
    <div className="job-skeleton" key={i} aria-hidden="true">
      <span />
      <div>
        <i />
        <i />
        <i />
      </div>
    </div>
  ));
}

export default function JobBoard({
  initial,
  pendingInitial = false,
  alertsEnabled = false,
}: {
  initial?: BoardInitial;
  pendingInitial?: boolean;
  alertsEnabled?: boolean;
} = {}) {
  const { ui, locale, localHref } = useUi();
  const searchReturnPath = useCallback(
    (...args: Parameters<typeof baseSearchReturnPath>) =>
      localHref(baseSearchReturnPath(...args)),
    [localHref],
  );
  const queryParams = useSearchParams();
  const pathname = usePathname();
  const params = englishSearchParams(pathname, new URLSearchParams(queryParams.toString()));
  const demo = params.get("preview") === "1";
  // The admin's preview of the board is not a reader using it.
  const act = useCallback(
    (code: ActionCode) => {
      if (!demo) trackAction(code);
    },
    [demo],
  );
  const [initialSearch] = useState(() =>
    readSearch(new URLSearchParams(params.toString())),
  );
  const [seed] = useState(() =>
    initial?.key ===
      boardSearchKey(initialSearch, {
        preview: demo,
        savedOnly: params.get("saved") === "1",
      }) && initial.page === readSearchPage(params)
      ? initial
      : null,
  );
  const activity = useVacancyActivity();
  const searchBeforeSaved = useRef<SearchFilters | null>(null);
  const [loadedResult, setLoadedResult] = useState({
    key: seed?.key || "",
    page: seed?.page || 0,
    path: seed ? searchReturnPath(initialSearch, seed.page) : "",
    search: initialSearch,
  });
  const [jobs, setJobs] = useState<Job[]>(seed?.jobs || []),
    [loading, setLoading] = useState(!seed),
    [error, setError] = useState("");
  const settledRequest = useRef(
    seed ? JSON.stringify([seed.key, seed.page, 0]) : "",
  );
  const [restoreReady, setRestoreReady] = useState(false);
  const [restoredSnapshot, setRestoredSnapshot] = useState(false);
  // The vacancies in the page's own HTML stand still; only later ones arrive with a movement.
  const [firstIds] = useState(() => new Set(seed?.jobs.map(({ id }) => id)));
  const visibleJobs = jobs;
  /* One invitation into the quick-choice deck, after the fourth vacancy,
     until the reader closes it. */
  const [deckInviteClosed, setDeckInviteClosed] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        setDeckInviteClosed(!!localStorage.getItem("jobx-deck-invite-closed"));
      } catch {}
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const closeDeckInvite = useCallback(() => {
    setDeckInviteClosed(true);
    try {
      localStorage.setItem("jobx-deck-invite-closed", "1");
    } catch {}
  }, []);
  /* The field shows every keystroke; the results, the address and the search history
     follow the word once the reader pauses, so a half-typed word never runs a search. */
  const [query, setQuery] = useState(initialSearch.query),
    [settledQuery, setSettledQuery] = useState(initialSearch.query),
    [city, setCity] = useState(initialSearch.city),
    [category, setCategoryValue] = useState(initialSearch.category),
    [source, setSource] = useState(initialSearch.source),
    [paid, setPaid] = useState(initialSearch.paid),
    [remote, setRemote] = useState(initialSearch.remote),
    [sort, setSort] = useState(initialSearch.sort);
  const [subcategory, setSubcategory] = useState(
    initialSearch.subcategory || "",
  );
  const setCategory = (value: string) => {
    setCategoryValue(value);
    setSubcategory("");
  };
  const [advanced, setAdvanced] = useState<AdvancedFilters>(
    () =>
      Object.fromEntries(
        Object.keys(advancedDefaults).map((key) => [
          key,
          initialSearch[key as keyof AdvancedFilters],
        ]),
      ) as AdvancedFilters,
  );
  /* Descriptions are searched for the word they were asked for. Title matches
     lead that list anyway, so there is no way back to offer; a new word starts
     with titles again and offers the descriptions once more. */
  const deepQuery = useRef(initialSearch.query.trim());
  useEffect(() => {
    if (query.trim() === deepQuery.current) return;
    deepQuery.current = query.trim();
    setAdvanced((current) =>
      current.deep ? { ...current, deep: false } : current,
    );
  }, [query]);
  const currentSearch: SearchFilters = {
    query: settledQuery,
    city,
    category,
    subcategory,
    source,
    paid,
    remote,
    sort,
    ...advanced,
  };
  /* A list of one category, one city or remote work is a page in its own right —
     it is what a reader searched for on Google — so it says its own name where
     the site's tagline otherwise stands. It names the list on screen, not the
     word still being typed: a heading that changed mid-word pushed the search
     box down under the reader's thumb. */
  const landing = landingOf(loadedResult.search);
  // Any list is named in full, several conditions too; long names scroll.
  const heading =
    locale === "en"
      ? englishSearchHeading(loadedResult.search)
      : searchHeading(loadedResult.search);
  const [searchMeta, setSearchMeta] = useState<SearchMeta | null>(
    seed?.search || null,
  );
  const [companyLinksPending, setCompanyLinksPending] = useState(
    seed?.companyLinksPending || false,
  );
  const [filtersOpen, setFiltersOpen] = useState(false),
    [savedOnly, setSavedOnly] = useState(params.get("saved") === "1"),
    [saved, setSaved] = useState<string[]>([]),
    [storageReady, setStorageReady] = useState(false),
    [feedback, setFeedback] = useState(""),
    [retry, setRetry] = useState(0);
  const [unavailable, setUnavailable] = useState<
    { id: string; title: string; company: string; expired: boolean }[]
  >([]);
  const [mobileDraft, setMobileDraft] = useState<SearchFilters | null>(null);
  const [pageState, setPageState] = useState(() => ({
      key: boardSearchKey(initialSearch, { savedOnly, preview: demo }),
      page: readSearchPage(params),
    })),
    [total, setTotal] = useState(seed?.total || 0),
    [pages, setPages] = useState(seed?.pages || 0);
  /* "მეტის ჩვენება" appends pages after the one in the URL; `through` is the last one shown. */
  const [loadedState, setLoadedState] = useState({
    key: seed?.key || "",
    through: seed?.page || 0,
  });
  const [appendPage, setAppendPage] = useState<{
    key: string;
    page: number;
  } | null>(null);
  const [appendError, setAppendError] = useState("");
  const filterKey = `${boardSearchKey(currentSearch, {
    savedOnly,
    saved,
    preview: demo,
  })}`;
  const page = pageState.key === filterKey ? pageState.page : 1;
  const loadedThrough =
    loadedState.key === filterKey ? Math.max(page, loadedState.through) : page;
  const appending = appendPage?.key === filterKey;
  const resultsPending =
    !error &&
    (loading || loadedResult.key !== filterKey || loadedResult.page !== page);
  const features = useSiteFeatures();
  const showDeckInvite =
    features.swipe && !demo && !savedOnly && !deckInviteClosed;
  const savedSet = useMemo(() => new Set(saved), [saved]);
  const seenSet = useMemo(() => new Set(activity.seen), [activity.seen]);
  const savedFilter = savedOnly ? saved.join(",") : "";
  /* A filter picked from the sidebar far down the list left the reader where
     they were: in the middle of a different list, with the next page loading
     under them. A changed search starts at the top of its results. Hiding a
     vacancy or saving one is not a new search and keeps the place. */
  const searchKey = `${searchParams(currentSearch)}|${savedOnly}`;
  const shownSearchKey = useRef(searchKey);
  useEffect(() => {
    if (shownSearchKey.current === searchKey) return;
    shownSearchKey.current = searchKey;
    const results = document.getElementById("results");
    if (!results || results.getBoundingClientRect().top >= 0) return;
    results.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  }, [searchKey]);
  const activeCount = [
    query,
    city === "ყველა" ? "" : city,
    category === "ყველა" ? "" : category,
    subcategory,
    source === "ყველა" ? "" : source,
    paid,
    remote,
    advanced.salaryPeriod === "day" ||
      advanced.salaryFrom !== null ||
      advanced.salaryTo !== null,
    advanced.employment !== "all",
    advanced.entryLevel,
    advanced.postedWithin,
  ].filter(Boolean).length;
  useEffect(() => {
    const read = () => {
      try {
        setSaved(readSavedVacancies(localStorage));
      } catch {}
      setStorageReady(true);
    };
    const timer = setTimeout(read, 0);
    const unsubscribe = subscribeSavedVacancies(read);
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, []);
  useEffect(() => {
    if (pendingInitial || !activity.ready || (savedOnly && !storageReady))
      return;
    const controller = new AbortController();
    const requestKey = JSON.stringify([filterKey, page, retry]);
    const timer = setTimeout(() => {
      setRestoreReady(true);
      setLoading(true);
      setError("");
      const requested: SearchFilters = {
        query: settledQuery,
        city,
        category,
        subcategory,
        source,
        paid,
        remote,
        sort,
        ...advanced,
      };
      const p = searchParams(requested);
      p.set("page", String(page));
      p.set("summary", "1");
      p.set("preview", demo ? "1" : "0");
      if (savedOnly) p.set("ids", savedFilter);
      const address = searchParams({
        query: settledQuery,
        city,
        category,
        subcategory,
        source,
        paid,
          remote,
          sort,
          ...advanced,
        });
        if (demo) address.set("preview", "1");
        if (savedOnly) address.set("saved", "1");
        if (page > 1) address.set("page", String(page));
        /* Keep the entry's state: it holds the router's own record of this
           history position. Replacing it with null left the entry looking like
           a foreign page, so returning to it by the phone's back gesture forced
           a full reload and cost the reader their place in the back stack —
           one more press and the site was gone. Only the address changes here. */
        window.history.replaceState(
          window.history.state,
          "",
          localHref("/" + (address.size ? "?" + address.toString() : "")),
        );
        const cached =
          retry === 0 && !savedOnly && !demo
            ? takeBoard(filterKey, page)
            : null;
        if (cached) {
          setRestoredSnapshot(true);
          settledRequest.current = requestKey;
          setJobs(cached.jobs);
          setCompanyLinksPending(
            cached.companyLinksPending ??
              cached.jobs.some((job) => !job.companyPath),
          );
          setTotal(cached.total);
          setPages(cached.pages);
          setSearchMeta(cached.search);
          setLoadedResult({
            key: filterKey,
            page,
            path: cached.path,
            search: requested,
          });
          setLoadedState({ key: filterKey, through: cached.through });
          setAppendPage(null);
          setAppendError("");
          setLoading(false);
          return;
        }
        // Storage readiness can rerun this effect. A matching SSR seed (or a
        // completed request) already supplies this page; hidden IDs change the key.
        if (settledRequest.current === requestKey) {
          setLoading(false);
          return;
        }
        void fetchPublicJson("/api/jobs?" + p, {
          signal: controller.signal,
          valid: isJobsPage,
        })
          .then((d) => {
            if (!controller.signal.aborted) {
              setRestoredSnapshot(false);
              settledRequest.current = requestKey;
              setJobs(d.jobs);
              setCompanyLinksPending(d.companyLinksPending === true);
              setSearchMeta(d.search);
              setLoadedResult({
                key: filterKey,
                page,
                path: searchReturnPath(requested, page, savedOnly, demo),
                search: requested,
              });
              setLoadedState({ key: filterKey, through: page });
              setAppendPage(null);
              setAppendError("");
              setTotal(d.total);
              setPages(d.pages);
              setUnavailable(Array.isArray(d.unavailable) ? d.unavailable : []);
              /* A shared or remembered link can name a page the list no longer has, once vacancies
                 have expired. Asking for page 500 of 441 answered "no vacancies found" over 8,806
                 of them; the board moves to the last page that exists instead. */
              if (d.pages > 0 && page > d.pages)
                setPageState({ key: filterKey, page: d.pages });
            }
          })
          .catch((e) => {
            if (controller.signal.aborted) return;
            setError(loadFailureMessage(e));
            act(loadFailureAction("results", e));
          })
          .finally(() => {
            if (!controller.signal.aborted) setLoading(false);
          });
      }, 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    settledQuery,
    city,
    category,
    subcategory,
    source,
    paid,
    remote,
    sort,
    advanced,
    page,
    demo,
    savedOnly,
    savedFilter,
    storageReady,
    filterKey,
    retry,
    activity.ready,
    pendingInitial,
    act,
    localHref,
    searchReturnPath,
  ]);
  useEffect(() => {
    if (!appendPage || appendPage.key !== filterKey || resultsPending) return;
    const controller = new AbortController();
    const p = searchParams({
      query,
      city,
      category,
      subcategory,
      source,
      paid,
      remote,
      sort,
      ...advanced,
    });
    p.set("page", String(appendPage.page));
    p.set("summary", "1");
    p.set("preview", demo ? "1" : "0");
    if (savedOnly) p.set("ids", savedFilter);
    void fetchPublicJson("/api/jobs?" + p, {
      signal: controller.signal,
      valid: isJobsPage,
    })
      .then((d) => {
        if (controller.signal.aborted) return;
        setJobs((prev) => {
          const ids = new Set(prev.map((job) => job.id));
          return [
            ...prev,
            ...(d.jobs as Job[]).filter((job) => {
              if (ids.has(job.id)) return false;
              ids.add(job.id);
              return true;
            }),
          ];
        });
        setCompanyLinksPending(
          (previous) => previous || d.companyLinksPending === true,
        );
        setTotal(d.total);
        setPages(d.pages);
        setLoadedState({ key: filterKey, through: appendPage.page });
        setAppendPage(null);
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        setAppendError(loadFailureMessage(e));
        act(loadFailureAction("more", e));
        setAppendPage(null);
      });
    return () => controller.abort();
  }, [
    appendPage,
    filterKey,
    resultsPending,
    query,
    city,
    category,
    subcategory,
    source,
    paid,
    remote,
    sort,
    advanced,
    demo,
    savedOnly,
    savedFilter,
    act,
  ]);
  useEffect(() => {
    if (!companyLinksPending || resultsPending || demo || !jobs.length) return;
    const missing = jobs.filter((job) => !job.companyPath).map((job) => job.id);
    if (!missing.length) return;
    const controller = new AbortController();
    const batches: string[][] = [];
    for (let i = 0; i < missing.length; i += 100)
      batches.push(missing.slice(i, i + 100));
    void Promise.all(
      batches.map(async (ids) => {
        const response = await fetch(
          "/api/company-links?ids=" + ids.join(","),
          { signal: controller.signal },
        );
        if (!response.ok) throw Error("company-links");
        return (await response.json()).links as Record<string, string | null>;
      }),
    )
      .then((results) => {
        if (controller.signal.aborted) return;
        const links = Object.assign({}, ...results) as Record<
          string,
          string | null
        >;
        setJobs((current) =>
          current.map((job) =>
            links[job.id] ? { ...job, companyPath: links[job.id]! } : job,
          ),
        );
        setCompanyLinksPending(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setCompanyLinksPending(false);
      });
    return () => controller.abort();
  }, [companyLinksPending, resultsPending, demo, jobs]);
  const loadMore = useCallback(() => {
    if (appending || resultsPending || loadedThrough >= pages) return;
    if (loadedThrough - page >= 49) {
      setPageState({ key: filterKey, page: loadedThrough + 1 });
      document
        .getElementById("results")
        ?.scrollIntoView({ behavior: "instant" });
      return;
    }
    setAppendError("");
    setAppendPage({ key: filterKey, page: loadedThrough + 1 });
  }, [
    appending,
    resultsPending,
    loadedThrough,
    pages,
    filterKey,
    page,
    setAppendPage,
  ]);
  const nextPageTarget = useRef<HTMLDivElement>(null);
  const resumeAutoLoad = useAutoLoad(
    nextPageTarget,
    restoreReady &&
      !appending &&
      !resultsPending &&
      !error &&
      !appendError &&
      !filtersOpen &&
      loadedThrough - page < 49 &&
      loadedThrough < pages,
    // Not counted: the list loading on as the reader scrolls is no decision of theirs.
    loadMore,
  );
  const commitQuery = (value: string) => {
    setQuery(value);
    setSettledQuery(value);
  };
  useEffect(() => {
    if (query === settledQuery) return;
    const timer = setTimeout(() => setSettledQuery(query), 400);
    return () => clearTimeout(timer);
  }, [query, settledQuery]);
  const applySearch = (filters: SearchFilters) => {
    setPageState({ key: "", page: 1 });
    commitQuery(filters.query);
    setCity(filters.city);
    setCategory(filters.category);
    setSubcategory(filters.subcategory || "");
    setSource(filters.source);
    setPaid(filters.paid);
    setRemote(filters.remote);
    setSort(filters.sort);
    setAdvanced({
      salaryPeriod: filters.salaryPeriod,
      salaryFrom: filters.salaryFrom,
      salaryTo: filters.salaryTo,
      employment: filters.employment,
      entryLevel: filters.entryLevel,
      postedWithin: filters.postedWithin,
      deep: filters.deep,
    });
    setSavedOnly(false);
    document.getElementById("results")?.scrollIntoView({ behavior: "smooth" });
  };
  // Back from /swipe lands on the old address; take the deck's newer filters.
  useEffect(() => {
    const t = setTimeout(() => {
      const current = searchParams(
        readSearch(new URLSearchParams(window.location.search)),
      ).toString();
      const next = takeSwipeFilters(window.sessionStorage, current);
      if (next !== null) applySearch(readSearch(new URLSearchParams(next)));
    }, 0);
    return () => clearTimeout(t);
    // Once per visit to the list.
  }, []);
  const reset = () => {
    commitQuery("");
    setCity("ყველა");
    setCategory("ყველა");
    setSource("ყველა");
    setPaid(false);
    setRemote(false);
    setAdvanced(advancedDefaults);
  };
  const openSaved = () => {
    if (!savedOnly) {
      act("saved_open");
      searchBeforeSaved.current = currentSearch;
      reset();
      setSort("უახლესი");
      setPageState({ key: "", page: 1 });
      setSavedOnly(true);
    }
    document.getElementById("results")?.scrollIntoView({ behavior: "smooth" });
  };
  const openVacancies = () => {
    if (savedOnly && searchBeforeSaved.current) {
      applySearch(searchBeforeSaved.current);
      searchBeforeSaved.current = null;
    } else {
      setSavedOnly(false);
      document
        .getElementById("results")
        ?.scrollIntoView({ behavior: "smooth" });
    }
  };
  const resetFilters = () => {
    act("reset_filters");
    reset();
  };
  const relaxFilter = (key: FilterKey) => {
    if (key === "query") commitQuery("");
    if (key === "city") setCity("ყველა");
    if (key === "category") setCategory("ყველა");
    if (key === "subcategory") setSubcategory("");
    if (key === "source") setSource("ყველა");
    if (key === "paid") setPaid(false);
    if (key === "remote") setRemote(false);
    if (key === "salary")
      setAdvanced({
        ...advanced,
        salaryPeriod: "month",
        salaryFrom: null,
        salaryTo: null,
      });
    if (key === "employment") setAdvanced({ ...advanced, employment: "all" });
    if (key === "entryLevel") setAdvanced({ ...advanced, entryLevel: false });
    if (key === "postedWithin") setAdvanced({ ...advanced, postedWithin: 0 });
  };
  const [saveNotice, setSaveNotice] = useState<{
    id: string;
    wasSaved: boolean;
  } | null>(null);
  const toggleSave = useCallback(
    async (id: string) => {
      try {
        const { ids, wasSaved, limited } = await changeSavedVacancy(id);
        setSaved(ids);
        if (limited) {
          setSaveNotice(null);
          setFeedback(savedLimitMessage);
          return;
        }
        if (!wasSaved) track("save", id);
        else act("unsave");
        setFeedback("");
        setSaveNotice({
          id,
          wasSaved,
        });
      } catch {
        setSaveNotice(null);
        setFeedback("ბრაუზერმა შენახვა ვერ შეძლო.");
      }
    },
    [act, setSaveNotice, setFeedback],
  );
  const undoSave = async () => {
    if (!saveNotice) return;
    const { id, wasSaved } = saveNotice;
    try {
      const { ids, limited } = await changeSavedVacancy(id, wasSaved);
      setSaved(ids);
      if (limited) {
        setFeedback(savedLimitMessage);
        return;
      }
      setSaveNotice(null);
      act("undo_save");
      setFeedback("ცვლილება გაუქმებულია");
    } catch {
      setFeedback("ბრაუზერმა ცვლილება ვერ გააუქმა. სცადე ხელახლა.");
    }
  };
  function paginate(next: number) {
    setPageState({ key: filterKey, page: next });
    document
      .getElementById("results")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  /* A search counts once the reader has stopped typing it and its results are on screen, so
     "გა", "გაყ" and "გაყი" on the way to a word are not three searches. Each distinct query/filter combination is
     counted once per board visit, and a search that found nothing is also counted as such. */
  const trackedSearches = useRef(new Set<string>());
  // Any condition beyond the words themselves: a city, a category, remote work, pay…
  const searchNarrowed = [...searchParams(currentSearch).keys()].some(
    (name) => !["q", "sort", "deep"].includes(name),
  );
  useEffect(() => {
    const settled = query.trim();
    // A search inside the saved list is not a search of the catalogue, and finding nothing
    // there says nothing about what the site is missing.
    if (demo || savedOnly || resultsPending || error || settled.length < 2)
      return;
    const timer = setTimeout(() => {
      const key = filterKey;
      // Recent history must move a repeated successful query to the front even
      // when analytics already counted that query during this board visit.
      if (total > 0) rememberRecentSearch(settled);
      if (trackedSearches.current.has(key)) return;
      trackedSearches.current.add(key);
      track("search", settled);
      if (total === 0)
        track("search_empty", emptySearchValue(settled, searchNarrowed));
    }, 1500);
    return () => clearTimeout(timer);
  }, [
    query,
    total,
    resultsPending,
    error,
    filterKey,
    demo,
    savedOnly,
    searchNarrowed,
  ]);
  /* Counts which filter the reader changed — only its name, once it has settled — so the admin
     can see which filters are actually used. The values chosen are not sent. */
  const filterSnapshot = JSON.stringify({ ...currentSearch, query: "" });
  const trackedFilters = useRef(filterSnapshot);
  useEffect(() => {
    if (demo || trackedFilters.current === filterSnapshot) return;
    const timer = setTimeout(() => {
      const before = JSON.parse(trackedFilters.current) as Record<
        string,
        unknown
      >;
      const after = JSON.parse(filterSnapshot) as Record<string, unknown>;
      trackedFilters.current = filterSnapshot;
      for (const key of Object.keys(after))
        if (JSON.stringify(before[key]) !== JSON.stringify(after[key]))
          track("filter", key);
    }, 1500);
    return () => clearTimeout(timer);
  }, [filterSnapshot, demo]);
  const initialPageRestored = useRef(false);
  useEffect(() => {
    if (!storageReady || !activity.ready || initialPageRestored.current) return;
    const timer = setTimeout(() => {
      initialPageRestored.current = true;
      const requestedPage = readSearchPage(params);
      const initialPage =
        seed?.key === filterKey && seed.pages > 0
          ? Math.min(requestedPage, seed.pages)
          : requestedPage;
      if (initialPage > 1) setPageState({ key: filterKey, page: initialPage });
    }, 0);
    return () => clearTimeout(timer);
  }, [storageReady, activity.ready, filterKey, params, seed]);
  const returnPath = searchReturnPath(currentSearch, page, savedOnly, demo);
  const openContext = useRef({
    loadedResult,
    loadedState,
    jobs,
    total,
    pages,
    searchMeta,
    companyLinksPending,
  });
  useEffect(() => {
    openContext.current = {
      loadedResult,
      loadedState,
      jobs,
      total,
      pages,
      searchMeta,
      companyLinksPending,
    };
  }, [
    loadedResult,
    loadedState,
    jobs,
    total,
    pages,
    searchMeta,
    companyLinksPending,
  ]);
  const searchRestored = useRef(false);
  const openJob = useCallback(
    (job: Job) => {
      // Not counted here: the vacancy page counts every opening as a view.
      searchRestored.current = false;
      const context = openContext.current;
      rememberBoard({
        key: context.loadedResult.key,
        page: context.loadedResult.page,
        through: context.loadedState.through,
        path: context.loadedResult.path,
        jobs: context.jobs,
        total: context.total,
        pages: context.pages,
        search: context.searchMeta,
        companyLinksPending: context.companyLinksPending,
      });
      rememberListOrder(context.loadedResult.path, context.jobs);
      rememberSearch(
        context.loadedResult.path,
        job.id,
        context.loadedResult.page,
        context.loadedState.through,
      );
      /* Opening a vacancy is not the same as having read it. Marking it here
         stamped "ნანახია" onto the card under the reader's own finger, before
         the vacancy had even appeared; the vacancy's own page marks it once the
         reader has stayed a moment, so the badge is waiting for them when they
         come back and never flickers on the way out. */
    },
    [],
  );
  useEffect(() => {
    if (
      !restoreReady ||
      resultsPending ||
      error ||
      !storageReady ||
      searchRestored.current
    )
      return;
    const position = restoreSearch(returnPath);
    if (!position) return;
    if (position.page !== page) return;
    // Pages appended with "load more" before leaving are fetched again, one at a time, first.
    if (
      Math.min(position.loadedThrough, pages) > loadedThrough &&
      !appendError
    ) {
      if (appending) return;
      const next = loadedThrough + 1;
      const timer = setTimeout(
        () => setAppendPage({ key: filterKey, page: next }),
        0,
      );
      return () => clearTimeout(timer);
    }
    if (appending) return;
    const frame = requestAnimationFrame(() => {
      // A cancelled frame has not restored anything. Mark completion only when
      // the scroll runs, including after React reactivates a retained page.
      searchRestored.current = true;
      const anchor = document.querySelector<HTMLAnchorElement>(
        `[data-vacancy-id="${position.id}"]`,
      );
      const top =
        anchor && position.anchorOffset !== undefined
          ? window.scrollY +
            anchor.getBoundingClientRect().top -
            position.anchorOffset
          : position.top;
      window.scrollTo({ top: Math.max(0, top), behavior: "instant" });
      anchor?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [
    restoreReady,
    resultsPending,
    error,
    storageReady,
    returnPath,
    pages,
    page,
    filterKey,
    loadedThrough,
    appending,
    appendError,
  ]);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [canLocate, setCanLocate] = useState(false);
  const [locating, setLocating] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setCanLocate("geolocation" in navigator), 0);
    return () => clearTimeout(timer);
  }, []);
  /* Only runs when the visitor chooses the location option; never asks on page load. */
  const locate = () => {
    if (locating || !("geolocation" in navigator)) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const nearest = nearestCity(
          position.coords.latitude,
          position.coords.longitude,
        );
        const km = Math.round(nearest.km);
        setCity(nearest.city);
        setFeedback(
          km > 80
            ? `უახლოესი ქალაქი სიაში: ${nearest.city} (${km} კმ)`
            : `ქალაქი: ${nearest.city} · ${km} კმ`,
        );
        setLocating(false);
      },
      () => {
        setFeedback("მდებარეობა მიუწვდომელია. აირჩიე ქალაქი ხელით.");
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 600000 },
    );
  };
  const renderFilters = (prefix: string) => (
    <SearchFilterFields
      value={prefix === "mobile" && mobileDraft ? mobileDraft : currentSearch}
      onChange={
        prefix === "mobile"
          ? setMobileDraft
          : (next) => {
              setCity(next.city);
              setCategoryValue(next.category);
              setSubcategory(next.subcategory || "");
              setPaid(next.paid);
              setRemote(next.remote);
              setAdvanced({
                salaryPeriod: next.salaryPeriod,
                salaryFrom: next.salaryFrom,
                salaryTo: next.salaryTo,
                employment: next.employment,
                entryLevel: next.entryLevel,
                postedWithin: next.postedWithin,
                deep: next.deep,
              });
            }
      }
      prefix={prefix}
      facets={prefix === "desktop" && !resultsPending ? searchMeta : null}
      orderingFacets={searchMeta}
      hasShortcuts={prefix === "desktop"}
      showSubcategories={
        !resultsPending ||
        loadedResult.search.category === currentSearch.category
      }
      onReset={resetFilters}
      activeCount={activeCount}
    />
  );
  return (
    <div className="board-shell editorial-board crafted-board refined-board">
      <a className="skip-link" href="#results">
        {ui("ვაკანსიებზე გადასვლა")}
      </a>
      <PublicHeader
        savedCount={saved.length}
        savedOnly={savedOnly}
        /* The field is right below the masthead here; two searches on one
           screen made the reader choose between identical doors. */
        showSearch={savedOnly}
        onVacancies={() => {
          reset();
          setSavedOnly(false);
          searchBeforeSaved.current = null;
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
        onSaved={openSaved}
        onSearch={() => {
          if (savedOnly) openVacancies();
          searchInputRef.current?.focus({ preventScroll: true });
          document
            .getElementById("search-heading")
            ?.scrollIntoView({ behavior: "smooth" });
        }}
      />
      {demo && (
        <div className="preview-banner">
          <ShieldCheck size={16} />
          <span>
            {ui("ადმინის წინასწარი ნახვა — გამოუქვეყნებელი ვაკანსიებიც ჩანს")}
          </span>
          <Link href="/admin">{ui("ადმინში დაბრუნება")}</Link>
        </div>
      )}
      <main>
        <section
          className="hero discovery-hero"
          aria-labelledby="search-heading"
        >
          <div className="hero-brand-clip" aria-hidden="true">
            {/* The mark is the mobile LCP element: as an image it is found in the
                HTML, preloaded and served as a sized WebP, not a late CSS PNG. */}
            <Image
              className="hero-brand-art"
              src="/brand/jobx-mark.png"
              alt=""
              width={690}
              height={535}
              sizes="(max-width: 760px) 215px, (max-width: 1280px) 280px, 360px"
              preload
              fetchPriority="high"
            />
          </div>
          <div className="hero-inner">
            <div className="hero-copy">
              {/* The pending shell and the streamed board are both in the
                  server HTML; only the real board may carry the page's h1. */}
              {heading ? (
                <HeroHeading text={heading} shell={pendingInitial} />
              ) : pendingInitial ? (
                <div className="hero-title">
                  {locale === "en" ? englishPageCopy.home.headingLead : ui("ვაკანსიები ")}
                  <em>{locale === "en" ? englishPageCopy.home.headingEmphasis : ui("საქართველოში")}</em>
                </div>
              ) : (
                <h1 id="search-heading">
                  {locale === "en" ? englishPageCopy.home.headingLead : ui("ვაკანსიები ")}
                  <em>{locale === "en" ? englishPageCopy.home.headingEmphasis : ui("საქართველოში")}</em>
                </h1>
              )}
            </div>
          </div>
          <div className="hero-search-wrap">
            <div className="search-panel">
              <search aria-label={ui("ვაკანსიის ძებნა")}>
                <form
                  className="searchbar"
                  onSubmit={(e) => {
                    e.preventDefault();
                    commitQuery(query);
                    (document.activeElement as HTMLElement | null)?.blur();
                    document.getElementById("results")?.scrollIntoView({
                      behavior: window.matchMedia(
                        "(prefers-reduced-motion: reduce)",
                      ).matches
                        ? "auto"
                        : "smooth",
                    });
                  }}
                >
                  <div className="search-query-field">
                    <Search size={20} aria-hidden="true" />
                    <input
                      type="search"
                      enterKeyHint="search"
                      autoComplete="off"
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      aria-label={ui("მოძებნე ვაკანსია ან კომპანია")}
                      maxLength={200}
                      placeholder={ui("პოზიცია ან კომპანია")}
                      value={query}
                      ref={searchInputRef}
                      role="combobox"
                      aria-autocomplete="list"
                      aria-expanded={false}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                    {query && (
                      <button
                        type="button"
                        className="clear-search"
                        aria-label={ui("საძიებო ტექსტის გასუფთავება")}
                        onPointerDown={(event) => event.preventDefault()}
                        onClick={() => {
                          commitQuery("");
                          searchInputRef.current?.focus();
                        }}
                      >
                        <X size={16} aria-hidden="true" />
                      </button>
                    )}
                    <SearchSuggest
                      query={query}
                      inputRef={searchInputRef}
                      listId="search-suggest"
                      onPick={(value) => {
                        act("suggest_pick");
                        commitQuery(value);
                        searchInputRef.current?.blur();
                        document.getElementById("results")?.scrollIntoView({
                          behavior: window.matchMedia(
                            "(prefers-reduced-motion: reduce)",
                          ).matches
                            ? "auto"
                            : "smooth",
                        });
                      }}
                    />
                  </div>
                  <div className="search-city">
                    <MapPin size={16} />
                    <Choice
                      label={ui("ყველა ქალაქი")}
                      value={city}
                      onChange={setCity}
                      options={cities}
                      onLocate={canLocate ? locate : undefined}
                      locating={locating}
                    />
                  </div>
                  <button
                    className="primary"
                    type="submit"
                    aria-label={ui("მოძებნე ვაკანსია")}
                  >
                    <span className="search-label-full">
                      {ui("მოძებნე ვაკანსია")}
                    </span>
                    <span className="search-label-short" aria-hidden="true">
                      {ui("ძებნა")}
                    </span>
                  </button>
                </form>
              </search>
            </div>
          </div>
        </section>
        <section
          className="discovery-shortcuts"
          aria-label={ui("სწრაფი არჩევანი")}
        >
          <button
            className="discovery-shortcut"
            aria-pressed={advanced.salaryPeriod === "day"}
            onClick={() =>
              setAdvanced({
                ...advanced,
                salaryPeriod: advanced.salaryPeriod === "day" ? "month" : "day",
                salaryFrom: null,
                salaryTo: null,
              })
            }
          >
            <ShortcutMark kind="daily" />
            <strong>{ui("დღიური ანაზღაურება")}</strong>
          </button>
          <button
            className="discovery-shortcut"
            aria-pressed={remote}
            onClick={() => setRemote(!remote)}
          >
            <ShortcutMark kind="remote" />
            <strong>{ui("დისტანციური")}</strong>
          </button>
          <button
            className="discovery-shortcut"
            aria-pressed={advanced.entryLevel}
            onClick={() =>
              setAdvanced({ ...advanced, entryLevel: !advanced.entryLevel })
            }
          >
            <ShortcutMark kind="entry" />
            <strong>{ui("გამოცდილების გარეშე")}</strong>
          </button>
          <button
            className="discovery-shortcut"
            aria-pressed={paid}
            onClick={() => setPaid(!paid)}
          >
            <ShortcutMark kind="salary" />
            <strong>{ui("ხელფასი მითითებულია")}</strong>
          </button>
          <button
            className="discovery-shortcut discovery-shortcut-employment"
            aria-pressed={advanced.employment === "part-time"}
            onClick={() =>
              setAdvanced({
                ...advanced,
                employment:
                  advanced.employment === "part-time" ? "all" : "part-time",
              })
            }
          >
            <ShortcutMark kind="part-time" />
            <strong>{ui("ნახევარი განაკვეთი")}</strong>
          </button>
          <button
            className="discovery-shortcut discovery-shortcut-employment"
            aria-pressed={advanced.employment === "internship"}
            onClick={() =>
              setAdvanced({
                ...advanced,
                employment:
                  advanced.employment === "internship" ? "all" : "internship",
              })
            }
          >
            <ShortcutMark kind="internship" />
            <strong>{ui("სტაჟირება")}</strong>
          </button>
        </section>
        <div className="page board-page">
          <div className="workspace">
            <aside className="filters desktop-filters">
              {renderFilters("desktop")}
            </aside>
            <section
              id="results"
              className="results"
              aria-busy={resultsPending}
            >
              <div className="results-toolbar">
                <div className="results-head">
                  <div>
                    <div className="results-title-row">
                      <h2>
                        {savedOnly
                          ? ui("შენახული ვაკანსიები")
                          : ui("ვაკანსიები")}
                        <span className="result-count">
                          {resultsPending ? (
                            <span
                              className="ds-skeleton result-count-skeleton"
                              aria-label={ui("იტვირთება")}
                            />
                          ) : (
                            total
                          )}
                        </span>
                      </h2>
                      {/* Beside the count: where the list is, not a row above it. */}
                      {!demo && activity.recent.length > 0 && (
                        <RecentVacancies
                          items={activity.recent}
                          returnPath={returnPath}
                          onClear={() => {
                            if (!activity.clearRecent())
                              setFeedback("ბრაუზერმა გასუფთავება ვერ შეძლო.");
                            else act("recent_clear");
                          }}
                        />
                      )}
                      <output
                        className="results-updating"
                        data-active={resultsPending || undefined}
                        aria-live="polite"
                        aria-atomic="true"
                      >
                        <span>
                          {resultsPending
                            ? visibleJobs.length
                              ? ui("ახლდება…")
                              : ui("იტვირთება…")
                            : ""}
                        </span>
                        <span
                          className="results-loading-track"
                          aria-hidden="true"
                        />
                      </output>
                    </div>
                    <p aria-live="polite">
                      {resultsPending
                        ? ui("ვაკანსიებს ვეძებთ…")
                        : savedOnly
                          ? ui("შენახულია ამ ბრაუზერში · აქტიური ვაკანსიები")
                          : activeCount
                            ? ui("შედეგები შენ მიერ არჩეული პირობებით")
                            : ui("იპოვე პოზიცია, რომელიც შენს გეგმებს ერგება")}
                    </p>
                    {/* A word is looked for in what a vacancy calls itself. The
                        descriptions are one line away, with the number they add. */}
                    {!resultsPending &&
                      !savedOnly &&
                      !!query.trim() &&
                      (searchMeta?.corrected ||
                        searchMeta?.widened ||
                        (searchMeta?.wider ?? 0) > total) && (
                        <p className="search-scope">
                          {searchMeta?.corrected ? (
                            ui("„{0}“ ვერ მოიძებნა, ნაჩვენებია „{1}“.", [
                              searchMeta.corrected.from,
                              searchMeta.corrected.to,
                            ])
                          ) : searchMeta?.widened ? (
                            ui(
                              "სათაურებში ვერ მოიძებნა, ამიტომ ნაჩვენებია ვაკანსიები, სადაც ეს სიტყვა აღწერაშია ნახსენები.",
                            )
                          ) : searchMeta?.wider && searchMeta.wider > total ? (
                            <button
                              className="ds-btn ds-btn--ghost ds-btn--sm"
                              onClick={() =>
                                setAdvanced({ ...advanced, deep: true })
                              }
                            >
                              {ui("კიდევ ")}
                              {searchMeta.wider - total}
                              {ui(" ვაკანსია აღწერებში")}
                            </button>
                          ) : null}
                        </p>
                      )}
                  </div>
                </div>
                <div className="results-tools">
                  <Link
                    href={`/map${query.trim() ? "?" + new URLSearchParams({ q: query.trim() }) : ""}`}
                    prefetch={false}
                    className="secondary-button results-map-link"
                    aria-label={ui("ვაკანსიები რუკაზე")}
                  >
                    <MapPin size={16} aria-hidden="true" />
                    <span className="results-map-label">{ui("რუკაზე")}</span>
                    <span className="results-feature-hint" aria-hidden="true">
                      {ui("სიახლე")}
                    </span>
                  </Link>
                  {/* Secondary: the same list, one vacancy at a time. */}
                  {features.swipe && (
                  <Link
                    href={`/swipe${searchParams(currentSearch).size ? "?" + searchParams(currentSearch) : ""}`}
                    prefetch={false}
                    className="secondary-button results-map-link results-swipe-link"
                    aria-label={ui("Swipe — ვაკანსიები სათითაოდ")}
                  >
                    <Layers size={16} aria-hidden="true" />
                    <span className="results-map-label">Swipe</span>
                    <span className="results-feature-hint" aria-hidden="true">
                      {ui("სიახლე")}
                    </span>
                  </Link>
                  )}
                  <button
                    className="mobile-filter-toggle secondary-button"
                    aria-label={ui("ფილტრები{0}", [
                      activeCount > 0 ? ` — ${activeCount} აქტიური` : "",
                    ])}
                    onClick={() => {
                      setMobileDraft(currentSearch);
                      setFiltersOpen(true);
                    }}
                  >
                    <SlidersHorizontal size={20} aria-hidden="true" />
                    <span className="results-tool-label" aria-hidden="true">
                      {ui("ფილტრები")}
                    </span>
                    {activeCount > 0 && <b aria-hidden="true">{activeCount}</b>}
                  </button>
                  <div className="results-sort">
                    {/* A sort always has a value, so the list has no "ყველა" row. */}
                    <SelectField
                      label={ui("დალაგება")}
                      value={sort}
                      onChange={(v) => setSort(v || "უახლესი")}
                      options={[
                        "უახლესი",
                        "მაღალი ხელფასი",
                        "ვადა იწურება",
                      ]}
                    />
                  </div>
                </div>
              </div>
              {alertsEnabled && !savedOnly && !demo && (
                <JobAlertSignup filters={currentSearch} />
              )}
              {!!activeCount && (
                <div className="active-filters">
                  {query && (
                    <button
                      className="ds-chip"
                      data-active="true"
                      onClick={() => commitQuery("")}
                    >
                      {query}
                      <X aria-hidden="true" />
                    </button>
                  )}
                  {city !== "ყველა" && (
                    <button
                      className="ds-chip"
                      data-active="true"
                      onClick={() => setCity("ყველა")}
                    >
                      {ui(city)}
                      <X aria-hidden="true" />
                    </button>
                  )}
                  {category !== "ყველა" && (
                    <button
                      className="ds-chip"
                      data-active="true"
                      onClick={() => setCategory("ყველა")}
                    >
                      {ui(category)}
                      <X aria-hidden="true" />
                    </button>
                  )}
                  {subcategory && (
                    <button
                      className="ds-chip"
                      data-active="true"
                      onClick={() => setSubcategory("")}
                    >
                      {ui(subcategoryFor(category, subcategory)?.label ?? "")}
                      <X aria-hidden="true" />
                    </button>
                  )}
                  {source !== "ყველა" && (
                    <button
                      className="ds-chip"
                      data-active="true"
                      onClick={() => setSource("ყველა")}
                    >
                      {source}
                      <X aria-hidden="true" />
                    </button>
                  )}
                  {paid && (
                    <button
                      className="ds-chip"
                      data-active="true"
                      onClick={() => setPaid(false)}
                    >
                      {ui("ხელფასი მითითებულია")}
                      <X aria-hidden="true" />
                    </button>
                  )}
                  {remote && (
                    <button
                      className="ds-chip"
                      data-active="true"
                      onClick={() => setRemote(false)}
                    >
                      {ui("დისტანციური")}
                      <X aria-hidden="true" />
                    </button>
                  )}
                  {(advanced.salaryPeriod === "day" ||
                    advanced.salaryFrom !== null ||
                    advanced.salaryTo !== null) && (
                    <button
                      className="ds-chip"
                      data-active="true"
                      onClick={() => relaxFilter("salary")}
                    >
                      {/* With no amount on either side there is no range to
                          show, and "0–∞ ₾ / დღე" named a filter nobody set. */}
                      {advanced.salaryFrom === null &&
                      advanced.salaryTo === null
                        ? ui("დღიური ანაზღაურება")
                        : `${advanced.salaryFrom !== null && advanced.salaryTo !== null ? `${advanced.salaryFrom}–${advanced.salaryTo} ₾` : advanced.salaryFrom !== null ? `${advanced.salaryFrom} ₾-დან` : `${advanced.salaryTo} ₾-მდე`} / ${advanced.salaryPeriod === "day" ? "დღე" : "თვე"}`}
                      <X aria-hidden="true" />
                    </button>
                  )}
                  {advanced.employment !== "all" && (
                    <button
                      className="ds-chip"
                      data-active="true"
                      onClick={() => relaxFilter("employment")}
                    >
                      {ui(employmentLabels[advanced.employment])}
                      <X aria-hidden="true" />
                    </button>
                  )}
                  {advanced.entryLevel && (
                    <button
                      className="ds-chip"
                      data-active="true"
                      onClick={() => relaxFilter("entryLevel")}
                    >
                      {ui("გამოცდილების გარეშე")}
                      <X aria-hidden="true" />
                    </button>
                  )}
                  {!!advanced.postedWithin && (
                    <button
                      className="ds-chip"
                      data-active="true"
                      onClick={() => relaxFilter("postedWithin")}
                    >
                      {advanced.postedWithin === 1
                        ? ui("დღეს")
                        : ui("ბოლო {0} დღეში", [advanced.postedWithin])}
                      <X aria-hidden="true" />
                    </button>
                  )}
                  {activeCount >= 2 && (
                    <button
                      className="ds-btn ds-btn--ghost ds-btn--sm clear-all-filters"
                      onClick={resetFilters}
                    >
                      {ui("გასუფთავება")}
                    </button>
                  )}
                </div>
              )}
              {savedOnly &&
                !resultsPending &&
                !error &&
                unavailable.length > 0 && (
                  <details className="unavailable-saved" open>
                    <summary>
                      {ui("დასრულებული ან მიუწვდომელი (")}
                      {unavailable.length})
                      <ChevronDown
                        className="disclosure-chevron"
                        aria-hidden="true"
                      />
                    </summary>
                    <p>
                      {ui(
                        "ეს განცხადებები აქტიურ შედეგებში აღარ ჩანს. შენახულიდან მხოლოდ შენი სურვილით წაიშლება.",
                      )}
                    </p>
                    <ul>
                      {unavailable.map((item) => (
                        <li key={item.id}>
                          <div>
                            <strong>{vacancyCardTitle(item.title)}</strong>
                            <span>{item.company}</span>
                            <small>
                              {item.expired
                                ? ui("ვადა გასულია")
                                : ui("აღარ არის ხელმისაწვდომი")}
                            </small>
                          </div>
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => toggleSave(item.id)}
                            aria-label={ui("{0} — შენახულიდან წაშლა", [
                              item.title,
                            ])}
                          >
                            {ui("წაშლა")}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              {error ? (
                <div className="empty" role="alert">
                  <Globe2 size={20} />
                  <h3>{ui("ვაკანსიები ვერ ჩაიტვირთა")}</h3>
                  <p>{ui(error)}</p>
                  <button
                    className="secondary-button"
                    onClick={() => setRetry((v) => v + 1)}
                  >
                    {ui("ხელახლა ცდა")}
                  </button>
                </div>
              ) : (
                <div
                  className="job-list"
                  data-restored={restoredSnapshot || undefined}
                  data-updating={
                    (resultsPending && visibleJobs.length > 0) || undefined
                  }
                >
                  {resultsPending && visibleJobs.length === 0 ? (
                    <VacancySkeletons count={4} />
                  ) : (
                    <VacancySections
                      jobs={visibleJobs}
                      renderCard={(j, index) => (
                        <Fragment
                          key={`${loadedResult.key}:${loadedResult.page}:${j.id}`}
                        >
                          <JobCard
                            key={`${loadedResult.key}:${loadedResult.page}:${j.id}`}
                            index={index}
                            arrives={!firstIds.has(j.id)}
                            job={j}
                            demo={demo}
                            saved={savedSet.has(j.id)}
                            seen={seenSet.has(j.id)}
                            returnPath={loadedResult.path}
                            onToggleSave={toggleSave}
                            onOpen={openJob}
                          />
                          {index === 3 && showDeckInvite && (
                            <DeckInvite
                              href={`/swipe?${(() => {
                                const p = searchParams(currentSearch);
                                const next = visibleJobs[index + 1];
                                if (next) p.set("from", next.id);
                                return p;
                              })()}`}
                              onClose={closeDeckInvite}
                            />
                          )}
                        </Fragment>
                      )}
                    />
                  )}
                </div>
              )}
              {!resultsPending && !error && !visibleJobs.length && (
                <div className="empty">
                  <div className="empty-icon">
                    {savedOnly ? <Bookmark size={20} /> : <Search size={20} />}
                  </div>
                  <h3>
                    {savedOnly &&
                    unavailable.length === saved.length &&
                    saved.length > 0
                      ? ui("აქტიური შენახული ვაკანსია აღარ გაქვს")
                      : savedOnly && !saved.length
                        ? ui("საინტერესო ვაკანსია შეინახე")
                        : ui("ამ პირობებით ვაკანსია ვერ მოიძებნა")}
                  </h3>
                  <p>
                    {savedOnly &&
                    unavailable.length === saved.length &&
                    saved.length > 0
                      ? ui(
                          "ძველი განცხადებები ზემოთ დარჩა. ახალი შესაძლებლობები ყველა ვაკანსიაში მოძებნე.",
                        )
                      : savedOnly && !saved.length
                        ? ui(
                            "დააჭირე ბარათზე შენახვის ნიშანს და მოგვიანებით აქ დაბრუნდი.",
                          )
                        : ui(
                            "შეცვალე საძიებო სიტყვა ან შეამცირე ფილტრების რაოდენობა.",
                          )}
                  </p>
                  {searchMeta?.suggestion && (
                    <button
                      className="secondary-button"
                      onClick={() => {
                        act("did_you_mean");
                        commitQuery(searchMeta.suggestion!.query);
                      }}
                    >
                      {searchMeta.suggestion.kind === "fewer-words"
                        ? ui("ვცადოთ ")
                        : ui("ხომ არ გულისხმობდი ")}
                      „{searchMeta.suggestion.query}“? (
                      {searchMeta.suggestion.count})
                    </button>
                  )}
                  {!!searchMeta?.relaxations.length && (
                    <div className="search-recovery">
                      <p>{ui("სხვა პირობების შენარჩუნებით:")}</p>
                      {searchMeta.relaxations.map((item) => (
                        <button
                          className="secondary-button"
                          key={item.key}
                          onClick={() => {
                            act(`relax_${item.key}`);
                            relaxFilter(item.key);
                          }}
                        >
                          {ui("მოხსენი „")}
                          {item.label}“ — {item.count}
                          {ui(" შედეგი")}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    className="primary"
                    onClick={() => {
                      act("empty_reset");
                      reset();
                      if (savedOnly) setSavedOnly(false);
                    }}
                  >
                    {ui("ყველა ვაკანსია")}
                  </button>
                </div>
              )}
              {!error && !resultsPending && loadedThrough < pages && (
                <div className="load-more-row" ref={nextPageTarget}>
                  {appending && (
                    <div className="append-loading">
                      {/* The cards arriving are the message; with the next page
                          fetched before the reader reaches the end, something
                          has to occupy the space it will land in. */}
                      <output className="sr-only">
                        {ui("შემდეგი ვაკანსიები იტვირთება…")}
                      </output>
                      <VacancySkeletons count={2} />
                    </div>
                  )}
                  <a
                    href={searchReturnPath(
                      currentSearch,
                      loadedThrough + 1,
                      savedOnly,
                      demo,
                    )}
                    rel="next"
                    className="load-more secondary-button"
                    aria-disabled={appending || undefined}
                    onClick={(event) => {
                      if (
                        event.metaKey ||
                        event.ctrlKey ||
                        event.shiftKey ||
                        event.altKey
                      )
                        return;
                      event.preventDefault();
                      if (appending) return;
                      act("more_click");
                      resumeAutoLoad();
                      loadMore();
                    }}
                  >
                    {appending ? (
                      <>
                        <span className="ds-spinner" aria-hidden="true" />
                        {ui("იტვირთება")}
                      </>
                    ) : appendError ? (
                      ui("ხელახლა ცდა")
                    ) : loadedThrough - page >= 49 ? (
                      ui("შემდეგი ვაკანსიების ნახვა")
                    ) : (
                      ui("მეტის ჩვენება · კიდევ {0}", [
                        Math.min(
                          listPageSize,
                          Math.max(
                            0,
                            total - (page - 1) * listPageSize - jobs.length,
                          ),
                        ),
                      ])
                    )}
                  </a>
                  {appendError && (
                    <p className="load-more-error" role="alert">
                      {ui(appendError)}
                    </p>
                  )}
                </div>
              )}
              {!error && !resultsPending && total > 0 && (
                <div className="results-progress">
                  <output>
                    {ui("ნაჩვენებია ")}
                    {(page - 1) * listPageSize + 1}–
                    {Math.min(
                      (page - 1) * listPageSize + visibleJobs.length,
                      total,
                    )}{" "}
                    / {total}
                    {ui(" ვაკანსია")}
                  </output>
                  {(page > 1 || (!pendingInitial && !savedOnly && !demo && pages > 1)) && (
                    <nav className="pagination" aria-label={ui("გვერდები")}>
                  {page > 1 && (
                    <a
                      href={searchReturnPath(
                        currentSearch,
                        page - 1,
                        savedOnly,
                        demo,
                      )}
                      rel="prev"
                      className="secondary-button"
                      onClick={(event) => {
                        if (
                          event.metaKey ||
                          event.ctrlKey ||
                          event.shiftKey ||
                          event.altKey
                        )
                          return;
                        event.preventDefault();
                        act("page_prev");
                        paginate(page - 1);
                      }}
                    >
                      {ui("წინა გვერდი")}
                    </a>
                  )}
                    {!pendingInitial && !savedOnly && !demo && paginationPages(loadedThrough, pages).map((item, index) =>
                      item === "gap" ? (
                        <span key={`gap-${index}`} aria-hidden="true">
                          …
                        </span>
                      ) : item === loadedThrough ? (
                        <span
                          key={item}
                          className="secondary-button"
                          aria-current="page"
                        >
                          {item}
                        </span>
                      ) : (
                        <a
                          key={item}
                          className="secondary-button"
                          href={searchReturnPath(
                            currentSearch,
                            item,
                            savedOnly,
                            demo,
                          )}
                          rel={
                            item === loadedThrough - 1
                              ? "prev"
                              : item === loadedThrough + 1
                                ? "next"
                                : undefined
                          }
                        >
                          {item}
                        </a>
                      ),
                    )}
                    </nav>
                  )}
                </div>
              )}
              <div className="results-foot">
                <ShieldCheck size={16} />
                <span>
                  {ui("ვაკანსიები დამსაქმებლებისგან და დასაქმების საიტებიდან")}
                </span>
              </div>
            </section>
          </div>
        </div>
      </main>
      <SiteFooter
        landing={landing}
        landingTotal={resultsPending ? undefined : total}
        front={
          !savedOnly &&
          !demo &&
          page === 1 &&
          !searchParams(loadedResult.search).size
        }
        onSaved={openSaved}
      />
      {saveNotice && !feedback && !filtersOpen && (
        <div className="feedback-toast save-confirmation">
          <output>
            <Check size={16} />
            {saveNotice.wasSaved
              ? ui("შენახულებიდან ამოღებულია")
              : ui("ვაკანსია შენახულია")}
          </output>
          <button
            className="ds-btn ds-btn--ghost ds-btn--sm undo-save"
            onClick={undoSave}
          >
            {ui("გაუქმება")}
          </button>
          <button
            aria-label={ui("შეტყობინების დახურვა")}
            onClick={() => setSaveNotice(null)}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {feedback && !filtersOpen && (
        <output className="feedback-toast">
          <Check size={16} />
          {ui(feedback)}
          <button
            aria-label={ui("შეტყობინების დახურვა")}
            onClick={() => setFeedback("")}
          >
            <X size={16} />
          </button>
        </output>
      )}
      <FiltersSheet
        open={filtersOpen}
        onOpenChange={(open) => {
          setFiltersOpen(open);
          if (!open) setMobileDraft(null);
        }}
        value={mobileDraft ?? currentSearch}
        onChange={setMobileDraft}
        onApply={() => {
          if (mobileDraft) applySearch(mobileDraft);
          setFiltersOpen(false);
          setMobileDraft(null);
        }}
      >
        {renderFilters("mobile")}
      </FiltersSheet>
    </div>
  );
}
