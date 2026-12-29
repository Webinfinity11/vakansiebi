import { z } from 'zod';
import { apiError, checkOrigin, readBody, requireAdmin } from '@/lib/server/auth';
import { addSubmissionBlock, removeSubmissionBlock, submissionBlocks } from '@/lib/server/submission-blocks';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };

export async function GET() {
  try {
    await requireAdmin();
    return Response.json({ blocks: await submissionBlocks() }, { headers });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    await requireAdmin();
    checkOrigin(request);
    const { action, value } = z
      .object({ action: z.enum(['add', 'remove']), value: z.string().max(254) })
      .parse(await readBody(request));
    return Response.json(
      await (action === 'add' ? addSubmissionBlock(value) : removeSubmissionBlock(value)),
      { headers },
    );
  } catch (error) {
    return apiError(error);
  }
}
