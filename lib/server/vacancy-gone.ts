import { db } from './db';

/* An ended vacancy answers 410 Gone instead of 404, so Google drops the URL
   sooner and spends its crawl on live pages. Most ended vacancies are deleted;
   archived, rejected and past-deadline rows are ended too. Anything uncertain (a database
   error, a slow answer, a preview, a client-side navigation) is left to the
   page, which still answers 404. */
// Same rule as vacancyIdFrom, kept here so Proxy loads no client modules.
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const vacancyIdFrom = (segment: string) =>
  uuid.exec(segment.slice(-36))?.[0]?.toLowerCase() ?? null;
const endedStatuses = new Set(['archived', 'rejected', 'expired']);
const live = new Map<string, number>();
const liveFor = 10 * 60_000;
const liveLimit = 5000;
const answerWithin = 800;

export type VacancyLookup = (id: string) => Promise<string | null>;
/* A published row is ended once the page would hide it by date: its deadline
   has passed (Tbilisi date), or, with no deadline, it was posted more than
   undatedVacancyDays ago — the same rule as the search plan, which is too heavy
   a module to load in Proxy. A test keeps the two numbers equal. */
export const goneAfterUndatedDays = 30;
const lookupStatus: VacancyLookup = async (id) =>
  (
    await db().query(
      `SELECT CASE WHEN status='published' AND (
          CASE WHEN COALESCE(search_deadline,'')='' THEN
            COALESCE(NULLIF(published->>'datePosted',''),to_char(created_at AT TIME ZONE 'Asia/Tbilisi','YYYY-MM-DD'))
              <to_char((now() AT TIME ZONE 'Asia/Tbilisi')::date-$2::int,'YYYY-MM-DD')
          ELSE search_deadline<to_char(now() AT TIME ZONE 'Asia/Tbilisi','YYYY-MM-DD') END)
        THEN 'expired' ELSE status END AS status
        FROM jobs WHERE id=$1::uuid`,
      [id, goneAfterUndatedDays],
    )
  ).rows[0]?.status ?? null;

export async function vacancyGone(
  request: Request,
  lookup: VacancyLookup = lookupStatus,
  now = Date.now(),
): Promise<boolean> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  const url = new URL(request.url);
  const match = /^\/vacancies\/([^/]+)$/.exec(url.pathname);
  if (!match || url.searchParams.has('preview')) return false;
  if (request.headers.get('rsc') || request.headers.get('next-router-prefetch'))
    return false;
  let segment: string;
  try {
    segment = decodeURIComponent(match[1]);
  } catch {
    return false;
  }
  const id = vacancyIdFrom(segment);
  if (!id) return false;
  if ((live.get(id) ?? 0) > now) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const status = await Promise.race([
      lookup(id),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), answerWithin);
      }),
    ]);
    if (status === undefined) return false;
    if (status === null || endedStatuses.has(status)) return true;
    if (live.size >= liveLimit) live.clear();
    live.set(id, now + liveFor);
    return false;
  } catch {
    return false;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const page = `<!DOCTYPE html>
<html lang="ka">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>ვაკანსია აღარ არის ხელმისაწვდომი – JOBX</title>
<style>
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#f8fafc;color:#0f172a}
main{max-width:640px;margin:0 auto;padding:72px 20px;text-align:center}
.brand{display:inline-block;margin-bottom:40px;font-weight:800;font-size:22px;color:#1d4ed8;text-decoration:none}
h1{margin:0 0 12px;font-size:26px;line-height:1.35}
p{margin:0 0 28px;line-height:1.7;color:#475569}
.actions{display:flex;flex-wrap:wrap;gap:12px;justify-content:center}
.actions a{padding:12px 20px;border-radius:10px;font-weight:600;text-decoration:none}
.primary{background:#1d4ed8;color:#fff}
.secondary{border:1px solid #cbd5e1;color:#0f172a;background:#fff}
</style>
</head>
<body>
<main>
<a class="brand" href="/">JOBX</a>
<h1>ვაკანსია აღარ არის ხელმისაწვდომი</h1>
<p>შესაძლოა, ვადა ამოიწურა ან განცხადება მოიხსნა.</p>
<div class="actions">
<a class="primary" href="/">სხვა ვაკანსიების ნახვა</a>
<a class="secondary" href="/companies">კომპანიები</a>
</div>
</main>
</body>
</html>`;

export function vacancyGoneResponse(method: string) {
  return new Response(method === 'HEAD' ? null : page, {
    status: 410,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'X-Robots-Tag': 'noindex',
    },
  });
}
