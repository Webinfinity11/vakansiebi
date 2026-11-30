/** Read-only live check: no database imports, writes, or source activation. */
import { listLinks, parseDetail, detailRequestUrl, getSourceConfig } from '../worker/adapters';
import { sourceFetch } from '../worker/http';

async function main() {
  const links = listLinks('psp', await sourceFetch('psp', getSourceConfig('psp').list));
  console.log(JSON.stringify({ source: 'psp', listed: links.length }));
  for (const link of links.slice(0, 10)) {
    const job = parseDetail('psp', await sourceFetch('psp', detailRequestUrl('psp', link.url)), link.url, link.hints);
    console.log(JSON.stringify({ title: job.title, company: job.company, city: job.city, datePosted: job.datePosted, deadline: job.deadline, url: job.url }));
  }
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'PSP check failed');
  process.exitCode = 1;
});
