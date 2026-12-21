import { cachedSiteFeatures } from '@/lib/server/site-features';
export const dynamic = 'force-dynamic';
/* What the public pages may offer; read once per visit. */
export async function GET() {
  try {
    return Response.json(await cachedSiteFeatures(), {
      headers: {
        'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=60',
      },
    });
  } catch {
    // A failure keeps optional features hidden, never breaks the page.
    return Response.json(
      { swipe: false },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
