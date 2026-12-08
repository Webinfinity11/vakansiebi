import { callChangePasswordSchema } from '@/lib/call-center';
import { apiError, checkOrigin, readBody } from '@/lib/server/auth';
import {
  changeCallOperatorPassword,
  requireCallActor,
  setCallSession,
} from '@/lib/server/call-auth';
import { clientKey } from '@/lib/server/rate-limit';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    checkOrigin(req);
    const actor = await requireCallActor({ allowPasswordChange: true });
    const { currentPassword, nextPassword } = callChangePasswordSchema.parse(
      await readBody(req),
    );
    const token = await changeCallOperatorPassword(
      actor,
      currentPassword,
      nextPassword,
      clientKey(req),
    );
    await setCallSession(token);
    return Response.json(
      { ok: true, actor: { ...actor, mustChangePassword: false } },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    const response = apiError(e);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
}
