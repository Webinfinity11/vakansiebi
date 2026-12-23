import {
  ApiError,
  apiError,
  checkOrigin,
  readBody,
  requireAdmin,
} from '@/lib/server/auth';
import { adminCallActor } from '@/lib/server/call-auth';
import {
  adminReassignLead,
  createCallOperator,
  loadAdminCallsOverview,
  resetCallOperatorPassword,
  saveCallLeadWork,
  updateCallOperator,
  updateCallQueueSettings,
} from '@/lib/server/call-center';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireAdmin();
    const overview = await loadAdminCallsOverview({ summaryOnly: true });
    // The first screen needs only the figures; the companies follow separately.
    const summary = new URL(req.url).searchParams.get('view') === 'summary';
    const leads = summary
      ? []
      : overview.leads.map((lead) => ({ ...lead, vacancySearchText: '' }));
    return Response.json({ ...overview, leads }, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (e) {
    const response = apiError(e);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
}

export async function POST(req: Request) {
  try {
    await requireAdmin();
    checkOrigin(req);
    const data = await readBody(req);
    let result;
    switch (data?.action) {
      case 'create-operator':
        result = await createCallOperator(data);
        break;
      case 'update-operator':
        result = { operator: await updateCallOperator(data) };
        break;
      case 'reset-password':
        result = await resetCallOperatorPassword(data);
        break;
      case 'reassign-lead':
        result = { lead: await adminReassignLead(data) };
        break;
      case 'update-lead':
        result = {
          lead: await saveCallLeadWork(
            adminCallActor,
            String(data.employerKey || ''),
            data,
          ),
        };
        break;
      case 'update-settings':
        result = { settings: await updateCallQueueSettings(data) };
        break;
      default:
        throw new ApiError('უცნობი მოქმედება.', 400);
    }
    return Response.json(result, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (e) {
    const response = apiError(e);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
}
