import { load } from "cheerio";
import { sourceNames, type Vacancy } from "../../lib/types";
import { telephoneNumber } from "../../lib/vacancy-details";
import {
  cleanText,
  georgianDate,
  tbilisiDate,
  UnavailableVacancy,
} from "./index";
import type { ListedLink, ListingInfo, SourceModule } from "./module";

// teacherjobs.ge is the state register of school vacancies (Teacher Professional
// Development Centre, built by EMIS): a plain server-rendered PHP site, not WordPress.
// It has no robots.txt and no API — every unknown path, robots.txt included, answers
// with the home page. The home page is the whole archive, newest first, a hundred rows
// a page (`/?p=N`); its pager counts pages, not vacancies, and expired rows stay listed.
// Each row prints the posting day without a year; the vacancy page prints both dates
// in full. A page weighs about 660 KB because of the school filter, so it is read rarely.
const ORIGIN = "https://teacherjobs.ge";
const PAGE_SIZE = 100;
// Rows of the vacancy table that are shown as facts, in the source's own order.
const FACTS = [
  "სკოლის ტიპი",
  "კლასი",
  "სექტორი",
  "რეგიონი",
  "რაიონი",
  "სამუშაო საათები",
  "ვაკანსიების რაოდენობა",
];

const text = (v: string | undefined) => (v || "").replace(/\s+/g, " ").trim();
/** "28 დეკემბერი, 2026წ." — the full date of a vacancy page. An unset one is " , წ.". */
function fullDate(value: string) {
  const m = text(value).match(/^(\d{1,2})\s+(\S+?)\s*,\s*(\d{4})\s*წ\.?$/);
  return m ? georgianDate(`${m[1]} ${m[2]} ${m[3]}`, 0) : "";
}

/** A listing row names the day and month only. A posting day cannot lie ahead, so a date
    that would is last year's (a December row read in January). */
function listedDay(value: string) {
  if (!/^\d{1,2}\s+\S+$/.test(value)) return "";
  const today = tbilisiDate();
  const year = Number(today.slice(0, 4));
  const day = georgianDate(value, year);
  return day > today ? georgianDate(value, year - 1) : day;
}

/** "238-450 ლარი/თვეში". The form prints "0 ლარი/თვეში" when the school entered nothing. */
function pay(value: string) {
  const empty = { salary: "", salaryMin: null, currency: "", salaryPeriod: "" };
  const m = value.match(/^(\d{1,6})(?:\s*-\s*(\d{1,6}))?\s*ლარი\/თვეში$/);
  const from = Number(m?.[1]);
  const to = Number(m?.[2]);
  if (!m || !from) return empty;
  return {
    salary: `${to > from ? `${from}–${to}` : from} ₾ / თვე`,
    salaryMin: from,
    currency: "GEL",
    salaryPeriod: "თვე",
  };
}

export const teacherjobs: SourceModule = {
  config: {
    origin: ORIGIN,
    list: `${ORIGIN}/`,
    sitemap: null,
    hosts: ["teacherjobs.ge"],
  },
  externalId: (u) =>
    u.hostname === "teacherjobs.ge" && !u.search
      ? (u.pathname.match(/^\/(\d{1,9})\/?$/)?.[1] ?? null)
      : null,
  publicUrl: (id) => `${ORIGIN}/${id}/`,
  detailRequestUrl(url) {
    const id = this.externalId(new URL(url));
    if (!id) throw Error("Invalid teacherjobs.ge vacancy URL");
    return this.publicUrl(id);
  },
  listingUrl: (n) => (n <= 1 ? `${ORIGIN}/` : `${ORIGIN}/?p=${n}`),
  listingInfo(html): ListingInfo {
    // "გვერდი 1 (სულ: 1050)" — the number of pages of the whole archive. The board
    // prints no count of vacancies, and none is derived from it.
    const pages = Number(
      text(load(html)("table.list").nextAll("table").first().text()).match(
        /გვერდი\s+\d+\s*\(სულ:\s*(\d{1,6})\)/,
      )?.[1],
    );
    return {
      reportedTotal: null,
      pageSize: PAGE_SIZE,
      totalPages: Number.isSafeInteger(pages) && pages > 0 ? pages : null,
    };
  },
  listLinks(html): ListedLink[] {
    const $ = load(html);
    const links = new Map<string, ListedLink>();
    $("table.list tr").each((_, row) => {
      const cells = $(row).children("td");
      const href = cells.eq(1).find("a[href]").first().attr("href") || "";
      let id: string | null = null;
      try {
        id = this.externalId(new URL(href, `${ORIGIN}/`));
      } catch {
        /* Ignore a malformed row link. */
      }
      // The first cell repeats the id; a row whose two disagree is not trusted.
      if (!id || text(cells.eq(0).text()) !== id || links.has(id)) return;
      const posted = listedDay(text(cells.eq(6).text()));
      links.set(id, {
        externalId: id,
        url: this.publicUrl(id),
        ...(posted ? { hints: { datePosted: posted } } : {}),
      });
    });
    // The default order is newest first already; sorting keeps that true if it changes.
    return [...links.values()].sort((a, b) =>
      (b.hints?.datePosted || "").localeCompare(a.hints?.datePosted || ""),
    );
  },
  parseDetail(html, url): Vacancy {
    const $ = load(html);
    const id = this.externalId(new URL(url));
    const table = $("table.vacancy").first();
    // An unknown id answers 200 with "მისამართი არასწორია" and no vacancy table.
    if (!table.length && $("body").text().includes("მისამართი არასწორია"))
      throw new UnavailableVacancy();
    // The page carries its id only in the links to its printable version.
    const printed = $('a[href*="/print/index.php?vacancy="]')
      .map(
        (_, el) =>
          ($(el).attr("href") || "").match(/[?&]vacancy=(\d+)\/?$/)?.[1] || "",
      )
      .get();
    if (
      !id ||
      !table.length ||
      !printed.length ||
      printed.some((n) => n !== id)
    )
      throw Error("teacherjobs.ge vacancy identity missing or mismatched");
    const fields = new Map<string, string>();
    let requirements = "";
    table.find("tr").each((_, row) => {
      const cells = $(row).children("td");
      const title = cells.eq(0).find(".list-title").first().clone();
      title.find("sub").remove();
      const label = text(title.text());
      if (!label || fields.has(label)) return;
      if (label === "საკვალიფიკაციო მოთხოვნები")
        requirements = cells.eq(1).html() || "";
      fields.set(label, text(cells.eq(1).text()));
    });
    const field = (label: string) => fields.get(label) || "";
    const position = field("თანამდებობა");
    const subject = field("საგანი");
    const region = field("რეგიონი");
    const district = field("რაიონი");
    const facts = FACTS.map((label) => ({ label, value: field(label) })).filter(
      (fact) => fact.value,
    );
    if (fullDate(field("სამუშაოს დაწყების თარიღი")))
      facts.push({
        label: "სამუშაოს დაწყების თარიღი",
        value: field("სამუშაოს დაწყების თარიღი"),
      });
    // A school's own number, printed on the public page. Landlines come without a code.
    const phone = field("ტელეფონი");
    if (
      /^[+\d\s(),;/.-]{6,60}$/.test(phone) &&
      /\d{6}/.test(phone.replace(/\D/g, ""))
    )
      facts.push({
        label: "საკონტაქტო ტელეფონი",
        value: telephoneNumber(phone) || phone,
      });
    // The line under the table says how to apply; it is the same on every vacancy and
    // is not a description on its own.
    const note = text($("div.img2").last().nextAll("p").first().text());
    const body = cleanText(requirements)
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return {
      title: [position, subject].filter(Boolean).join(" — "),
      company: field("სკოლა"),
      // Tbilisi is the region there and the row below it names a city district.
      city: region === "თბილისი" ? region : district,
      category: "",
      ...pay(field("სავარაუდო ხელფასი")),
      mode: "",
      employmentType: "",
      description: [body, body && note].filter(Boolean).join("\n\n"),
      facts,
      logoUrl: "",
      applicationLinks: [],
      url,
      source: sourceNames.teacherjobs,
      datePosted: fullDate(field("გამოქვეყნების თარიღი")),
      deadline: fullDate(field("გამოხმაურების ბოლო თარიღი")),
    };
  },
};
