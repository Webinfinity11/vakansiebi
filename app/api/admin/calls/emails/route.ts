import { callEmailLeadsToCsv, tbilisiDateString } from '@/lib/call-center';
import { apiError, requireAdmin } from '@/lib/server/auth';
import { loadAdminCallEmails } from '@/lib/server/call-center';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    await requireAdmin();
    const params = new URL(req.url).searchParams;
    const result = await loadAdminCallEmails(params.get('segment'));
    if (params.get('format') === 'csv') {
      const csv = callEmailLeadsToCsv(result.rows);
      const filename = `jobx-calls-emails-${result.segment}-${tbilisiDateString()}.csv`;
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    return Response.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    const response = apiError(e);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
}
