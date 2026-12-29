import "../worker/adapters";
import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { helio, helioBoardUrl, helioEmployers } from "../worker/adapters/helio";
import { UnavailableVacancy } from "../worker/adapters/module";

const fixture = (name: string) =>
  readFileSync(
    new URL(`./fixtures/helio-${name}.json`, import.meta.url),
    "utf8",
  );
/** The captures were taken on 2026-12-28; "open" depends on the day. */
const on = (t: TestContext, now: string) =>
  t.mock.timers.enable({ apis: ["Date"], now: new Date(now) });
const PB = "wshg9zyterccp19q";
const pbUrl = `https://app.helio-ai.com/apply/${PB}`;
const changed = (name: string, patch: Record<string, unknown>) =>
  JSON.stringify({ ...JSON.parse(fixture(name)), ...patch });

void test("employer list is unique, sorted and maps one listing page to one board", () => {
  assert.ok(helioEmployers.length > 0);
  const slugs = helioEmployers.map((e) => e.slug);
  assert.deepEqual(slugs, [...new Set(slugs)].sort());
  for (const e of helioEmployers) {
    // Slugs are the source's own and not all tidy: one has spaces, one is Georgian.
    assert.ok(e.slug && e.slug === e.slug.trim() && !/[/?#]/.test(e.slug));
    // An empty name means: use the name the source gives.
    assert.equal(e.name, e.name.trim());
  }
  const board = (slug: string) =>
    `https://api.helio-ai.com/apply/companies/${encodeURIComponent(slug)}?fetch_child_brands=true&page_id=1`;
  assert.equal(helio.listingUrl(1), board(slugs[0]));
  assert.equal(helio.config.list, helio.listingUrl(1));
  // Employers with more than one page of open vacancies take several listing pages.
  const total = helioEmployers.reduce((n, e) => n + (e.pages || 1), 0);
  assert.equal(helio.listingInfo('').totalPages, total);
  assert.equal(helio.listingUrl(total), board(slugs.at(-1)!));
  assert.ok(
    Array.from({ length: total }, (_, i) => helio.listingUrl(i + 1)).some((u) =>
      /\/companies\/caucasus%20medical%20centre\?/.test(u),
    ),
  );
  for (const page of Array.from({ length: total }).keys())
    assert.equal(
      new URL(helio.listingUrl(page + 1)).hostname,
      "api.helio-ai.com",
    );
  assert.equal(helioBoardUrl(slugs[0]), helio.listingUrl(1));
  assert.match(
    helioBoardUrl("jsc-credo-bank", 2),
    /\/jsc-credo-bank\?fetch_child_brands=true&page_id=2$/,
  );
  assert.throws(() => helioBoardUrl("jsc-credo-bank", 0));
  assert.throws(() => helio.listingUrl(0));
  assert.throws(() => helio.listingUrl(total + 1));
  assert.throws(() => helio.listingUrl(1.5));
  assert.deepEqual(helio.listingInfo("anything"), {
    reportedTotal: null,
    pageSize: null,
    totalPages: total,
  });
  assert.equal((helio as { employerBoards?: boolean }).employerBoards, true);
  assert.deepEqual(helio.config.hosts, [
    "api.helio-ai.com",
    "app.helio-ai.com",
    "www.app.helio-ai.com",
    "hel-ai.com",
  ]);
});

void test("only a full vacancy token on the application host identifies a vacancy", () => {
  const id = (url: string) => helio.externalId(new URL(url));
  assert.equal(id(pbUrl), PB);
  assert.equal(id(`https://www.app.helio-ai.com/apply/${PB}`), PB);
  assert.equal(id(`${pbUrl}?src=jobs.ge`), PB);
  assert.equal(id("https://hel-ai.com/apply/mhuhETGe"), null);
  assert.equal(id(`https://hel-ai.com/apply/${PB}`), null);
  assert.equal(id(`https://api.helio-ai.com/apply/${PB}`), null);
  assert.equal(id(`http://app.helio-ai.com/apply/${PB}`), null);
  assert.equal(id("https://app.helio-ai.com/apply/mhuhETGe"), null);
  assert.equal(id(`https://app.helio-ai.com/apply/${PB}/form`), null);
  assert.equal(id(`https://app.helio-ai.com/apply/${PB.toUpperCase()}`), null);
  assert.equal(
    id("https://app.helio-ai.com/apply/companies/ltd-pb-services"),
    null,
  );
  assert.equal(helio.publicUrl(PB), pbUrl);
  assert.equal(
    helio.detailRequestUrl(pbUrl),
    `https://api.helio-ai.com/apply/${PB}`,
  );
  assert.throws(() =>
    helio.detailRequestUrl("https://hel-ai.com/apply/mhuhETGe"),
  );
});

void test("a board lists only vacancies that are active and not past their end date", (t) => {
  on(t, "2026-12-28T08:00:00Z");
  const board = JSON.parse(fixture("board-pb"));
  assert.equal(board.vacancies.length, 6);
  assert.ok(
    board.vacancies.every((v: { status: string }) => v.status === "active"),
  );
  const links = helio.listLinks(fixture("board-pb"));
  assert.deepEqual(
    links.map((l) => l.externalId),
    ["ryugnuzq4f2trbmw", PB, "96vmdbgjwk2bf5sq"],
  );
  assert.deepEqual(links[1], {
    externalId: PB,
    url: pbUrl,
    hints: { city: "თბილისი" },
  });
  assert.deepEqual(helio.listLinks(fixture("board-pb")), links);
  for (const link of links) {
    assert.equal(helio.externalId(new URL(link.url)), link.externalId);
    assert.deepEqual(Object.keys(link.hints ?? {}), ["city"]);
  }
});

void test("city hints come from one visible place; typed-in places must be known towns", (t) => {
  on(t, "2026-12-28T08:00:00Z");
  const hints = (name: string) =>
    Object.fromEntries(
      helio.listLinks(fixture(name)).map((l) => [l.externalId, l.hints?.city]),
    );
  // Five of six are open; the warehouse role ended on 8 December and is still "active".
  assert.deepEqual(hints("board-dressarium"), {
    "1fzky3lml0c0i0gw": "თბილისი",
    rfg397p26r0jgna7: "თბილისი",
    s1ru2d7p8cl67can: "თბილისი",
    kamm7mtbgrg9eels: "ზუგდიდი",
    wn807s9kguxbnvbt: undefined, // no city given
  });
  // Country "other" marks a place the employer typed in: Marneuli and Kareli are Georgian
  // towns, not work abroad. The Ozurgeti role ended on 25 December.
  assert.deepEqual(hints("board-crystal"), {
    "96sdy34ou3slywe4": "მარნეული",
    v2b9btntcy5cu113: "ქარელი",
    erfh3nn6tmwwjkmm: undefined,
  });
});

void test("the end date is a UTC instant read as a Tbilisi calendar day", (t) => {
  const listed = () =>
    helio
      .listLinks(fixture("board-pb"))
      .some((l) => l.externalId === "96vmdbgjwk2bf5sq");
  // 96vmdbgjwk2bf5sq ends 2027-01-01T13:09:51 UTC, 1 January in Tbilisi.
  on(t, "2027-01-01T19:59:00Z"); // 23:59 on 1 January in Tbilisi
  assert.ok(listed());
  t.mock.timers.setTime(new Date("2027-01-01T20:01:00Z").getTime()); // 2 January
  assert.ok(!listed());
  t.mock.timers.setTime(new Date("2026-12-28T08:00:00Z").getTime());
  // "…T19:59:59" is the last second of the day the employer picked.
  assert.equal(
    helio.parseDetail(
      changed("detail-pb", { end_date: "2027-01-20T19:59:59" }),
      pbUrl,
    ).deadline,
    "2027-01-20",
  );
  assert.equal(
    helio.parseDetail(
      changed("detail-pb", { end_date: "2027-01-20T20:30:00" }),
      pbUrl,
    ).deadline,
    "2027-01-21",
  );
  // Closing today still counts as open; yesterday does not.
  assert.equal(
    helio.parseDetail(
      changed("detail-pb", { end_date: "2026-12-27T20:00:00" }),
      pbUrl,
    ).deadline,
    "2026-12-28",
  );
  assert.throws(
    () =>
      helio.parseDetail(
        changed("detail-pb", { end_date: "2026-12-27T19:59:59" }),
        pbUrl,
      ),
    UnavailableVacancy,
  );
});

void test("an empty board is a valid empty list; anything else is an error", (t) => {
  on(t, "2026-12-28T08:00:00Z");
  assert.deepEqual(helio.listLinks(fixture("board-empty")), []);
  t.mock.timers.setTime(new Date("2027-06-01T08:00:00Z").getTime());
  assert.deepEqual(helio.listLinks(fixture("board-pb")), []);
  for (const bad of [
    "",
    "<html>Just a moment...</html>",
    "[]",
    '{"message":"company does not exist"}',
    '{"company_info":{},"vacancies":null}',
    fixture("detail-pb"),
  ])
    assert.throws(() => helio.listLinks(bad), /board data missing/);
});

void test("detail keeps the employer text and invents neither a date nor a salary", (t) => {
  on(t, "2026-12-28T08:00:00Z");
  const job = helio.parseDetail(fixture("detail-pb"), pbUrl);
  assert.equal(job.title, "უძრავი ქონების საოპერაციო მენეჯერი");
  // The name we already publish this employer under, not the legal entity.
  assert.equal(job.company, "ფიბი სერვისის");
  assert.equal(job.source, "helio-ai.com");
  assert.equal(job.url, pbUrl);
  assert.equal(job.deadline, "2027-01-20");
  assert.equal(job.datePosted, "");
  assert.equal(job.salary, "");
  assert.equal(job.salaryMin, null);
  assert.equal(job.currency, "");
  assert.equal(job.salaryPeriod, "");
  assert.equal(job.mode, "");
  assert.equal(job.employmentType, "");
  assert.equal(job.city, "თბილისი");
  assert.deepEqual(job.facts, [
    { label: "ფილიალი", value: "ვაკე , ზაქარია ფალიაშვილის ქუჩა" },
  ]);
  assert.deepEqual(job.applicationLinks, [
    { label: "განაცხადის გაგზავნა", url: job.url },
  ]);
  assert.match(
    job.logoUrl ?? "",
    /^https:\/\/helio-ai-assets-prod\.s3\.amazonaws\.com\/ltd-pb-services\/logo\//,
  );
  assert.ok(
    job.description.startsWith(
      'კომპანია "PB Property/PB Services" აცხადებს ვაკანსიას',
    ),
  );
  assert.ok(job.description.length > 500);
  assert.doesNotMatch(job.description, /<\/?[a-z]/);
  // Reached over the `www.` host, the same document is the same vacancy.
  const www = `https://www.app.helio-ai.com/apply/${PB}`;
  assert.equal(helio.parseDetail(fixture("detail-pb"), www).url, www);
});

void test("schedule, branch and places are kept as the employer wrote them", (t) => {
  on(t, "2026-12-28T08:00:00Z");
  const at = (name: string, id: string) =>
    helio.parseDetail(fixture(name), helio.publicUrl(id));
  const gpi = at("detail-gpi", "1e97nu281q70b8ci");
  assert.equal(gpi.company, "ჯიპიაი ჰოლდინგი");
  assert.equal(gpi.city, "თბილისი");
  assert.equal(gpi.deadline, "2027-01-01");
  assert.equal(gpi.employmentType, "");
  assert.deepEqual(gpi.facts, [
    { label: "სამუშაო გრაფიკი", value: "სრული" },
    { label: "ფილიალი", value: "ბოჭორიშვილის ქ. 88/15" },
  ]);
  // A typed-in place (country "other") that is a catalogue town.
  const jibe = at("detail-jibe", "45znpljfmkzasw0l");
  assert.equal(jibe.city, "ბოლნისი");
  assert.deepEqual(jibe.facts, [{ label: "ფილიალი", value: "ბოლნისი" }]);
  // Several places: no single city is chosen, the list stays readable.
  const dunkin = at("detail-dunkin", "t63ajno39ygt6koq");
  assert.equal(dunkin.city, "");
  assert.deepEqual(dunkin.facts, [
    {
      label: "ადგილმდებარეობა",
      value: "ბორჯომი, სხვა, ბაკურიანი, ბორჯომ-ბაკურიანის მიმდებარედ",
    },
  ]);
  // One typed-in place the catalogue does not know is not a city.
  const office = helio.parseDetail(
    changed("detail-pb", {
      cities: [
        { country: "other", city_name: "სათავო ოფისი", is_visible: true },
      ],
    }),
    pbUrl,
  );
  assert.equal(office.city, "");
  assert.equal(office.facts?.[0].value, "სათავო ოფისი");
  // Hidden entries are not shown.
  const hidden = helio.parseDetail(
    changed("detail-pb", {
      cities: [
        { country: "საქართველო", city_name: "თბილისი", is_visible: true },
        { country: "საქართველო", city_name: "ბათუმი", is_visible: false },
      ],
      branches: [{ branch_name: "საწყობი", is_visible: false }],
      working_schedules: [
        { job_type_name: "10:00-18:00", is_visible: true },
        { job_type_name: "ცვლები", is_visible: false },
      ],
    }),
    pbUrl,
  );
  assert.equal(hidden.city, "თბილისი");
  assert.deepEqual(hidden.facts, [
    { label: "სამუშაო გრაფიკი", value: "10:00-18:00" },
  ]);
});

void test("the title follows the language the employer chose", (t) => {
  on(t, "2026-12-28T08:00:00Z");
  const title = (patch: Record<string, unknown>) =>
    helio.parseDetail(changed("detail-pb", patch), pbUrl).title;
  assert.equal(
    title({ use_english_title: true }),
    "Real Estate Operations Manager",
  );
  assert.equal(
    title({ use_english_title: true, job_title_en: " " }),
    "უძრავი ქონების საოპერაციო მენეჯერი",
  );
  assert.equal(
    title({ job_title_local: "" }),
    "Real Estate Operations Manager",
  );
});

void test("closed, expired, foreign and mismatched documents are not vacancies", (t) => {
  on(t, "2026-12-28T08:00:00Z");
  // Captured as the source served them: one "completed", one "active" but ended 20 December.
  for (const [name, id] of [
    ["detail-completed", "f6fosc96cn30qtqe"],
    ["detail-expired", "6lw54m40oakkepu6"],
  ])
    assert.throws(
      () => helio.parseDetail(fixture(name), helio.publicUrl(id)),
      UnavailableVacancy,
      name,
    );
  for (const patch of [
    { status: "completed" },
    { status: "canceled" },
    { status: "paused" },
    { status: "draft" },
    { end_date: null },
    { end_date: "soon" },
    { end_date: "2027-13-45T00:00:00" },
    {
      cities: [{ country: "გერმანია", city_name: "ბერლინი", is_visible: true }],
    },
  ])
    assert.throws(
      () => helio.parseDetail(changed("detail-pb", patch), pbUrl),
      UnavailableVacancy,
      JSON.stringify(patch),
    );
  // A hidden foreign city does not make a vacancy foreign, and a mixed list stays.
  for (const cities of [
    [{ country: "გერმანია", city_name: "ბერლინი", is_visible: false }],
    [
      { country: "გერმანია", city_name: "ბერლინი", is_visible: true },
      { country: "საქართველო", city_name: "თბილისი", is_visible: true },
    ],
    [
      { country: "გერმანია", city_name: "ბერლინი", is_visible: true },
      { country: "other", city_name: "დისტანციური", is_visible: true },
    ],
  ])
    assert.equal(
      helio.parseDetail(changed("detail-pb", { cities }), pbUrl).company,
      "ფიბი სერვისის",
    );
  const other = "https://app.helio-ai.com/apply/ryugnuzq4f2trbmw";
  for (const text of [
    fixture("detail-pb"),
    '{"message":"vacancy does not exist"}',
    "null",
    "<html>",
  ])
    assert.throws(
      () => helio.parseDetail(text, other),
      (e: Error) =>
        !(e instanceof UnavailableVacancy) &&
        /missing or mismatched/.test(e.message),
    );
  assert.throws(() =>
    helio.parseDetail(
      fixture("detail-pb"),
      "https://hel-ai.com/apply/mhuhETGe",
    ),
  );
});
