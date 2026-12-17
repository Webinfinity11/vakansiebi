import { apiError } from '@/lib/server/auth';
import { requireCallActor } from '@/lib/server/call-auth';
import { loadPastEmployers } from '@/lib/server/call-center';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const actor = await requireCallActor();
    const params = new URL(req.url).searchParams;
    return Response.json(
      await loadPastEmployers(actor, {
        q: params.get('q') ?? '',
        channel: params.get('channel') ?? 'all',
        source: params.get('source') ?? '',
        page: Number(params.get('page')) || 0,
      }),
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    const response = apiError(e);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
}
