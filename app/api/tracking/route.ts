import { publicTracking } from '@/lib/tracking';
import { cachedTrackingSettings } from '@/lib/server/tracking';
export const dynamic = 'force-dynamic';
export async function GET() {
  try {
    const { settings } = await cachedTrackingSettings();
    return Response.json(publicTracking(settings), {
      headers: {
        'Cache-Control':
          'public, max-age=60, s-maxage=300, stale-while-revalidate=600',
      },
    });
  } catch {
    // A configuration failure must not break pages or re-enable disabled tags.
    return Response.json(
      { error: 'Tracking unavailable' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
