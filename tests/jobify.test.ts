// The registry first: a module imported on its own would start the import cycle half-way.
import '../worker/adapters';
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { jobify } from "../worker/adapters/jobify";
import { UnavailableVacancy } from "../worker/adapters/module";

// Trimmed captures of jobify.ge from 2026-12-28: styling attributes, site chrome and
// script-loading rows are removed; the vacancy markup and its flight rows are as served.
const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/jobify-${name}`, import.meta.url), "utf8");
const url = (id: number) => `https://jobify.ge/vacancies/${id}`;
const detail = (id: number) =>
  jobify.parseDetail(fixture(`detail-${id}.html`), url(id));

void test("only the exact public vacancy address identifies a record", () => {
  const id = (value: string) => jobify.externalId(new URL(value));
  assert.equal(id("https://jobify.ge/vacancies/2809"), "2809");
  assert.equal(id("https://jobify.ge/vacancies/2809/"), "2809");
  assert.equal(id("https://jobify.ge/vacancies/2809?auth=base"), "2809");
  for (const other of [
    "http://jobify.ge/vacancies/2809",
    "https://www.jobify.ge/vacancies/2809",
    "https://jobify.ge.example.com/vacancies/2809",
    "https://jobify.ge:8443/vacancies/2809",
    "https://jobify.ge/vacancies/groups",
    "https://jobify.ge/vacancies/groups/3?audience_slug=students",
    "https://jobify.ge/vacancies/02809",
    "https://jobify.ge/vacancies/2809/edit",
    "https://jobify.ge/employer/4666/guest",
    "https://jobify.ge/",
  ])
    assert.equal(id(other), null, other);
  assert.equal(jobify.publicUrl("2809"), url(2809));
  assert.equal(jobify.detailRequestUrl(`${url(2809)}?auth=base`), url(2809));
  assert.throws(() => jobify.detailRequestUrl("https://jobify.ge/"), /Invalid/);
  assert.equal(jobify.listingUrl(1), jobify.config.list);
  assert.equal(jobify.listingUrl(3), "https://jobify.ge/?page=3");
  assert.deepEqual(jobify.config.hosts, ["jobify.ge"]);
});

void test("the home page block lists six vacancies a page, newest first", () => {
  const first = jobify.listLinks(fixture("list-1.html"));
  assert.deepEqual(
    first.map((link) => link.externalId),
    ["2811", "2810", "2809", "2808", "2807", "2806"],
  );
  assert.deepEqual(first[0], {
    externalId: "2811",
    url: url(2811),
    hints: { city: "თბილისი", salaried: false },
  });
  // The card for 2806 prints "1700.00 ₾". No card prints a date, so none is hinted.
  assert.deepEqual(first[5].hints, { city: "თბილისი", salaried: true });
  assert.ok(first.every((link) => link.hints?.datePosted === undefined));

  const second = jobify.listLinks(fixture("list-2.html"));
  assert.deepEqual(
    second.map((link) => link.externalId),
    ["2805", "2804", "2803", "2802", "2800", "2799"],
  );
  assert.deepEqual(jobify.listLinks("<html><body></body></html>"), []);
});

void test("the pager reports the source total and page size", () => {
  for (const page of ["list-1.html", "list-2.html"])
    assert.deepEqual(jobify.listingInfo(fixture(page)), {
      reportedTotal: 522,
      pageSize: 6,
      totalPages: 87,
    });
  assert.deepEqual(jobify.listingInfo("<html></html>"), {
    reportedTotal: null,
    pageSize: null,
    totalPages: null,
  });
});

void test("a plain vacancy keeps its printed dates, employer and full text", () => {
  const job = detail(2809);
  assert.equal(job.title, "მოლარე კონსულტანტი");
  assert.equal(job.company, "SPAR georgia");
  assert.equal(job.city, "თბილისი");
  assert.equal(job.datePosted, "2026-12-27");
  assert.equal(job.deadline, "2027-01-26");
  assert.equal(job.employmentType, "სრული განაკვეთი");
  assert.equal(job.mode, "");
  // "შეთანხმებით" is not a figure.
  assert.equal(job.salary, "");
  assert.equal(job.salaryMin, null);
  assert.equal(job.currency, "");
  assert.equal(job.salaryPeriod, "");
  // The text lives only in the flight payload, in a length-prefixed row.
  assert.match(job.description, /^,,Spar Georgia“ აცხადებს ვაკანსიას/);
  assert.match(job.description, /sparcareer\.selfrecruit\.ge\/s\/F1igA$/);
  assert.ok(!job.description.includes("ვაკანსიის დეტალები"));
  assert.deepEqual(job.facts, [
    { label: "განათლება", value: "არასავალდებულო" },
  ]);
  assert.deepEqual(job.applicationLinks, []);
  assert.equal(job.url, url(2809));
  assert.equal(job.source, "jobify.ge");
  // Shown only once the shared logo allow-list knows the host.
  assert.ok(
    [
      "",
      "https://jobify.ge/media/employers/profile_images/IVa4q86V6nHzudNU_D3bEWe1cr7ubqnUBNjG0uPL3QDq5YaW5WVAxj5AiOVQZ39_T7FcTET.png",
    ].includes(job.logoUrl ?? ""),
  );
});

void test("an explicit lari figure is read without a pay period", () => {
  const job = detail(2806);
  assert.equal(job.title, "საწყობის დამხმარე");
  assert.equal(job.company, "პირამიდა 2022");
  assert.equal(job.datePosted, "2026-12-25");
  assert.equal(job.deadline, "2027-01-24");
  assert.equal(job.salary, "1700 ₾");
  assert.equal(job.salaryMin, 1700);
  assert.equal(job.currency, "GEL");
  assert.equal(job.salaryPeriod, "");
  assert.deepEqual(job.facts, [
    { label: "გამოცდილება", value: "გამოცდილების გარეშე" },
    { label: "განათლება", value: "არასავალდებულო" },
  ]);
  assert.ok(job.description.length > 200);
});

void test("sectioned text, two types, an address and the employer link survive", () => {
  const job = detail(2213);
  assert.equal(job.title, "სტაჟირება შესყიდვების დეპარტამენტში");
  assert.equal(job.company, "elplus.ge");
  assert.equal(job.city, "თბილისი");
  assert.equal(job.datePosted, "2026-10-29");
  assert.equal(job.deadline, "2026-12-28");
  assert.equal(job.employmentType, "ნახევარი განაკვეთი, სტაჟირება");
  assert.equal(job.salary, "800 ₾");
  assert.equal(job.salaryMin, 800);
  const headings = ["სამუშაოს აღწერა", "მოთხოვნები", "რას გთავაზობთ"].map(
    (heading) => job.description.indexOf(`${heading}\n`),
  );
  assert.ok(headings[0] === 0 && headings[1] > 0 && headings[2] > headings[1]);
  // One section arrives inline, the others by reference to a text row.
  assert.match(job.description, /სახანძრო უსაფრთხოების კომპანია „ელ\+“/);
  assert.match(job.description, /ინტერესი შესყიდვების, ბიზნესოპერაციების/);
  assert.ok(
    job.facts?.some(
      ({ label, value }) =>
        label === "მისამართი" &&
        value === "ბერი გაბრიელ სალოსის გამზირი 126, ისანი-სამგორი - ელპლუსი",
    ),
  );
  assert.equal(job.applicationLinks?.length, 1);
  assert.equal(job.applicationLinks?.[0].label, "განაცხადის გაგზავნა");
  assert.match(
    job.applicationLinks?.[0].url ?? "",
    /^https:\/\/elplus\.selfrecruit\.ge\/d38d318f-/,
  );
});

void test("range, dollar and hourly pay follow what the site prints", () => {
  const shown = (value: string) =>
    jobify.parseDetail(
      fixture("detail-2806.html").replace("<span>1700.00 ₾</span>", value),
      url(2806),
    );
  const range = shown("<span>800.00 - 1200.00 ₾</span>");
  assert.equal(range.salary, "800–1200 ₾");
  assert.equal(range.salaryMin, 800);
  assert.equal(range.currency, "GEL");
  const dollars = shown("<span>900 $</span>");
  assert.equal(dollars.salaryMin, 900);
  assert.equal(dollars.currency, "USD");
  // The site shows only these words for hourly pay: no amount is invented from them.
  const hourly = shown("<span>საათობრივი ანაზღაურება</span>");
  assert.equal(hourly.salary, "საათობრივი ანაზღაურება");
  assert.equal(hourly.salaryMin, null);
  assert.equal(hourly.salaryPeriod, "");
  assert.equal(shown("<span>0.00 ₾</span>").salaryMin, null);
});

void test("a date without its year is not completed by guesswork", () => {
  const job = jobify.parseDetail(
    fixture("detail-2809.html").replace(
      "<span>27 დეკემბერი 2026</span>",
      "<span>27 დეკემბერი</span>",
    ),
    url(2809),
  );
  assert.equal(job.datePosted, "");
  assert.equal(job.deadline, "2027-01-26");
});

void test("another vacancy, a foreign page and a removed vacancy cannot import", () => {
  assert.throws(
    () => jobify.parseDetail(fixture("detail-2809.html"), url(2806)),
    /identity/,
  );
  assert.throws(
    () => jobify.parseDetail(fixture("list-1.html"), url(2809)),
    /identity/,
  );
  assert.throws(
    () => jobify.parseDetail("<html><body></body></html>", url(2809)),
    /identity/,
  );
  // The route matches but the apply button belongs to a different vacancy.
  assert.throws(
    () =>
      jobify.parseDetail(
        fixture("detail-2809.html").replaceAll(
          '\\"vacancyId\\":2809',
          '\\"vacancyId\\":2810',
        ),
        url(2809),
      ),
    /identity/,
  );
  // The site answers 200 with its not-found screen for a removed vacancy.
  assert.throws(
    () => jobify.parseDetail(fixture("detail-missing.html"), url(999999)),
    UnavailableVacancy,
  );
  assert.throws(
    () => jobify.parseDetail(fixture("detail-missing.html"), url(2809)),
    /identity/,
  );
});
