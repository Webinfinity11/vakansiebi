import { ApiError, apiError, checkOrigin, readBody } from '@/lib/server/auth';
import { requireCallActor } from '@/lib/server/call-auth';
import {
  claimCallLead,
  claimNextCallLead,
  getCallLeadDetail,
  loadCallQueue,
  releaseCallLead,
  saveCallLeadWork,
} from '@/lib/server/call-center';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const actor = await requireCallActor();
    const key = new URL(req.url).searchParams.get('key');
    return Response.json(
      key
        ? { lead: await getCallLeadDetail(actor, key) }
        : await loadCallQueue(actor, { summaryOnly: true }),
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    const response = apiError(e);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
}

export async function POST(req: Request) {
  try {
    checkOrigin(req);
    const actor = await requireCallActor();
    const data = await readBody(req);
    if (data?.action === 'claim-next') {
      const lead = await claimNextCallLead(actor, data);
      return Response.json({ lead }, { headers: { 'Cache-Control': 'private, no-store' } });
    }
    const employerKey =
      typeof data?.employerKey === 'string' ? data.employerKey : '';
    if (!employerKey)
      throw new ApiError('კომპანიის იდენტიფიკატორი აუცილებელია.', 400);
    let lead;
    switch (data.action) {
      case 'claim':
        lead = await claimCallLead(actor, employerKey, data);
        break;
      case 'release':
        lead = await releaseCallLead(
          actor,
          employerKey,
          Number(data.expectedVersion),
        );
        break;
      case 'save':
        lead = await saveCallLeadWork(actor, employerKey, data);
        break;
      default:
        throw new ApiError('უცნობი მოქმედება.', 400);
    }
    return Response.json(
      { lead },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    const response = apiError(e);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
}
