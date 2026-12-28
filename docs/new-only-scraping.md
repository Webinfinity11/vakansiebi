# New-only scraping

The catalogue is populated. From activation onward, scheduled collection discovers
new IDs, downloads each new detail once, and publishes valid vacancies dated today
or up to four days before in Asia/Tbilisi (2026-10-15: widened from two days, so a few
missed runs do not lose postings). Unknown, invalid, future and older
publication dates are not imported. Discovery time never substitutes for a source date.

Known IDs cause no snapshot writes or detail requests. Completed IDs remain remembered
even when an expired job is purged. The recent pending queue permits at most three
failed attempts; unavailable pages stop immediately. Historical description repairs
are not part of the scheduled cycle. New vacancies can still fetch the linked employer
text during their initial import.

Each source cycle retires unprocessed records outside the three-day discovery window
and records whose three attempts are exhausted. Their IDs remain stored, so later listing
discovery cannot resurrect them. Admin queue and due counts use the same eligibility
rules as the worker, excluding completed and retired records.

Listing discovery begins at page one instead of rotating through the archive. It stops
after two consecutive pages introduce no new IDs, or at the configured page/time budget.
This keeps a second page for promoted/pinned listings. Listing order and pagination
limits still affect coverage; a long outage can miss announcements outside the three-day
window. Sources without a listing date require one detail request to establish age.

Existing vacancies stay visible until their stored deadline; there is no seven-day
reverification requirement. Expiry uses stored data and sends no source request.
No deadline is invented for undated expiry fields. Later edits on sources are
intentionally not synchronized; early removals are, by a daily listing walk (below).

## Activation

Stop running collectors, deploy the worker change and apply
`033_new_only_scraping.sql` before restarting collection. The migration disables the
pre-switch pending queue and clears old repair requests without deleting jobs or IDs.
Do not apply it while an old worker is running. Publish website changes only via the
repository's deployment workflow. Release authorization was received on September 20, 2026. Verify the migration and live revision during rollout.

Cards now show source publication date and deadline separately, using semantic time
attributes. The release also includes crawlable pagination and search analytics improvements.

## Listing order (2026-10-15)

hr.ge is read with its publish-date filter (`pdf=<window start>`), so only the window is
listed, newest first. jobs.ss.ge is read with `sortBy=OrderDate_desc`; it sorts by date inside
each paid tier (VIP 3, VIP 1, ordinary), so discovery walks through paid tiers and stops in
the ordinary tier at the first page dated wholly before the window or after two pages with
nothing new. hr.ge and jobs.ss.ge cards carry their posting day as a listing hint; a card dated
before the window is not stored and its detail is never fetched. Before this change the default
orders spread new postings over all pages and about a fifth of hr.ge and two fifths of
jobs.ss.ge postings were found (reports/coverage-2026-10-15.md).

## Early removals (2026-10-15)

Once a day per board (jobs.ge, hr.ge, jobs.ss.ge), at the end of a run, the whole listing is
walked — list pages only, no detail requests (`worker/removal-sweep.ts`). A walk counts only if
it saw at least 95% of the board's reported total (jobs.ge, which reports none: 90% of the
previous walk). An imported vacancy missing from one complete walk is remembered
(`source_items.missing_since`); missing again from a complete walk at least 20 hours later, its
item is marked `Source vacancy unavailable` and the usual reconciliation archives the job as
`removed`, unless another board still lists it. Reappearing clears the mark. Cost: jobs.ge
19 pages at its 5-second crawl delay, hr.ge 35 pages, jobs.ss.ge ~176 pages, about six minutes a
day in total.

## Removal verification (written 2026-12-08, released 2026-12-21)

`hr`, `jobs` and `ss` keep the full-listing sweep described above, unchanged except that
JOBX submissions are never marked. There is no rotation over stored vacancies.

`infobatumi` and `liberty` publish their whole listing in the one response discovery already
fetches. After a parse without warnings, absent published/pending records become candidates
(`missing_since`). Only candidates get a detail request, from the existing detail allowance
(`min(10, ceil(batch / 5))`), confirmations first. Removal needs two explicit 404/410 or
adapter-unavailable answers at least 20 hours apart; the first is stored as
`listing_hints.removalMissingAt`. An inconclusive answer removes nothing, voids that first
answer, ends verification for the run and does not stop new imports. A live but unlisted page
is not nominated again for seven days. Reappearing clears everything. JOBX submissions are
excluded; another source keeps its existing protection.

`awork` is shadow only: `source_runs.metrics.removal_shadow` counts absences, nothing changes.

`joob` (2026-12-28, the owner's condition for switching it back on): once a day
`worker/day-archives.ts` reads the day archive (`/YYYY/MM/DD/`, every post of that day on one
page) of each day from which something is still public here, about thirty list pages. A
vacancy its day no longer shows is nominated and one answer from its own page decides (owner:
"a 404 there, or any error, and it goes"): any error status or a page that is no longer that
advertisement removes it at once; only 403/429 or no answer decides nothing, since those are
about the whole site (up to 60 checks a run). A day that fails or lists nothing nominates
nothing. Dry run that day: 588 live, 13 absent from their archives, all six opened were 404.

No automatic removal is guaranteed for `gancxadebebi`,
`hrgov` (deadline or the 30-day undated hiding only), `ss` (blocked) or `mushebi` (shared
page). `liberty` has no independent total to prove its embedded list complete; that can
only cost extra candidate requests, since the vacancy page still decides.

Phone opt-outs require `106_employer_phone_suppression.sql` **before** deploying
this worker/server code. Admin POST `/api/admin/removals` accepts
`{ "action": "block", "phones": ["597024455"], "reason": "მფლობელის მოთხოვნით" }`.
This is a release instruction, not an executed request. The worker checks the
shared suppression function before duplicate linking and retains a nonimportable
source tombstone. The DB jobs trigger also rejects any direct publication path.
Phone matching covers description, facts and application links, with Georgian
local/+995/995/00995/leading-zero formats; source URL numeric IDs are excluded.
Existing approved-source exceptions and rule release behavior are preserved.
The existing admin removal UI now accepts a phone, previews matched counts, confirms
blocking and lists/releases active phone rules. Each active rule also supports
additive phone editing by ID with preview, confirmation and before/after audit;
existing criteria and source exemptions remain unchanged. Preview/count and
confirmation expose the exempt source hosts and exclude their matching vacancies. Phone-only requests send no email.

## Weekly page pass (2026-12-22)

`myjobs`, `dk`, `awork`, `hrgov` and `worknet` are never read whole, so absence from a
listing proves nothing there. Each run, after new imports and in the budget left, a
seventh of the live records (`ceil(live / 7) + 2`, at most 120) whose last check is over
seven days old get their own page requested. Alive: `last_checked_at` and
`listing_hints.removalPresentAt`. Explicitly gone (404/410 or the adapter's unavailable
answer, e.g. worknet status not 1, myjobs status not active): `missing_since` and
`removalMissingAt`; the next run's `checkRemovals` (up to 40) confirms it no sooner than
20 hours later and only then removes. An inconclusive answer (403/429/5xx, worknet's 400,
timeout, parser drift) records nothing and stops the pass for that run. Metrics:
`removal_rotation` and `removal_check`. `gancxadebebi` is left out: a removed advertisement
redirects ambiguously. Checked live 2026-12-22: three live pages per board read as alive,
an invented ID as gone (worknet: closed vacancies gone, an unknown ID inconclusive).

## Renewals on v.dk.ge, new boards, quiet reading (2026-12-28)

v.dk.ge renews a vacancy under the same id by moving `created_at` to the renewal day. Known
ids are never read again, so such vacancies aged out here (an undated vacancy is shown for 30
days from its posting date) while the board still listed them: of 158 listed on 2026-12-28, 78
were archived here and 29 had never been seen, because discovery read the first page only and a
bulk renewal (42 in one day) pushes that day's new postings behind it.

- The board is now read to its last page on every run (9 pages of 21).
- A stored vacancy whose listing entry carries a later posting day is replaced by that entry
  and reconciled (`worker/renewals.ts`); it costs no request, because the listing entry is the
  whole record (`SourceModule.listedDocuments`). No other source renews.
- Removal moved from the weekly page pass to nomination: absent from a walk that reached the
  last page, then two "gone" answers 20 hours apart. `get_by_id` answers 401 for a vacancy that
  is no longer public (`goneStatuses`); read as "cannot tell", it had stopped every run's check.

New boards, registered switched off by migration 114: `jobify` (home page `?page=N`, six a
page, no date on cards), `teacherjobs` (the state school-vacancy register, 100 rows a page with
posting day and deadline) and `bemor` (one page holding every open vacancy). Looked at and not
added: selfrecruit.ge and Helio (no public list of vacancies or employers; Helio prints no
posting date), hrgeorgia.ge (its terms forbid bots and copying; nothing posted since
2026-12-09) and findjobs.ge (an aggregator: 70 of about 5,400 are its own; its crawler page
asks robots to name themselves and to use its partner API for republishing). Adapters for the
last two were written and are kept out of the tree until the owner decides.

Owner's decision of 2026-12-28: awork, dk and the three new boards are read like jobs.ge, under
a browser User-Agent and never faster than one request in five seconds (`quietSources` in
`worker/http.ts`). robots.txt and crawl-delay still apply. hr.ge and jobs.ss.ge are not on that
list: a different name must not get round a refusal.

## Employer boards: selfrecruit.ge and Helio (2026-12-28)

Neither service has a listing of its own. The owner decided to read the career boards of
employers whose vacancies already reached us through other boards' apply links. The lists are
`worker/adapters/selfrecruit-employers.json` (subdomain and the employer name we publish; the
pages state none) and `worker/adapters/helio-employers.json` (board slug and name). They were
built from stored vacancies of the last 60 days and grow only by editing those files.

A module with `employerBoards: true` treats each employer as one listing page. A run starts at
`sources.discovery_cursor`, reads up to `discovery_page_limit` + 1 boards and moves the cursor
before each read, so a dead board is not retried first. An empty board is ordinary; one failing
board does not stop the others, three in a row do. Both sources run every 360 minutes, 41
boards a run (`114_new_boards.sql`), which gets round the lists in about a day. Both are quiet sources.

selfrecruit cards carry the posting day and the deadline; employers that show no dates are not
imported (undated). A removed vacancy redirects to the board, which reads as unavailable.
Helio has no posting date: a vacancy enters only while `status` is `active` and `end_date` is
today or later (`importVacancyDateReason`), and its posting date stays empty. The vacancy page
of either service is the application form, so it is the apply link.

## One answer removes (2026-12-28)

Owner's decision: wherever a vacancy's own page is checked (`candidateSources`,
`rotationSources`, `archiveSources`), one explicit "gone" answer (404/410, the adapter's
unavailable page, or a module's `goneStatuses`) archives it at once. This replaces the two
answers 20 hours apart described above. On joob.ge any error status counts as gone as well.
403/429, 5xx elsewhere, timeouts and robots denials still decide nothing and end checking for
the run. The jobs.ge sweep is a listing comparison, not a page answer, and keeps its two
consecutive absences. jobify, teacherjobs, bemor, selfrecruit and helio joined the weekly pass.

## No doubles from employer boards (2026-12-28)

Owner: no duplicates. A selfrecruit/Helio vacancy is the same as another board's live record
when the title is identical, one employer name contains the other and the cities do not
contradict each other (`worker/carried.ts`). Such a vacancy is not imported (`duplicate`,
counted with `linked`), and at the start of each employer-board run copies that another
board's record now covers are archived as removed. Dry run on the first day: 23 of 57 Helio
vacancies. jobs.ge automatic publishing was switched back on the same day at the owner's
request (30 vacancies had been waiting for review).

## hrgeorgia.ge and findjobs.ge (2026-12-28)

Added at the owner's request after being held. Both are read once a day from their vacancy
sitemap, under the crawler's own name (not a quiet source), 60 vacancies and five minutes a
run, with the weekly removal check. findjobs.ge is mostly a mirror of other boards: only
pages it marks as its own posting are imported (about 70); a copied page is "unavailable".
Known reservations recorded for the owner: hrgeorgia.ge's terms forbid bots and copying, and
findjobs.ge asks robots to use its partner API for republishing.
