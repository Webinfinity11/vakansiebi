import { load } from "cheerio";
import { sourceNames, type Vacancy } from "../../lib/types";
import { safeExternalUrl, safeLogoUrl } from "../../lib/vacancy-media";
import { cleanText, georgianDate, UnavailableVacancy } from "./index";
import type { ListedLink, ListingInfo, SourceModule } from "./module";

// jobify.ge is a Next.js app with no public JSON API and no sitemap: its own "all vacancies"
// page loads the list through a POST server action whose id changes with every build. The
// only plain GET list is the "latest vacancies" block on the home page, server-rendered six
// to a page, newest first, at `/?page=N`. A vacancy page is server-rendered too, but the
// description is handed to a client-side rich-text component, so it exists only in the
// page's React flight payload (`self.__next_f.push`), which is read as data, never executed.
const ORIGIN = "https://jobify.ge";
const HOST = "jobify.ge";
const LIST = `${ORIGIN}/?page=`;

type Row = { id: string; text?: string; value?: unknown };
type Props = Record<string, unknown>;

const text = (value: string) => value.replace(/\s+/g, " ").trim();
const isObject = (v: unknown): v is Props =>
  !!v && typeof v === "object" && !Array.isArray(v);
/** A flight element is `["$", type, key, props]`. */
const isElement = (v: unknown): v is ["$", unknown, unknown, Props] =>
  Array.isArray(v) && v.length >= 4 && v[0] === "$" && isObject(v[3]);

/* The payload arrives as JavaScript string chunks cut at arbitrary points; joined, it is a
   list of rows. A text row is `id:T<hex byte length>,` followed by exactly that many UTF-8
   bytes with no terminator, so rows are walked in order rather than split on newlines. */
function flightRows(html: string): Row[] {
  const $ = load(html);
  let flight = "";
  $("script").each((_, el) => {
    const chunk = $(el)
      .text()
      .match(/^\s*self\.__next_f\.push\(\[1,("[\s\S]*")\]\)\s*;?\s*$/)?.[1];
    if (!chunk) return;
    try {
      const value: unknown = JSON.parse(chunk);
      if (typeof value === "string") flight += value;
    } catch {
      /* Not a payload chunk: ignore. */
    }
  });
  const bytes = Buffer.from(flight, "utf8");
  const rows: Row[] = [];
  let at = 0;
  while (at < bytes.length) {
    const colon = bytes.indexOf(0x3a, at);
    if (colon < 0) break;
    const id = bytes.toString("latin1", at, colon);
    if (bytes[colon + 1] === 0x54) {
      const comma = bytes.indexOf(0x2c, colon);
      const size = parseInt(bytes.toString("latin1", colon + 2, comma), 16);
      if (comma < 0 || !Number.isSafeInteger(size) || size < 0) break;
      rows.push({
        id,
        text: bytes.toString("utf8", comma + 1, comma + 1 + size),
      });
      at = comma + 1 + size;
      continue;
    }
    const end = bytes.indexOf(0x0a, colon);
    const body = bytes.toString("utf8", colon + 1, end < 0 ? undefined : end);
    if (body.startsWith("[") || body.startsWith("{")) {
      try {
        rows.push({ id, value: JSON.parse(body) as unknown });
      } catch {
        /* Module and hint rows are not JSON: ignore. */
      }
    }
    if (end < 0) break;
    at = end + 1;
  }
  return rows;
}
function walk(node: unknown, visit: (props: Props, el: unknown[]) => void) {
  if (Array.isArray(node)) {
    if (isElement(node)) visit(node[3], node);
    for (const child of node) walk(child, visit);
  } else if (isObject(node)) {
    for (const child of Object.values(node)) walk(child, visit);
  }
}

// The site's own five vacancy types; two of them say where the work is done.
const types: Record<string, { label: string; mode?: true }> = {
  "full-time": { label: "სრული განაკვეთი" },
  "part-time": { label: "ნახევარი განაკვეთი" },
  internship: { label: "სტაჟირება" },
  remote: { label: "დისტანციური", mode: true },
  hybrid: { label: "ჰიბრიდული", mode: true },
};

/* The site prints `min ₾` or `min - max ₾` (also $ and €), "შეთანხმებით" when pay is
   negotiable, and only the words "საათობრივი ანაზღაურება" for hourly pay. It never states a
   period next to a figure, so none is assumed. */
function salary(shown: string) {
  const empty = { salary: "", salaryMin: null, currency: "", salaryPeriod: "" };
  if (shown === "საათობრივი ანაზღაურება") return { ...empty, salary: shown };
  const m = shown.match(
    /^(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?\s*([₾$€])$/,
  );
  if (!m) return empty;
  const low = Number(m[1]);
  const high = m[2] ? Number(m[2]) : low;
  if (!(low > 0) || high > 100000000) return empty;
  const range = high > low ? `${low}–${high}` : `${low}`;
  return {
    salary: `${range} ${m[3]}`,
    salaryMin: low,
    currency: { "₾": "GEL", $: "USD", "€": "EUR" }[m[3]] || "",
    salaryPeriod: "",
  };
}
/** "თბილისი, საქართველო - <address>" → the city and the address the employer typed. */
function place(shown: string) {
  const [region, ...rest] = shown.split(" - ");
  const city = text(region.split(",")[0] || "");
  const address = text(rest.join(" - "));
  return { city, address: address === city ? "" : address };
}
/** Logos are served through the Next image proxy; the original address is its `url`. */
function logo(src: string | undefined) {
  if (!src) return "";
  try {
    const u = new URL(src, ORIGIN);
    return safeLogoUrl(
      u.pathname === "/_next/image" ? u.searchParams.get("url") : u.href,
      ORIGIN,
    );
  } catch {
    return "";
  }
}
function vacancyId(u: URL) {
  return u.protocol === "https:" && u.hostname === HOST && !u.port
    ? (u.pathname.match(/^\/vacancies\/([1-9]\d{0,8})\/?$/)?.[1] ?? null)
    : null;
}

export const jobify: SourceModule = {
  config: {
    origin: ORIGIN,
    list: `${LIST}1`,
    sitemap: null,
    hosts: [HOST],
  },
  externalId: vacancyId,
  publicUrl: (id) => `${ORIGIN}/vacancies/${id}`,
  detailRequestUrl(url) {
    const id = vacancyId(new URL(url));
    if (!id) throw Error("Invalid jobify.ge vacancy URL");
    return `${ORIGIN}/vacancies/${id}`;
  },
  listingUrl: (page) => `${LIST}${page}`,
  listingInfo(html): ListingInfo {
    // The pager is a client component; its props carry the source's own total.
    let total: number | null = null;
    let size: number | null = null;
    for (const row of flightRows(html))
      walk(row.value, (props) => {
        const { total: t, limit: l } = props;
        if (
          total === null &&
          typeof t === "number" &&
          typeof l === "number" &&
          Number.isSafeInteger(t) &&
          Number.isSafeInteger(l) &&
          t >= 0 &&
          l > 0 &&
          l <= 1000
        )
          [total, size] = [t, l];
      });
    return {
      reportedTotal: total,
      pageSize: size,
      totalPages: total !== null && size ? Math.ceil(total / size) : null,
    };
  },
  listLinks(html): ListedLink[] {
    const $ = load(html);
    const links = new Map<string, ListedLink>();
    $("a[href]").each((_, el) => {
      let id: string | null = null;
      try {
        id = vacancyId(new URL($(el).attr("href") || "", ORIGIN));
      } catch {
        /* Ignore malformed links. */
      }
      if (!id || links.has(id)) return;
      // A card's facts follow its icon names ("location_on", "account_balance_wallet").
      const after = (icon: string) =>
        text(
          $(el)
            .find("span")
            .filter((_, span) => text($(span).text()) === icon)
            .first()
            .next("span")
            .text(),
        );
      const { city } = place(after("location_on"));
      links.set(id, {
        externalId: id,
        url: this.publicUrl(id),
        hints: {
          ...(city ? { city } : {}),
          salaried: !!salary(after("account_balance_wallet")).salaryMin,
        },
      });
    });
    // Cards carry no date. Ids are issued in posting order and the block is already newest
    // first; sorting keeps that true should a promoted card ever be rendered among them.
    return [...links.values()].sort(
      (a, b) => Number(b.externalId) - Number(a.externalId),
    );
  },
  parseDetail(html, url): Vacancy {
    const id = vacancyId(new URL(url));
    const rows = flightRows(html);
    // The first row names the route the server rendered: ["", "vacancies", "<id>"].
    const route = rows.map((row) => row.value).find(isObject)?.c;
    if (
      !id ||
      !Array.isArray(route) ||
      route.length !== 3 ||
      route[1] !== "vacancies" ||
      route[2] !== id
    )
      throw Error("jobify.ge vacancy identity missing or mismatched");
    // A removed or unpublished vacancy answers 200 with the app's not-found screen.
    if (html.includes("NEXT_HTTP_ERROR_FALLBACK;404"))
      throw new UnavailableVacancy();

    const texts = new Map(
      rows.flatMap((row) =>
        row.text === undefined ? [] : [[row.id, row.text] as const],
      ),
    );
    /* `"$3f"` points at text row 3f; a literal leading dollar is doubled. A reference that
       cannot be resolved is a broken page, not an empty description. */
    const resolve = (value: string) => {
      if (value.startsWith("$$")) return value.slice(1);
      if (!value.startsWith("$")) return value;
      const found = texts.get(value.slice(1));
      if (found === undefined)
        throw Error("jobify.ge vacancy description missing");
      return found;
    };
    const owners = new Set<unknown>();
    const kinds = new Set<string>();
    const sections: { heading: string; html: string }[] = [];
    let external = "";
    for (const row of rows)
      walk(row.value, (props, el) => {
        if ("vacancyId" in props) owners.add(props.vacancyId);
        if (typeof props.externalLink === "string" && props.vacancyId === +id)
          external = props.externalLink;
        if (el[1] === "span" && typeof el[2] === "string" && types[el[2]])
          kinds.add(el[2]);
        // Each text block is a heading followed by the rich-text component holding it.
        const children = Array.isArray(props.children) ? props.children : [];
        let heading = "";
        for (const child of children) {
          if (!isElement(child)) continue;
          if (child[1] === "h5" && typeof child[3].children === "string")
            heading = text(child[3].children);
          else if (
            typeof child[3].content === "string" &&
            "imageConfig" in child[3]
          )
            sections.push({ heading, html: resolve(child[3].content) });
        }
      });
    // The apply button is rendered for exactly this vacancy; anything else is another page.
    if (owners.size !== 1 || !owners.has(Number(id)))
      throw Error("jobify.ge vacancy identity missing or mismatched");

    const $ = load(html);
    const fields = new Map<string, string>();
    $("span").each((_, el) => {
      const label = text($(el).text());
      const value = text($(el).next("span").text());
      if (/^[^:]{2,40}:$/.test(label) && value && !fields.has(label))
        fields.set(label.slice(0, -1).trim(), value);
    });
    const { city, address } = place(fields.get("ლოკაცია") || "");
    const facts = (
      [
        ["გამოცდილება", fields.get("გამოცდილება") || ""],
        ["განათლება", fields.get("განათლება") || ""],
        ["მისამართი", address],
      ] as const
    )
      .filter(([, value]) => value)
      .map(([label, value]) => ({ label, value }));
    const labels = (mode: boolean) =>
      Object.entries(types)
        .filter(([key, type]) => kinds.has(key) && !!type.mode === mode)
        .map(([, type]) => type.label)
        .join(", ");
    const apply = safeExternalUrl(external);
    return {
      title: text($("header h4").first().text()),
      company: text($("header h3").first().text()),
      city,
      category: "",
      ...salary(fields.get("ანაზღაურება") || ""),
      mode: labels(true),
      employmentType: labels(false),
      description: sections
        .map(({ heading, html: body }) => {
          const clean = cleanText(body);
          // "ვაკანსიის დეტალები" is the site's label for an undivided text, not a section.
          return clean && heading && heading !== "ვაკანსიის დეტალები"
            ? `${heading}\n${clean}`
            : clean;
        })
        .filter(Boolean)
        .join("\n\n"),
      facts,
      logoUrl: logo($("header figure img").first().attr("src")),
      applicationLinks: apply
        ? [{ label: "განაცხადის გაგზავნა", url: apply }]
        : [],
      url,
      source: sourceNames.jobify,
      // Both dates are printed with their year ("27 დეკემბერი 2026"); nothing is inferred.
      datePosted: georgianDate(fields.get("გამოქვეყნების თარიღი") || "", NaN),
      deadline: georgianDate(fields.get("დასრულების თარიღი") || "", NaN),
    };
  },
};
