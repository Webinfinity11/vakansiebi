import { createHash } from 'node:crypto';
import { after } from 'next/server';
import { readRemovalToken } from '@/lib/employer-opt-out';
import { apiError, ApiError, checkOrigin } from '@/lib/server/auth';
import {
  companyNamesForClaim,
  deliverRemovalConfirmations,
  recordRemovalRequest,
} from '@/lib/server/removal-requests';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Opening the header link (or a link scanner) only shows the confirmation page.
export function GET(request: Request) {
  const token = new URL(request.url).searchParams.get('token') || '';
  return new Response(null, {
    status: 303,
    headers: {
      Location: `/employer-removal?token=${encodeURIComponent(token)}`,
      'Cache-Control': 'private, no-store',
    },
  });
}

export async function POST(request: Request) {
  try {
    if (Number(request.headers.get('content-length')) > 5000)
      throw new ApiError('Request too large', 413);
    const form = await request.formData().catch(() => {
      throw new ApiError('არასწორი მოთხოვნა', 400);
    });
    // RFC 8058: the mail client's one-click POST carries no Origin; the signed
    // token in the URL authorises it. Only this exact form skips checkOrigin.
    const oneClick = form.get('List-Unsubscribe') === 'One-Click';
    if (!oneClick) checkOrigin(request);
    const value = oneClick
      ? new URL(request.url).searchParams.get('token')
      : form.get('token');
    const token = typeof value === 'string' ? value : '';
    const claim = readRemovalToken(token);
    if (!claim) throw new ApiError('ბმული არ მოქმედებს', 400);
    const companyNames = await companyNamesForClaim(claim);
    if (!companyNames.length)
      throw new ApiError(
        'ვაკანსია ვეღარ მოიძებნა — მოგვწერეთ hr@jobx.ge-ზე',
        404,
      );
    const result = await recordRemovalRequest({
      sourceId: `link:${createHash('sha256').update(token).digest('hex')}`,
      sender: claim.email,
      source: 'link',
      text: oneClick
        ? 'დამსაქმებელმა ფოსტის „Unsubscribe“ ღილაკით მოითხოვა ამოღება'
        : 'დამსაქმებელმა ამოღება ხელმოწერილი ბმულით დაადასტურა',
      authenticated: true,
      companyNames,
    });
    // Without a mail key there is nothing to send (local runs and tests).
    if (process.env.RESEND_API_KEY || process.env.RESEND_REMOVALS_API_KEY)
      after(() =>
        deliverRemovalConfirmations(result.id)
          .then(() => {})
          .catch(() => console.error('Removal confirmation deferred')),
      );
    if (oneClick)
      return Response.json(
        { ok: true },
        { headers: { 'Cache-Control': 'no-store' } },
      );
    return new Response(null, {
      status: 303,
      headers: {
        Location: `/employer-removal?token=${encodeURIComponent(token)}&done=1`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    return apiError(error);
  }
}
