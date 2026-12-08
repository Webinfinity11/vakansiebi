import {
  apiError,
  checkOrigin,
  readBody,
  requireAdmin,
} from '@/lib/server/auth';
import { updateInvoicePayer } from '@/lib/server/invoice-payer';

export async function PATCH(req: Request) {
  try {
    await requireAdmin();
    checkOrigin(req);
    const result = await updateInvoicePayer(await readBody(req));
    return Response.json(result, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    return apiError(error);
  }
}
