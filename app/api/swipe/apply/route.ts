import { after } from 'next/server';
import { notifyApplication } from '@/lib/server/notification-jobs';
import { apiError, ApiError, checkOrigin } from '@/lib/server/auth';
import { clientKey, rateLimit } from '@/lib/server/rate-limit';
import {
  readSwipeForm,
  sendSwipeApplication,
  swipeApplyEnabled,
} from '@/lib/server/swipe-apply';
import { cachedSiteFeatures } from '@/lib/server/site-features';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* One CV, one vacancy: the deck calls this when its held send runs out. */
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    if (!(await cachedSiteFeatures()).swipe)
      throw new ApiError('Swipe დროებით გამორთულია', 503);
    if (!swipeApplyEnabled())
      throw new ApiError('გაგზავნა ამჟამად მიუწვდომელია', 503);
    const client = clientKey(request);
    const rate = rateLimit(`swipe:apply:${client}`, {
      limit: 6,
      windowMs: 60000,
    });
    if (!rate.allowed) throw new ApiError('სცადე მოგვიანებით', 429);
    const form = await readSwipeForm(request);
    const sent = await sendSwipeApplication(form, client);
    after(() => notifyApplication({ jobId: form.job }));
    return Response.json(
      { ok: true, to: sent.to },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (e) {
    return apiError(e);
  }
}
