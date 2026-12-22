// Opens the main pages and fails when one is broken, empty or slow. Reads only, changes nothing.
// Usage: node scripts/smoke.mjs http://127.0.0.1:3000   (or https://jobx.ge after a release)
const base = process.argv[2];
if (!base) throw new Error('Usage: node scripts/smoke.mjs <address>');
const pages = ['/', '/business', '/companies', '/post-job', '/cv', '/salaries', '/en', '/blog', '/company', '/calls', '/admin', '/sitemap.xml', '/robots.txt', '/api/health'];
const maxSeconds = 4, maxBytes = 2_500_000;
const failures = [];
async function open(path) {
  const started = performance.now();
  const response = await fetch(base + path, { headers: { 'user-agent': 'jobx-release-check' }, signal: AbortSignal.timeout(30_000) });
  const body = await response.text();
  return { status: response.status, body, seconds: (performance.now() - started) / 1000 };
}
for (const path of pages) {
  let problem = '', result;
  // The first visit warms the page up; a second and third chance rule out one slow moment.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      result = await open(path);
      problem = result.status !== 200 ? `status ${result.status}`
        : !result.body.trim() ? 'empty answer'
        : result.body.length > maxBytes ? `too heavy: ${result.body.length} bytes`
        : result.seconds > maxSeconds ? `slow: ${result.seconds.toFixed(1)}s` : '';
    } catch (error) { problem = error.message; }
    if (!problem) break;
  }
  console.log(`${problem ? 'FAIL' : 'ok  '} ${path} ${result ? `${result.status} ${result.seconds.toFixed(2)}s ${Math.round(result.body.length / 1024)}KB` : ''} ${problem}`);
  if (problem) failures.push(`${path}: ${problem}`);
  // The page people open most is a vacancy, so the first one in the list is opened too.
  const vacancy = path === '/' && result?.body.match(/href="(\/vacancies\/[^"?#]+)"/)?.[1];
  if (vacancy) pages.push(vacancy);
}
if (failures.length) { console.error(`\nBroken pages:\n${failures.join('\n')}`); process.exit(1); }
