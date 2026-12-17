import { apiError, checkOrigin, readBody } from '@/lib/server/auth';
import { clientKey } from '@/lib/server/rate-limit';
import { requireCompanyPortal } from '@/lib/server/company-auth';
import { requestCompanyReset } from '@/lib/server/company-setup';

export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  try {
    checkOrigin(req);
    requireCompanyPortal();
    await requestCompanyReset(await readBody(req), clientKey(req));
    return Response.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    return apiError(e);
  }
}
