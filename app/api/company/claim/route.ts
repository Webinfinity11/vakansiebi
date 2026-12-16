import { apiError, checkOrigin, readBody } from '@/lib/server/auth';
import { clientKey } from '@/lib/server/rate-limit';
import { setCompanySession } from '@/lib/server/company-auth';
import { claimVacancy } from '@/lib/server/vacancy-claims';

export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  try {
    checkOrigin(req);
    const { session } = await claimVacancy(await readBody(req), clientKey(req));
    if (session) await setCompanySession(session);
    return Response.json({ signedIn: !!session }, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (e) {
    return apiError(e);
  }
}
