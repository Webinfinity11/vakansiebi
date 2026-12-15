import { z } from 'zod';
import { after } from 'next/server';
import { db } from '@/lib/server/db';
import {
  approveRemovalRequest,
  deliverRemovalConfirmations,
  queueRemovalNotice,
} from '@/lib/server/removal-requests';
import {
  apiError,
  checkOrigin,
  readBody,
  requireAdmin,
} from '@/lib/server/auth';
import {
  previewEmployerRemoval,
  reactivateEmployerRule,
  updateEmployerRule,
  releaseEmployer,
  removalOverview,
  removedVacancies,
  searchRemovalCompanies,
  searchRemovalVacancies,
  suppressEmployer,
} from '@/lib/server/employer-removals';

export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  try {
    await requireAdmin();
    const params = new URL(request.url).searchParams;
    if (params.has('companies'))
      return Response.json(
        await searchRemovalCompanies(params.get('companies') || ''),
        { headers: { 'Cache-Control': 'private, no-store' } },
      );
    if (params.has('search'))
      return Response.json(
        await searchRemovalVacancies(params.get('search') || ''),
        { headers: { 'Cache-Control': 'private, no-store' } },
      );
    if (params.has('rule'))
      return Response.json(await removedVacancies(params.get('rule') || ''), {
        headers: { 'Cache-Control': 'private, no-store' },
      });
    if (params.get('preview') === '1') {
      return Response.json(
        await previewEmployerRemoval({
          companyNames: params.getAll('companyName'),
          phones: params.getAll('phone'),
          ...(params.get('ruleId') ? { ruleId: params.get('ruleId') } : {}),
          sourceUrls: params.getAll('sourceUrl'),
          ...(params.get('email') ? { email: params.get('email') } : {}),
        }),
        { headers: { 'Cache-Control': 'private, no-store' } },
      );
    }
    return Response.json(await removalOverview(), {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    return apiError(error);
  }
}
export async function POST(request: Request) {
  try {
    await requireAdmin();
    checkOrigin(request);
    const input = await readBody(request);
    const action = z
      .object({ action: z.enum(['preview', 'block', 'update', 'reactivate', 'release', 'approve', 'ignore']) })
      .parse(input);
    let result;
    if (action.action === 'preview') {
      // A selection can carry hundreds of links, more than a query string holds.
      result = await previewEmployerRemoval(input);
    } else if (action.action === 'update') {
      result = await updateEmployerRule(input);
    } else if (action.action === 'block') {
      // Blocking by an address never writes to it; a letter goes out only when asked for.
      const { notify, companyNames } = z
        .object({
          notify: z
            .email()
            .max(254)
            .transform((v) => v.toLowerCase())
            .optional(),
          companyNames: z.array(z.string()).default([]),
        })
        .parse(input);
      const blocked = await suppressEmployer(input);
      if (notify) {
        const notice = await queueRemovalNotice(
          blocked.id,
          notify,
          companyNames,
        );
        if (notice)
          after(() => deliverRemovalConfirmations(notice).then(() => {}));
      }
      result = blocked;
    } else {
      const { id } = z.object({ id: z.uuid() }).parse(input);
      if (action.action === 'release')
        result = await releaseEmployer(
          id,
          z.object({ restore: z.boolean().default(false) }).parse(input)
            .restore,
        );
      else if (action.action === 'reactivate')
        result = await reactivateEmployerRule(id);
      else if (action.action === 'approve') {
        const { companyNames } = z
          .object({
            companyNames: z
              .array(z.string().trim().min(1).max(300))
              .max(20)
              .optional(),
          })
          .parse(input);
        result = await approveRemovalRequest(id, 'admin', { companyNames });
        after(() => deliverRemovalConfirmations(id).then(() => {}));
      } else {
        await db().query(
          "UPDATE employer_removal_requests SET status='ignored',processed_at=now() WHERE id=$1 AND status='review'",
          [id],
        );
        result = { ok: true };
      }
    }
    return Response.json(result, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    return apiError(error);
  }
}
