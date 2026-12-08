import {
  callEmailFiltersSchema,
  callEmailLeadsToCsv,
  tbilisiDateString,
} from '@/lib/call-center';
import {
  ApiError,
  apiError,
  checkOrigin,
  readBody,
  requireAdmin,
} from '@/lib/server/auth';
import { adminCallActor } from '@/lib/server/call-auth';
import {
  loadCallEmails,
  markCallEmailOutreach,
} from '@/lib/server/call-center';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireAdmin();
    const actor = adminCallActor;
    const params = new URL(req.url).searchParams;
    const filters = callEmailFiltersSchema.parse(Object.fromEntries(params));
    const result = await loadCallEmails(actor, filters);
    if (params.get('format') === 'csv') {
      return new Response(callEmailLeadsToCsv(result.rows), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="jobx-calls-emails-${result.segment}-${tbilisiDateString()}.csv"`,
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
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

export async function POST(req: Request) {
  try {
    checkOrigin(req);
    await requireAdmin();
    const actor = adminCallActor;
    const data = await readBody(req);
    if (data?.action !== 'mark-sent' && data?.action !== 'unmark-sent')
      throw new ApiError('უცნობი მოქმედება.', 400);
    const result = await markCallEmailOutreach(actor, {
      ...data,
      sent: data.action === 'mark-sent',
    });
    return Response.json(result, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (e) {
    const response = apiError(e);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
}
