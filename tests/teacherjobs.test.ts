// The registry first: a module imported on its own would start the import cycle half-way.
import '../worker/adapters';
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { teacherjobs } from "../worker/adapters/teacherjobs";
import { UnavailableVacancy } from "../worker/adapters/module";

const fixture = (name: string) =>
  readFileSync(
    new URL(`./fixtures/teacherjobs-${name}`, import.meta.url),
    "utf8",
  );
// Captured on 2026-12-28; listing rows print the day without a year.
const captured = new Date("2026-12-28T12:00:00Z");

void test("only exact public vacancy addresses identify a record", () => {
  const id = (url: string) => teacherjobs.externalId(new URL(url));
  assert.equal(id("https://teacherjobs.ge/115050/"), "115050");
  assert.equal(id("https://teacherjobs.ge/115050"), "115050");
  assert.equal(id("https://www.teacherjobs.ge/115050/"), null);
  assert.equal(id("https://teacherjobs.ge.example.com/115050/"), null);
  assert.equal(id("https://teacherjobs.ge/115050/?p=2"), null);
  assert.equal(
    id("https://teacherjobs.ge/print/index.php?vacancy=115050"),
    null,
  );
  assert.equal(id("https://teacherjobs.ge/seeker/"), null);
  assert.equal(id("https://teacherjobs.ge/"), null);
  assert.equal(
    teacherjobs.publicUrl("115050"),
    "https://teacherjobs.ge/115050/",
  );
  assert.equal(
    teacherjobs.detailRequestUrl("https://teacherjobs.ge/115050"),
    "https://teacherjobs.ge/115050/",
  );
  assert.throws(() => teacherjobs.detailRequestUrl("https://teacherjobs.ge/"));
  assert.equal(teacherjobs.listingUrl(1), "https://teacherjobs.ge/");
  assert.equal(teacherjobs.listingUrl(3), "https://teacherjobs.ge/?p=3");
  assert.deepEqual(teacherjobs.config.hosts, ["teacherjobs.ge"]);
});

void test("the listing gives ids newest first with the printed posting day", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: captured });
  const links = teacherjobs.listLinks(fixture("list.html"));
  // The capture keeps 60 of the page's 100 rows.
  assert.equal(links.length, 60);
  assert.equal(new Set(links.map((l) => l.externalId)).size, 60);
  assert.deepEqual(links[0], {
    externalId: "115050",
    url: "https://teacherjobs.ge/115050/",
    hints: { datePosted: "2026-12-28" },
  });
  assert.deepEqual(links.at(-1), {
    externalId: "114949",
    url: "https://teacherjobs.ge/114949/",
    hints: { datePosted: "2026-12-21" },
  });
  const days = links.map((l) => l.hints?.datePosted || "");
  assert.ok(days.every((day) => /^2026-12-\d{2}$/.test(day)));
  assert.deepEqual(days, [...days].sort().reverse());
});

void test("a December row read in January belongs to the year before", (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2027-01-02T12:00:00Z"),
  });
  const links = teacherjobs.listLinks(fixture("list.html"));
  assert.equal(links[0].hints?.datePosted, "2026-12-28");
});

void test("the pager counts pages of the archive, not vacancies", () => {
  assert.deepEqual(teacherjobs.listingInfo(fixture("list.html")), {
    reportedTotal: null,
    pageSize: 100,
    totalPages: 1050,
  });
  assert.deepEqual(teacherjobs.listingInfo("<html><body></body></html>"), {
    reportedTotal: null,
    pageSize: 100,
    totalPages: null,
  });
});

void test("a teaching vacancy keeps school, district, pay, dates and requirements", () => {
  const url = "https://teacherjobs.ge/115050/";
  const job = teacherjobs.parseDetail(fixture("detail-teacher.html"), url);
  assert.equal(
    job.title,
    "მასწავლებელი/მაძიებელი — სახვითი და გამოყენებითი ხელოვნება",
  );
  assert.equal(
    job.company,
    "სსიპ - მცხეთის მუნიციპალიტეტის სოფელ წეროვნის №3 საჯარო სკოლა",
  );
  assert.equal(job.city, "მცხეთა");
  assert.equal(job.salary, "238–450 ₾ / თვე");
  assert.equal(job.salaryMin, 238);
  assert.equal(job.currency, "GEL");
  assert.equal(job.salaryPeriod, "თვე");
  assert.equal(job.datePosted, "2026-12-28");
  assert.equal(job.deadline, "2027-01-10");
  assert.equal(job.url, url);
  assert.equal(job.source, "teacherjobs.ge");
  assert.deepEqual(job.applicationLinks, []);
  assert.deepEqual(job.facts, [
    { label: "სკოლის ტიპი", value: "საჯარო" },
    { label: "კლასი", value: "VIII, X" },
    { label: "სექტორი", value: "ქართული" },
    { label: "რეგიონი", value: "მცხეთა-მთიანეთი" },
    { label: "რაიონი", value: "მცხეთა" },
    { label: "სამუშაო საათები", value: "3 სთ/კვირაში" },
    { label: "ვაკანსიების რაოდენობა", value: "1" },
    { label: "სამუშაოს დაწყების თარიღი", value: "15 იანვარი, 2027წ." },
    { label: "საკონტაქტო ტელეფონი", value: "+995577625645" },
  ]);
  assert.ok(
    job.description.startsWith("ა) უნდა ჰქონდეს სრული ზოგადი განათლება"),
  );
  assert.ok(job.description.includes("www.pedagogi.ge"));
  assert.ok(!job.description.includes("<"));
  assert.ok(!job.description.includes("უკან დაბრუნება"));
});

void test("a vacancy without subject, start date or pay invents none", () => {
  const job = teacherjobs.parseDetail(
    fixture("detail-clerk.html"),
    "https://teacherjobs.ge/115047",
  );
  assert.equal(job.title, "საქმისმწარმოებელი");
  assert.equal(job.city, "დედოფლისწყარო");
  // The page prints "0 ლარი/თვეში" and " , წ." for fields the school left empty.
  assert.equal(job.salary, "");
  assert.equal(job.salaryMin, null);
  assert.equal(job.currency, "");
  assert.equal(job.salaryPeriod, "");
  assert.equal(job.datePosted, "2026-12-28");
  assert.equal(job.deadline, "2027-01-22");
  const labels = (job.facts || []).map((fact) => fact.label);
  assert.ok(!labels.includes("სამუშაოს დაწყების თარიღი"));
  assert.ok(!labels.includes("სექტორი"));
  assert.ok(job.description.includes("eFlow"));
  // The source separates paragraphs with runs of line breaks.
  assert.ok(!/\n{3,}/.test(job.description));
});

void test("a page for another id is refused and an unknown id is unavailable", () => {
  assert.throws(
    () =>
      teacherjobs.parseDetail(
        fixture("detail-teacher.html"),
        "https://teacherjobs.ge/115047/",
      ),
    /identity missing or mismatched/,
  );
  assert.throws(
    () =>
      teacherjobs.parseDetail(
        fixture("detail-missing.html"),
        "https://teacherjobs.ge/999999/",
      ),
    UnavailableVacancy,
  );
  // The listing page answers every unknown path; it is not a vacancy.
  assert.throws(
    () =>
      teacherjobs.parseDetail(
        fixture("list.html"),
        "https://teacherjobs.ge/115050/",
      ),
    /identity missing or mismatched/,
  );
});
