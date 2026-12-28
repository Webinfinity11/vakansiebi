import robotsParser from 'robots-parser';
import { setTimeout as delay } from 'node:timers/promises';
import type { SourceId } from '../lib/types';
import { getSourceConfig, maxResponseBytes } from './adapters';
import { SsNextFallback } from './adapters/ss-next';
import { httpDiagnostic } from './http-diagnostics';
/** Government hosts are unreachable from some networks (GitHub runners); that is a network fact, not a source failure. */
/**
 * The request never got an answer: it timed out, the connection was refused or reset, or a
 * name lookup failed for now. gancxadebebi answered at 15:07 and 18:46 and refused the
 * connection at 20:58, which is the network, not a changed site. A name that does not exist
 * at all (ENOTFOUND) is not on this list, and neither is any answer the site did give.
 */
export function transientNetworkFailure(error: string) {
  return /^Source request failed: (UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET|AbortError|TimeoutError|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN)$/.test(
    error,
  );
}
/** Sources that cannot be reached from cloud runners at all are retried tomorrow, not now. */
export function deferredSourceFailure(source: SourceId, error: string) {
  return (
    (source === 'hrgov' || source === 'worknet') &&
    transientNetworkFailure(error)
  );
}
/**
 * A connection that times out once or twice is the network; the third in a row is a source that
 * may be blocking the scraper, and that needs a person. Only the colour of the job depends on
 * this — the source keeps its normal backoff either way. Anything that is not a timeout, such as
 * a changed page structure, needs a person the first time.
 */
export const timeoutsBeforeAlarm = 3;
export function failureNeedsPerson(
  error: string,
  deferred: boolean,
  consecutiveFailures?: number,
) {
  if (deferred) return false;
  if (
    transientNetworkFailure(error) &&
    typeof consecutiveFailures === 'number' &&
    consecutiveFailures < timeoutsBeforeAlarm
  )
    return false;
  return true;
}
export class SourceHttpError extends Error {
  constructor(
    public status: number,
    diagnostic = '',
  ) {
    super(`Source returned HTTP ${status}${diagnostic}`);
  }
}
/**
 * A 404/410 means a removed vacancy only while the board itself still answers. jobs.ge began
 * answering 410 to every request from this crawler on 2026-12-17, including its own listing,
 * and each recheck then archived a live vacancy as removed (153 in one run). When the listing
 * refuses too, the answer is about the crawler, so it is reported under a name that no removal
 * rule matches; the vacancy keeps its last verified version.
 */
export class SourceBlockedError extends SourceHttpError {
  constructor(
    public answered: number,
    public listingStatus: number,
    diagnostic = '',
  ) {
    super(403, diagnostic);
    this.message = `Source refused the crawler (HTTP ${answered}, listing HTTP ${listingStatus})${diagnostic}`;
  }
}
// One listing check per source every ten minutes, shared by concurrent detail workers.
const listingChecks = new Map<
  SourceId,
  { at: number; status: Promise<number> }
>();
async function listingStatus(source: SourceId) {
  const cached = listingChecks.get(source);
  if (cached && Date.now() - cached.at < 600000) return cached.status;
  const status = allowedFetch(source, getSourceConfig(source).list).then(
    (r) => r.status,
    () => 0,
  );
  listingChecks.set(source, { at: Date.now(), status });
  return status;
}
export function forgetListingChecks() {
  listingChecks.clear();
}
// Source leases serialize each source's run. Keep just its first HTTP diagnostic,
// including a recovered 403, for source_runs.error; never cache response headers/body.
const sourceDiagnostics = new Map<SourceId, string>();
export function takeSourceHttpDiagnostic(source: SourceId) {
  const diagnostic = sourceDiagnostics.get(source) || null;
  sourceDiagnostics.delete(source);
  return diagnostic;
}
const ssNext = new SsNextFallback();
const agent = 'ErtadVacancyBot/0.1';
/* jobs.ge answers 410 to every non-browser User-Agent since 2026-12-17. Its owners told the
   JOBX owner on 2026-12-21 that reading the vacancies is allowed, the block is aimed at
   others, and advised not to come as a bot.
   On 2026-12-28 the owner decided that the boards in `quietSources` are read the same way:
   under a browser name and slowly. Every board's robots.txt rules and crawl-delay still
   apply. hr.ge (which asked not to be read) and jobs.ss.ge (which refuses the crawler behind
   a challenge) are deliberately not here: a different name must not get round a refusal. */
const browserAgent =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
export const quietSources: readonly SourceId[] = [
  'awork',
  'dk',
  'jobify',
  'teacherjobs',
  'bemor',
  'selfrecruit',
  'helio',
];
/** Five seconds between requests to a quiet board: the pace jobs.ge's crawl-delay sets. */
const quietDelayMs = 5000;
const sourceAgents: Partial<Record<SourceId, string>> = {
  jobs: browserAgent,
  ...Object.fromEntries(quietSources.map((source) => [source, browserAgent])),
};
export const requestAgent = (source: SourceId) => sourceAgents[source] ?? agent;
const robotsCache = new Map<
  string,
  { at: number; rules: ReturnType<typeof robotsParser> }
>();
/**
 * Politeness per host, not per source. The large boards answer in well under a second and
 * one request a second from a single crawler is ordinary browsing load; the small government
 * and classified sites keep the slower default. A robots.txt crawl-delay always wins.
 */
const defaultDelay: Partial<Record<SourceId, number>> = {
  hr: 1000,
  jobs: 1000,
  ss: 1000,
};
export function sourceDelayMs(source: SourceId) {
  const configured = Number(process.env.CRAWL_DELAY_MS);
  return Math.max(
    quietSources.includes(source) ? quietDelayMs : 1000,
    configured > 0 ? configured : defaultDelay[source] || 2000,
  );
}
/**
 * Serialises requests to one host. Concurrent detail workers therefore never fire at the same
 * host together: each waits its turn, then the minimum gap since the previous request.
 */
const hostQueue = new Map<string, Promise<unknown>>();
const lastRequest = new Map<string, number>();
export async function hostTurn(hostname: string, gapMs: number) {
  const previous = hostQueue.get(hostname) || Promise.resolve();
  let release!: () => void;
  const turn = new Promise<void>((resolve) => (release = resolve));
  hostQueue.set(
    hostname,
    previous.then(() => turn),
  );
  await previous.catch(() => {});
  const elapsed = Date.now() - (lastRequest.get(hostname) || 0);
  await delay(Math.max(0, gapMs - elapsed));
  lastRequest.set(hostname, Date.now());
  release();
}
export function validateUrl(source: SourceId, value: string) {
  const u = new URL(value);
  if (
    u.protocol !== 'https:' ||
    u.port ||
    u.username ||
    u.password ||
    !getSourceConfig(source).hosts.includes(u.hostname)
  )
    throw Error('URL is outside allowed source hosts');
  return u;
}
async function rawFetch(
  source: SourceId,
  value: string,
  gapMs: number,
  redirects = 0,
): Promise<{ status: number; text: string; diagnostic: string }> {
  const url = validateUrl(source, value);
  // A board occasionally bounces through www/locale hops before answering; five is plenty and
  // still stops a loop quickly.
  if (redirects > 5) throw Error('Too many redirects');
  await hostTurn(url.hostname, gapMs);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    let r: Response;
    try {
      r = await fetch(url, {
        headers: {
          'User-Agent': requestAgent(source),
          Accept: 'text/html,application/xml,text/xml,text/plain',
        },
        redirect: 'manual',
        signal: controller.signal,
      });
    } catch (error) {
      const cause = (error as { cause?: { code?: string } }).cause?.code;
      throw Error(`Source request failed: ${cause || (error as Error).name}`);
    }
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
      await r.body?.cancel();
      return rawFetch(
        source,
        new URL(r.headers.get('location')!, url).href,
        gapMs,
        redirects + 1,
      );
    }
    const limit = maxResponseBytes(source);
    if (Number(r.headers.get('content-length')) > limit) {
      await r.body?.cancel();
      throw Error('Source response too large');
    }
    const reader = r.body?.getReader();
    let size = 0;
    const chunks: Uint8Array[] = [];
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) {
          await reader.cancel();
          throw Error('Source response too large');
        }
        chunks.push(value);
      }
    }
    const text = Buffer.concat(chunks).toString('utf8');
    const diagnostic = httpDiagnostic(r.status, r.headers, text);
    if (diagnostic && !sourceDiagnostics.has(source))
      sourceDiagnostics.set(
        source,
        `Source returned HTTP ${r.status}${diagnostic}`,
      );
    return { status: r.status, text, diagnostic };
  } finally {
    clearTimeout(timer);
  }
}
const robotsLoading = new Map<string, Promise<void>>();
async function allowedFetch(source: SourceId, value: string) {
  const url = validateUrl(source, value);
  const gapMs = sourceDelayMs(source);
  let cached = robotsCache.get(url.origin);
  if (!cached || Date.now() - cached.at > 3600000) {
    // Concurrent workers share one robots.txt request per origin.
    let loading = robotsLoading.get(url.origin);
    if (!loading) {
      loading = (async () => {
        const robotsUrl = url.origin + '/robots.txt';
        const r = await rawFetch(source, robotsUrl, gapMs);
        // RFC 9309: a 4xx robots.txt means no restrictions; a 5xx means do not crawl yet.
        if (r.status >= 500 || (r.status >= 300 && r.status < 400))
          throw Error(
            `robots.txt unavailable (HTTP ${r.status})${r.diagnostic}`,
          );
        robotsCache.set(url.origin, {
          at: Date.now(),
          rules: robotsParser(robotsUrl, r.status === 200 ? r.text : ''),
        });
      })().finally(() => robotsLoading.delete(url.origin));
      robotsLoading.set(url.origin, loading);
    }
    await loading;
    cached = robotsCache.get(url.origin)!;
  }
  if (cached.rules.isAllowed(url.href, agent) === false)
    throw Error('robots.txt does not allow this URL');
  const crawlDelay = cached.rules.getCrawlDelay(agent);
  if (crawlDelay && crawlDelay > 60)
    throw Error('Source crawl-delay exceeds this worker run budget');
  // The published crawl-delay is the gap between requests to that host, enforced by the
  // host queue rather than an extra sleep on top of it.
  const result = await rawFetch(
    source,
    url.href,
    Math.max(gapMs, (crawlDelay || 0) * 1000),
  );
  return result;
}

export async function sourceFetch(
  source: SourceId,
  value: string,
): Promise<string> {
  const result = await allowedFetch(source, value);
  if (result.status >= 200 && result.status < 300) {
    if (source === 'ss') ssNext.observe(result.text);
    return result.text;
  }
  const error = new SourceHttpError(result.status, result.diagnostic);
  if (source === 'ss' && result.status === 403) {
    try {
      return await ssNext.fetch(value, async (url) => {
        // Same allowlist, robots rules, timeout, response size and host delay.
        // No recursion: only the original HTML 403 can initiate a fallback.
        const response = await allowedFetch('ss', url);
        if (response.status < 200 || response.status >= 300)
          throw new SourceHttpError(response.status, response.diagnostic);
        return response.text;
      });
    } catch {
      // A JSON route's 404 can mean a stale build ID. Keep the HTML 403 so no
      // caller mistakes a failed fallback for a removed vacancy.
    }
  }
  if (result.status === 404 || result.status === 410) {
    const listing = await listingStatus(source);
    if (listing < 200 || listing >= 300)
      throw new SourceBlockedError(result.status, listing, result.diagnostic);
  }
  throw error;
}
