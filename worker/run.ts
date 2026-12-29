import { nextRunAt, quietIntervalMinutes } from './next-run';
import { completeDescription, requireOwnText } from './linked-description';
import { withFormattedText } from './enrich';
import { detailQueueProjection } from './detail-queue';
import {
  importDateReason,
  pendingNewItemsSql,
  retireStaleNewItemsSql,
  retireUnusedReviewsSql,
  pendingNewItemsWhere,
  importWindowStart,
} from './new-only';
import { effectiveScraperLimits } from '../lib/scraper-limits';
import { assessReportedTotal, structuralFailure } from './quality';
import { randomUUID } from 'node:crypto';
import {
  readDiscoveryInfo,
  discoveryListingUrl,
  discoverySources,
  planDiscoveryPages,
  DiscoveryPageGuard,
  listingFingerprint,
  type DiscoverySource,
} from './discovery';
import { db } from '../lib/server/db';
import { reconcileAndNotify } from './automation';
import { archiveRemovedByHand, sweepRemovals } from './removal-sweep';
import {
  candidateSources,
  archiveSources,
  ARCHIVE_CONFIRMATIONS,
  checkRemovals,
  countShadowAbsences,
  markRemovalCandidates,
  removalAllowance,
  ROTATION_CONFIRMATIONS,
  rotateRemovalChecks,
  rotationSources,
  shadowSources,
} from './removal-check';
import type { SourceId } from '../lib/types';
import {
  getSourceConfig,
  modules,
  detailRequestUrl,
  listLinks,
  listingPosition,
  parseDetail,
  additionalListing,
  UnavailableVacancy,
  UnpublishableVacancy,
  type ListedLink,
} from './adapters';
import {
  sourceFetch,
  SourceHttpError,
  deferredSourceFailure,
  takeSourceHttpDiagnostic,
} from './http';
import { discoverItems, stageVacancy } from './importer';
import { refreshEmployerBoard } from './employer-board';
import { refreshRenewed } from './renewals';
import { sweepDayArchives } from './day-archives';
import { retireCarried } from './carried';
import {
  acquireSourceLease,
  releaseSourceLease,
  startLeaseHeartbeat,
} from './source-lease';
/** Wall-clock budget for one source run; the workflow's job timeout must stay above it. */
export function runBudgetMs() {
  const minutes = Number(process.env.SCRAPE_BUDGET_MINUTES);
  return Math.max(1, Math.min(300, minutes > 0 ? minutes : 22)) * 60_000;
}
/**
 * Detail pages are processed by a few workers at once. Requests to one host are still
 * spaced by the host queue in http.ts, so the parallelism only overlaps network waits with
 * database writes and with fetches to employers' own sites.
 */
export function detailConcurrency() {
  const configured = Number(process.env.DETAIL_CONCURRENCY);
  return Math.max(1, Math.min(6, configured > 0 ? Math.floor(configured) : 3));
}
export async function runSource(
  source: SourceId,
  limit = Number(process.env.CRAWL_BATCH_SIZE) || 20,
) {
  const activeConfig = getSourceConfig(source);
  const startedAt = Date.now();
  let budgetMs = runBudgetMs();
  const ttlMs = budgetMs + 5 * 60_000;
  const owner = randomUUID();
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  limit = Math.max(1, Math.min(1000, Math.floor(limit) || 20));
  let locked = false;
  const runId = randomUUID();
  let started = false;
  let imported = 0,
    changed = 0,
    failed = 0,
    discovered = 0,
    removed = 0,
    // Advertisements that parsed but had nothing written in them.
    blank = 0,
    linked = 0,
    expired = 0,
    qualityHeld = 0,
    suppressed = 0,
    dateSkipped = 0,
    budgetExhausted = false;
  let newAttempts = 0,
    recheckAttempts = 0,
    unchanged = 0;
  let removalCheck: Awaited<ReturnType<typeof checkRemovals>> | null = null;
  let removalRotation: Awaited<ReturnType<typeof rotateRemovalChecks>> | null =
    null;
  let removalSweep: Awaited<ReturnType<typeof sweepRemovals>> = null;
  let removalShadow: number | null = null;
  const metrics = () => ({
    new_attempts: newAttempts,
    recheck_attempts: recheckAttempts,
    unchanged,
    linked,
    removed,
    blank,
    expired,
    quality_held: qualityHeld,
    suppressed,
    date_skipped: dateSkipped,
    budget_exhausted: budgetExhausted,
    batch_limit: limit,
    budget_minutes: budgetMs / 60_000,
    ...(removalCheck ? { removal_check: removalCheck } : {}),
    ...(removalRotation ? { removal_rotation: removalRotation } : {}),
    ...(removalSweep ? { removal_sweep: removalSweep } : {}),
    ...(removalShadow === null ? {} : { removal_shadow: removalShadow }),
  });
  try {
    locked = await acquireSourceLease(source, owner, ttlMs);
    if (!locked) return { skipped: true };
    takeSourceHttpDiagnostic(source);
    heartbeat = startLeaseHeartbeat(source, owner, ttlMs);
    const config = (
      await db().query('SELECT * FROM sources WHERE id=$1', [source])
    ).rows[0];
    if (!config?.enabled || config.retired) return { skipped: true };
    // Pending work ages out of the three-day window even without another fetch.
    // Run under the source lease, before discovering or processing new records.
    await db().query(retireStaleNewItemsSql, [source]);
    await db().query(retireUnusedReviewsSql, [source]);
    const configuredPages = Number(process.env.DISCOVERY_PAGE_BUDGET ?? 20);
    const limits = effectiveScraperLimits(config, {
      batch: limit,
      minutes: budgetMs / 60_000,
      pages: Number.isFinite(configuredPages)
        ? Math.max(0, Math.min(80, Math.floor(configuredPages)))
        : 20,
    });
    limit = limits.batch;
    budgetMs = limits.minutes * 60_000;
    await db().query(
      "UPDATE source_runs SET status='interrupted',finished_at=now(),error='Worker interrupted; next run retries pending items' WHERE source_id=$1 AND status='running'",
      [source],
    );
    await db().query(
      "INSERT INTO source_runs(id,source_id,run_kind) VALUES($1,$2,'discovery')",
      [runId, source],
    );
    started = true;
    await db().query(
      'UPDATE sources SET last_started_at=now(),requested_at=NULL WHERE id=$1',
      [source],
    );
    const paginated = (discoverySources as readonly string[]).includes(source);
    // An employer-board source has no first page: this run's boards start at the stored
    // cursor, which moves before each read so that a board that fails is not tried first again.
    const employerBoards = Boolean(modules[source]?.employerBoards);
    const boardCount = employerBoards
      ? modules[source]!.listingInfo('').totalPages || 0
      : 0;
    const boardCursor = Number(config.discovery_cursor) || 0;
    const boardUrl = (offset: number) =>
      modules[source]!.listingUrl(1 + ((boardCursor + offset) % boardCount));
    if (employerBoards && !boardCount) throw Error('No employer boards configured');
    // Copies another board's record now covers leave before anything new is read.
    if (employerBoards) removed += await retireCarried(source);
    const passBoard = () =>
      db().query(
        'UPDATE sources SET discovery_cursor=discovery_cursor+1 WHERE id=$1',
        [source],
      );
    const listUrl = employerBoards
      ? boardUrl(0)
      : paginated
        ? discoveryListingUrl(source as DiscoverySource)
        : activeConfig.list;
    if (employerBoards) await passBoard();
    const html = await sourceFetch(source, listUrl);
    const links: ListedLink[] = listLinks(source, html, listUrl);
    const listingVacancies = modules[source]?.listingSnapshot
      ? new Map(
          links.map((link) => [
            link.url,
            parseDetail(source, html, link.url, link.hints),
          ]),
        )
      : null;
    const firstObserved = links.length
      ? links
      : (modules[source]?.closedListingIds?.(html) || []).map((externalId) => ({
          externalId,
        }));
    if (!firstObserved.length && !employerBoards)
      throw Error(
        'Listing returned no vacancy links; source structure may have changed',
      );
    const info = paginated
      ? readDiscoveryInfo(source as DiscoverySource, html)
      : null;
    // A board that re-dates renewed vacancies is read to its last page: a renewal moves an
    // id we already know to the top, so "two pages of nothing new" says nothing there.
    const listedDocuments = modules[source]?.listedDocuments
      ? new Map(modules[source].listedDocuments(html))
      : null;
    const guard = new DiscoveryPageGuard();
    guard.accept(firstObserved);
    let knownPages = 0;
    let pagesRead = 1;
    const rememberPage = async (
      url: string,
      pageLinks: ListedLink[],
      observed = pageLinks.map(({ externalId }) => ({ externalId })),
    ) => {
      // Store hints for parsing, without rewriting historical snapshots before new imports.
      // A card the listing already dates before the window is never fetched, so it is not
      // stored either, and a page of only such cards counts as nothing new.
      const windowStart = importWindowStart();
      const current = pageLinks.filter(
        (link) =>
          !link.hints?.datePosted || link.hints.datePosted >= windowStart,
      );
      const inserted = await discoverItems(source, current, {
        updateStoredHints: false,
      });
      knownPages = inserted === 0 ? knownPages + 1 : 0;
      await db().query(
        `INSERT INTO source_discovery_pages(source_id,url,signature,item_count) VALUES($1,$2,$3,$4)
        ON CONFLICT(source_id,url) DO UPDATE SET signature=excluded.signature,item_count=excluded.item_count,observed_at=now()`,
        [source, url, listingFingerprint(observed), pageLinks.length],
      );
    };
    await rememberPage(listUrl, links, firstObserved);
    if (listingVacancies) {
      const refreshed = await refreshEmployerBoard(source, [
        ...listingVacancies.values(),
      ]);
      changed += refreshed.changed;
      removed += refreshed.removed;
    }
    const countQuality = info
      ? assessReportedTotal(config.reported_total, info.reportedTotal, {
          value: config.reported_total_candidate,
          firstSeen: config.reported_total_first_seen,
          lastSeen: config.reported_total_last_seen,
          observations: config.reported_total_observations || 0,
        })
      : null;
    if (countQuality)
      await db().query(
        `UPDATE sources SET quality_warning=$2,reported_total_candidate=$3,reported_total_first_seen=$4,reported_total_last_seen=$5,reported_total_observations=$6 WHERE id=$1`,
        [
          source,
          countQuality.warning,
          countQuality.candidate,
          countQuality.firstSeen,
          countQuality.lastSeen,
          countQuality.observations,
        ],
      );
    if (info && !countQuality?.hold)
      await db().query(
        'UPDATE sources SET reported_total=$2,reported_pages=$3,discovery_observed_at=now() WHERE id=$1',
        [source, info.reportedTotal, info.totalPages],
      );
    let discoveryWarning = countQuality?.warning || '';
    // A source whose shape or coverage looks different needs a person; a single failed
    // fetch that the backoff will retry does not.
    let discoveryStructural = Boolean(countQuality?.warning);
    const pageBudget = limits.pages;
    const extraPages =
      countQuality?.hold || pageBudget === 0
        ? []
        : employerBoards
          ? Array.from(
              { length: Math.min(pageBudget, boardCount - 1) },
              (_, i) => boardUrl(i + 1),
            )
          : paginated
          ? planDiscoveryPages(source as DiscoverySource, info!, 0, pageBudget)
              .urls
          : [
              ...new Set(
                // hr.gov.ge dates a vacancy by its first appearance, so it never reads
                // past page three, where every id would already be days old.
                Array.from(
                  { length: Math.min(source === 'hrgov' ? 2 : 3, pageBudget) },
                  (_, offset) => additionalListing(source, html, offset),
                ).filter((url): url is string => !!url),
              ),
            ];
    if (paginated && !info?.totalPages) {
      discoveryWarning =
        'Listing page count is unavailable; first page retained and discovery will retry';
      discoveryStructural = true;
    }
    let paidTier = listingPosition(
      source,
      html,
      links,
      importWindowStart(),
    ).paidTier;
    let boardFailures = 0;
    for (const extra of extraPages) {
      if (
        (knownPages >= 2 && !paidTier && !listedDocuments && !employerBoards) ||
        // Listing pages are all the reading an employer-board source does before details.
        Date.now() - startedAt >= budgetMs * (employerBoards ? 0.6 : 0.2)
      )
        break;
      if (employerBoards) await passBoard();
      try {
        const pageHtml = await sourceFetch(source, extra);
        const pageLinks = listLinks(source, pageHtml, extra);
        const closedIds = pageLinks.length
          ? []
          : modules[source]?.closedListingIds?.(pageHtml) || [];
        const observed = pageLinks.length
          ? pageLinks
          : closedIds.map((externalId) => ({ externalId }));
        const accepted = employerBoards ? 'accepted' : guard.accept(observed);
        if (accepted !== 'accepted') {
          discoveryWarning =
            'Pagination returned ' + accepted + ' page; stopping discovery';
          // A page whose every entry is closed carries no link and is ordinary on a board
          // that keeps expired records in its listing. A page repeating one already read is
          // the pagination itself behaving differently than the source described.
          discoveryStructural = accepted === 'repeated';
          break;
        }
        await rememberPage(extra, pageLinks, observed);
        pagesRead++;
        links.push(...pageLinks);
        for (const [id, document] of modules[source]?.listedDocuments?.(
          pageHtml,
        ) || [])
          listedDocuments?.set(id, document);
        // A newest-first listing has passed the import window once every card it prints
        // is dated before it; deeper pages only hold older postings. Inside a paid tier
        // the next tier starts from today again, so known or old pages do not end it.
        const position = listingPosition(
          source,
          pageHtml,
          pageLinks,
          importWindowStart(),
        );
        paidTier = position.paidTier;
        if (paidTier) knownPages = 0;
        else if (position.past && !listedDocuments && !employerBoards) break;
        boardFailures = 0;
      } catch (e) {
        discoveryWarning = 'Listing page: ' + (e as Error).message;
        // One employer's board being down says nothing about the next; three in a row do.
        if (!employerBoards || ++boardFailures >= 3) break;
      }
    }

    discovered = new Set(links.map((a) => a.externalId)).size;
    if (listedDocuments?.size)
      changed += (await refreshRenewed(source, listedDocuments, links)).renewed;
    // Only recent unseen records; completed snapshots and the historical backlog
    // are never queued. Migration 033 retires the pre-switch backlog once.
    // A complete single-response listing nominates absent records; confirming them
    // spends part of the existing detail allowance. No extra listing requests.
    const listedIds = links.map((link) => link.externalId);
    // A paginated board's walk is a whole listing only when it reached the last page.
    const wholeListing =
      !paginated || (!!info?.totalPages && pagesRead >= info.totalPages);
    if (!discoveryWarning && wholeListing && candidateSources.includes(source)) {
      await markRemovalCandidates(source, listedIds);
      removalCheck = await checkRemovals(
        source, removalAllowance(limit), startedAt + budgetMs,
      );
      recheckAttempts += removalCheck.attempted;
      removed += removalCheck.removed;
    }
    // Day-archive boards: once a day the archives nominate, every run confirms.
    if (!discoveryWarning && archiveSources.includes(source)) {
      await sweepDayArchives(source, startedAt + budgetMs * 0.5);
      removalCheck = await checkRemovals(
        source, ARCHIVE_CONFIRMATIONS, startedAt + budgetMs,
      );
      recheckAttempts += removalCheck.attempted;
      removed += removalCheck.removed;
    }
    // Weekly-pass boards: yesterday's "gone" answers are confirmed first.
    if (!discoveryWarning && rotationSources.includes(source)) {
      removalCheck = await checkRemovals(
        source, ROTATION_CONFIRMATIONS, startedAt + budgetMs,
      );
      recheckAttempts += removalCheck.attempted;
      removed += removalCheck.removed;
    }
    if (!discoveryWarning && shadowSources.includes(source))
      removalShadow = await countShadowAbsences(source, listedIds);
    const pending = (
      await db().query(pendingNewItemsSql(detailQueueProjection), [
        source,
        limit - (removalCheck?.attempted ?? 0),
      ])
    ).rows;
    let consecutiveDetailFailures = 0;
    let stoppedEarly = false;
    let attempted = 0;
    const queue = pending;
    let next = 0;
    let halt = false;
    const processItem = async (item: (typeof queue)[number]) => {
      try {
        const parsed =
          listingVacancies?.get(item.url) ??
          parseDetail(
            source,
            await sourceFetch(source, detailRequestUrl(source, item.url)),
            item.url,
            item.listing_hints,
          );
        // Do not fetch employer attachments for an old/undated vacancy.
        const data = importDateReason(parsed.datePosted)
          ? parsed
          : withFormattedText(
              requireOwnText(
                await completeDescription(parsed, item.raw, item.failures, {
                  reuseVerified: true,
                }),
              ),
            );
        const outcome = await stageVacancy(
          item.id,
          data,
          config.detail_interval_hours,
        );
        consecutiveDetailFailures = 0;
        if (outcome === 'imported') imported++;
        if (outcome === 'suppressed') suppressed++;
        if (outcome === 'changed') changed++;
        if (outcome === 'unchanged') unchanged++;
        if (outcome === 'linked' || outcome === 'duplicate') linked++;
        if (outcome === 'expired') expired++;
        if (outcome === 'outside_window' || outcome === 'undated')
          dateSkipped++;
        if (outcome === 'quality_held') qualityHeld++;
      } catch (e) {
        /* A withdrawn posting and an advertisement with nothing written in it
           are both answers, not faults: the source is working. They are
           re-confirmed on the slow schedule and never count towards the
           consecutive failures that halt a run. */
        if (
          (e instanceof SourceHttpError && [404, 410].includes(e.status)) ||
          e instanceof UnavailableVacancy ||
          e instanceof UnpublishableVacancy
        ) {
          if (e instanceof UnpublishableVacancy) blank++;
          else removed++;
          consecutiveDetailFailures = 0;
          // A withdrawn vacancy is re-confirmed at a growing interval, not every week forever.
          await db().query(
            "UPDATE source_items SET last_checked_at=now(),error=$2,failures=failures+1,quality_candidate=NULL,quality_signature=NULL,quality_warning=NULL,quality_first_seen=NULL,quality_last_seen=NULL,quality_observations=0,next_check_at='infinity'::timestamptz WHERE id=$1",
            [item.id, e.message],
          );
          if (item.job_id)
            await db().query(
              "UPDATE jobs SET needs_review=true,version=version+1 WHERE id=$1 AND NOT needs_review AND status IN ('pending','published')",
              [item.job_id],
            );
          if (item.job_id) await reconcileAndNotify(item.job_id);
          if (item.job_id) await archiveRemovedByHand(item.job_id, item.id);
          return;
        }
        failed++;
        consecutiveDetailFailures++;
        await db().query(
          "UPDATE source_items SET last_checked_at=now(),failures=failures+1,error=$2,next_check_at=now()+(LEAST(1440,30*power(2,LEAST(failures,5)))*interval '1 minute') WHERE id=$1",
          [item.id, (e as Error).message.slice(0, 500)],
        );
        // Stop a broken source without exhausting its backlog.
        if (consecutiveDetailFailures >= 3) {
          stoppedEarly = true;
          halt = true;
        }
      }
    };
    const worker = async () => {
      while (!halt) {
        // Measured on 2026-09-11: jobs.ge spends 11 minutes on 70 details because its
        // robots.txt asks for a 5-second gap, while hr/ss spend about 4. An unfinished batch
        // is retained for the next run.
        if (Date.now() - startedAt > budgetMs) {
          if (next < queue.length) budgetExhausted = true;
          return;
        }
        const item = queue[next++];
        if (!item) return;
        attempted++;
        if (item.previously_imported) recheckAttempts++;
        else newAttempts++;
        await processItem(item);
      }
    };
    await Promise.all(
      Array.from(
        { length: Math.min(detailConcurrency(), queue.length) },
        worker,
      ),
    );
    // New vacancies first; the weekly pass gets the time that is left.
    if (!discoveryWarning && !stoppedEarly) {
      removalRotation = await rotateRemovalChecks(source, startedAt + budgetMs);
      recheckAttempts += removalRotation.attempted;
      removed += removalRotation.removed;
    }
    // Once a day the whole listing shows which imported vacancies the board removed early.
    removalSweep = await sweepRemovals(source);
    const warning =
      [
        takeSourceHttpDiagnostic(source),
        discoveryWarning,
        removalSweep && !removalSweep.complete
          ? `Removal check incomplete (${removalSweep.seen} listed)`
          : null,
        removalCheck?.unknown || removalRotation?.unknown
          ? 'Removal verification stopped after an inconclusive response'
          : null,
        qualityHeld ? `${qualityHeld} invalid new snapshots skipped` : null,
        stoppedEarly
          ? 'Stopped after 3 consecutive detail failures; remaining items retained for retry'
          : null,
        failed ? `${failed} detail pages failed` : null,
      ]
        .filter(Boolean)
        .join('; ') || null;
    await db().query(
      'UPDATE source_runs SET status=$2,finished_at=now(),discovered=$3,imported=$4,changed=$5,failed=$6,error=$7,metrics=$8 WHERE id=$1',
      [
        runId,
        warning ? 'partial' : 'success',
        discovered,
        imported,
        changed,
        failed,
        warning,
        metrics(),
      ],
    );
    const operationalWarning =
      [
        discoveryWarning === countQuality?.warning ? null : discoveryWarning,
        failed ? `${failed} detail pages failed` : null,
      ]
        .filter(Boolean)
        .join('; ') || null;
    // Individual pages fail transiently and retry with backoff; that is a degraded run, not a
    // broken source. Only a changed listing shape, an aborted batch or a mostly-failing batch
    // means the check itself did not succeed.
    const structural = structuralFailure({
      discoveryWarning,
      discoveryStructural,
      stoppedEarly,
      failed,
      attempted,
    });
    const unresolvedQuality = Number(
      (
        await db().query(
          `SELECT count(*)::int AS count FROM source_items WHERE source_id=$1 AND quality_warning IS NOT NULL AND ${pendingNewItemsWhere()}`,
          [source],
        )
      ).rows[0].count,
    );
    const qualityWarning =
      [
        countQuality?.warning,
        unresolvedQuality
          ? `${unresolvedQuality} detail snapshots held for quality review`
          : null,
      ]
        .filter(Boolean)
        .join('; ') || null;
    await db().query('UPDATE sources SET quality_warning=$2 WHERE id=$1', [
      source,
      qualityWarning,
    ]);
    // A board with nothing new is checked less often until it has something again.
    const recent = (
      await db().query<{ fresh: number }>(
        `SELECT imported + changed AS fresh FROM source_runs
          WHERE source_id=$1 AND run_kind='discovery' AND status IN ('success','partial')
          ORDER BY started_at DESC LIMIT 3`,
        [source],
      )
    ).rows;
    const emptyStreak = recent.findIndex((r) => r.fresh > 0);
    await db().query(
      'UPDATE sources SET last_success_at=CASE WHEN $3::text IS NULL THEN now() ELSE last_success_at END,last_error=$2,consecutive_failures=0,next_run_at=$4 WHERE id=$1',
      [
        source,
        operationalWarning,
        structural,
        nextRunAt(
          quietIntervalMinutes(
            config.interval_minutes,
            emptyStreak === -1 ? recent.length : emptyStreak,
          ),
        ),
      ],
    );
    return {
      source,
      discovered,
      imported,
      changed,
      failed,
      removed,
      blank,
      linked,
      expired,
      budgetExhausted,
      qualityHeld,
      warning,
      structural,
    };
  } catch (e) {
    const error = (e as Error).message.slice(0, 500);
    const deferred = deferredSourceFailure(source, error);
    let consecutiveFailures: number | undefined;
    if (started) {
      await db().query(
        'UPDATE source_runs SET status=$7,finished_at=now(),error=$2,discovered=$3,imported=$4,changed=$5,failed=$6,metrics=$8 WHERE id=$1',
        [
          runId,
          error,
          discovered,
          imported,
          changed,
          failed,
          deferred ? 'deferred' : 'failed',
          metrics(),
        ],
      );
      consecutiveFailures = (
        await db().query(
          "UPDATE sources SET last_error=$2,consecutive_failures=consecutive_failures+1,next_run_at=now()+CASE WHEN $3 THEN interval '1 day' ELSE (LEAST(1440,interval_minutes*power(2,LEAST(consecutive_failures,5)))*interval '1 minute') END WHERE id=$1 RETURNING consecutive_failures",
          [source, error, deferred],
        )
      ).rows[0]?.consecutive_failures;
    }
    return { source, error, deferred, consecutiveFailures };
  } finally {
    if (locked) takeSourceHttpDiagnostic(source);
    clearInterval(heartbeat);
    if (locked) await releaseSourceLease(source, owner);
  }
}
