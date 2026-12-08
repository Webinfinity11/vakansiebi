import { callLoginSchema } from '@/lib/call-center';
import { apiError, checkOrigin, readBody } from '@/lib/server/auth';
import {
  currentCallActor,
  loginCallOperator,
  logoutCallOperator,
  setCallSession,
} from '@/lib/server/call-auth';
import { clientKey } from '@/lib/server/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return Response.json(
      { actor: await currentCallActor() },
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
    const { username, password } = callLoginSchema.parse(await readBody(req));
    const { token, actor } = await loginCallOperator(
      username,
      password,
      clientKey(req),
    );
    await setCallSession(token);
    return Response.json(
      { actor },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    const response = apiError(e);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
}

export async function DELETE(req: Request) {
  try {
    checkOrigin(req);
    await logoutCallOperator();
    return Response.json(
      { ok: true },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    const response = apiError(e);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
}
