import {
  apiError,
  checkOrigin,
  readBody,
  requireAdmin,
} from '@/lib/server/auth';
import { deliverInvoiceEmailsAfterResponse } from '@/lib/server/invoice-email-after';
import { clearPublicJobsCache } from '@/lib/server/jobs';
import {
  createManualInvoice,
  handleBillingInvoiceAction,
  searchJobsForInvoice,
} from '@/lib/server/manual-billing';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(req: Request) {
  try {
    await requireAdmin();
    const q = new URL(req.url).searchParams.get('q') || '';
    const jobs = await searchJobsForInvoice(q);
    return Response.json({ jobs }, { headers });
  } catch (e) {
    return apiError(e);
  }
}

export async function POST(req: Request) {
  try {
    await requireAdmin();
    checkOrigin(req);
    const result = await createManualInvoice(await readBody(req));
    if (result.emailQueued) deliverInvoiceEmailsAfterResponse();
    return Response.json(result, { status: 201, headers });
  } catch (e) {
    return apiError(e);
  }
}

export async function PATCH(req: Request) {
  try {
    await requireAdmin();
    checkOrigin(req);
    const result = await handleBillingInvoiceAction(await readBody(req));
    if (result.activated) clearPublicJobsCache();
    return Response.json(result, { headers });
  } catch (e) {
    return apiError(e);
  }
}
