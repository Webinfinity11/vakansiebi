import { z } from 'zod';
import { transaction } from '@/lib/server/db';
import { expireSiteFeatures, siteFeatures } from '@/lib/server/site-features';
import { apiError, checkOrigin, readBody, requireAdmin } from '@/lib/server/auth';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await requireAdmin();
    return Response.json(await siteFeatures(), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (e) {
    return apiError(e);
  }
}

export async function POST(req: Request) {
  try {
    await requireAdmin();
    checkOrigin(req);
    const { swipe } = z.object({ swipe: z.boolean() }).parse(await readBody(req));
    await transaction(async (c) => {
      const before = (
        await c.query('SELECT swipe_enabled FROM site_features WHERE id=true FOR UPDATE')
      ).rows[0];
      await c.query(
        `INSERT INTO site_features(id,swipe_enabled,updated_at) VALUES(true,$1,now())
         ON CONFLICT (id) DO UPDATE SET swipe_enabled=$1,updated_at=now()`,
        [swipe],
      );
      await c.query(
        "INSERT INTO audit_log(action,actor,before_data,after_data) VALUES('site.features.updated','admin',$1,$2)",
        [{ swipe: Boolean(before?.swipe_enabled) }, { swipe }],
      );
    });
    expireSiteFeatures();
    return Response.json(await siteFeatures(), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (e) {
    return apiError(e);
  }
}
