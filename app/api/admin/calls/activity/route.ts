import { apiError, requireAdmin } from '@/lib/server/auth';
import { loadCallActivity } from '@/lib/server/call-center';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireAdmin();
    const params = Object.fromEntries(new URL(req.url).searchParams);
    return Response.json(await loadCallActivity(params), {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (e) {
    const response = apiError(e);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
}
