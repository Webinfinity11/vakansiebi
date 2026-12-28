import test from 'node:test';
import assert from 'node:assert/strict';
import {
  forgetListingChecks,
  requestAgent,
  sourceFetch,
  SourceBlockedError,
  SourceHttpError,
  hostTurn,
  sourceDelayMs,
} from '../worker/http';

void test('removed pages retain HTTP status for moderation instead of becoming a parser failure', async (t) => {
  forgetListingChecks();
  // The board's own listing still answers, so the 410 is about this vacancy.
  const mock = t.mock.method(globalThis, 'fetch', async (url: URL) => {
    return new Response('<html>listing</html>', {
      status: url.pathname === '/robots.txt' ? 404 : url.pathname === '/' ? 200 : 410,
    });
  });
  try {
    await assert.rejects(
      () => sourceFetch('hr', 'https://www.hr.ge/announcement/123/test'),
      (error: unknown) =>
        error instanceof SourceHttpError && error.status === 410,
    );
  } finally {
    mock.mock.restore();
  }
});

void test('network errors report a diagnostic code without exposing the underlying error content', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('fetch failed with private context', {
      cause: { code: 'UND_ERR_CONNECT_TIMEOUT' },
    });
  });
  try {
    await assert.rejects(
      () => sourceFetch('hr', 'https://www.hr.ge/announcement/124/test'),
      (error: unknown) =>
        error instanceof Error &&
        error.message === 'Source request failed: UND_ERR_CONNECT_TIMEOUT',
    );
  } finally {
    mock.mock.restore();
  }
});

void test('a 4xx robots.txt means no restrictions and the page is fetched', async (t) => {
  const requested: string[] = [];
  const mock = t.mock.method(globalThis, 'fetch', async (url: URL) => {
    requested.push(url.pathname);
    return url.pathname === '/robots.txt'
      ? new Response('forbidden', { status: 401 })
      : new Response('<html>vacancy body</html>', { status: 200 });
  });
  try {
    // A fresh origin: robots.txt answers are cached per origin across tests.
    const text = await sourceFetch('hr', 'https://hr.ge/announcement/125/test');
    assert.equal(text, '<html>vacancy body</html>');
    assert.deepEqual(requested, ['/robots.txt', '/announcement/125/test']);
  } finally {
    mock.mock.restore();
  }
});

void test('a 5xx robots.txt stops the crawl before any page is requested', async (t) => {
  const requested: string[] = [];
  const mock = t.mock.method(globalThis, 'fetch', async (url: URL) => {
    requested.push(url.pathname);
    return new Response('', { status: 503 });
  });
  try {
    await assert.rejects(
      () => sourceFetch('jobs', 'https://www.jobs.ge/ge/?view=jobs&id=1'),
      /robots\.txt unavailable \(HTTP 503\)/,
    );
    assert.deepEqual(requested, ['/robots.txt']);
  } finally {
    mock.mock.restore();
  }
});

void test('one host serves concurrent callers one at a time with the gap between them', async () => {
  const gap = 50;
  const turns: number[] = [];
  await Promise.all(
    [1, 2, 3].map(() =>
      hostTurn('serialised.test', gap).then(() => turns.push(Date.now())),
    ),
  );
  assert.equal(turns.length, 3);
  // Timers may fire a millisecond early; anything close to the gap proves serialisation.
  assert.ok(turns[1] - turns[0] >= gap - 5, `second turn after ${turns[1] - turns[0]}ms`);
  assert.ok(turns[2] - turns[1] >= gap - 5, `third turn after ${turns[2] - turns[1]}ms`);
  // A later caller still waits for the gap since the previous request.
  const before = Date.now();
  await hostTurn('serialised.test', gap);
  assert.ok(Date.now() - before >= gap - 5);
  // Different hosts never wait on each other.
  const started = Date.now();
  await Promise.all([hostTurn('a.test', 500), hostTurn('b.test', 500)]);
  assert.ok(Date.now() - started < 400);
});

void test('crawl delay defaults per source and the override never drops below a second', () => {
  const saved = process.env.CRAWL_DELAY_MS;
  try {
    delete process.env.CRAWL_DELAY_MS;
    for (const source of ['hr', 'jobs', 'ss'] as const)
      assert.equal(sourceDelayMs(source), 1000);
    for (const source of ['hrgov', 'gancxadebebi', 'worknet', 'myjobs'] as const)
      assert.equal(sourceDelayMs(source), 2000);
    process.env.CRAWL_DELAY_MS = '3000';
    assert.equal(sourceDelayMs('hr'), 3000);
    assert.equal(sourceDelayMs('hrgov'), 3000);
    process.env.CRAWL_DELAY_MS = '200';
    assert.equal(sourceDelayMs('hr'), 1000);
    assert.equal(sourceDelayMs('hrgov'), 1000);
    process.env.CRAWL_DELAY_MS = 'soon';
    assert.equal(sourceDelayMs('hrgov'), 2000);
  } finally {
    if (saved === undefined) delete process.env.CRAWL_DELAY_MS;
    else process.env.CRAWL_DELAY_MS = saved;
  }
});

void test('a board that refuses its own listing too is blocking the crawler, not removing vacancies', async (t) => {
  forgetListingChecks();
  const requested: string[] = [];
  const mock = t.mock.method(globalThis, 'fetch', async (url: URL) => {
    requested.push(url.pathname + url.search);
    return new Response('<html>410 Gone</html>', {
      status: url.pathname === '/robots.txt' ? 200 : 410,
    });
  });
  try {
    for (const id of [775501, 775502])
      await assert.rejects(
        () => sourceFetch('jobs', `https://jobs.ge/ge/?view=jobs&id=${id}`),
        (error: unknown) =>
          error instanceof SourceBlockedError &&
          error.status !== 404 &&
          error.status !== 410 &&
          // The removal rules match these exact texts; a refusal must never look like one.
          !/^(Source returned HTTP (404|410)|Source vacancy unavailable)$/.test(error.message) &&
          error.message.startsWith('Source refused the crawler (HTTP 410, listing HTTP 410)'),
      );
    // Two refused vacancies, one shared listing check.
    assert.equal(requested.filter((path) => path === '/ge/ads/').length, 1);
  } finally {
    mock.mock.restore();
    forgetListingChecks();
  }
});

void test('a vacancy gone from a board that still answers is reported as removed', async (t) => {
  forgetListingChecks();
  const mock = t.mock.method(globalThis, 'fetch', async (url: URL) => {
    if (url.pathname === '/robots.txt') return new Response('', { status: 404 });
    return url.pathname === '/ge/ads/'
      ? new Response('<html>listing</html>', { status: 200 })
      : new Response('', { status: 410 });
  });
  try {
    await assert.rejects(
      () => sourceFetch('jobs', 'https://www.jobs.ge/ge/?view=jobs&id=775503'),
      (error: unknown) =>
        error instanceof SourceHttpError &&
        !(error instanceof SourceBlockedError) &&
        error.status === 410 &&
        error.message === 'Source returned HTTP 410',
    );
  } finally {
    mock.mock.restore();
    forgetListingChecks();
  }
});

void test('jobs.ge and the quiet boards are read under a browser name; a board that refused is not', () => {
  for (const source of ['jobs', 'awork', 'dk', 'jobify', 'teacherjobs'] as const)
    assert.match(requestAgent(source), /^Mozilla\/5\.0 .*Safari/);
  // hr.ge asked not to be read and jobs.ss.ge blocks the crawler: neither is disguised.
  for (const source of ['ss', 'myjobs', 'hr', 'infobatumi'] as const)
    assert.equal(requestAgent(source), 'ErtadVacancyBot/0.1');
});

void test('a quiet board is never read faster than every five seconds', () => {
  const saved = process.env.CRAWL_DELAY_MS;
  try {
    delete process.env.CRAWL_DELAY_MS;
    for (const source of ['awork', 'dk', 'teacherjobs', 'bemor'] as const)
      assert.equal(sourceDelayMs(source), 5000);
    process.env.CRAWL_DELAY_MS = '1000';
    assert.equal(sourceDelayMs('dk'), 5000);
    process.env.CRAWL_DELAY_MS = '8000';
    assert.equal(sourceDelayMs('dk'), 8000);
  } finally {
    if (saved === undefined) delete process.env.CRAWL_DELAY_MS;
    else process.env.CRAWL_DELAY_MS = saved;
  }
});
