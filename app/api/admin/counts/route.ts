import { db } from '@/lib/server/db';
import { apiError, requireAdmin } from '@/lib/server/auth';
import { submissionWaits } from '@/lib/server/submission-queue';
export const dynamic = 'force-dynamic';

/** The menu's waiting counts for sections that do not load the whole catalogue summary. */
export async function GET() {
  try {
    await requireAdmin();
    const { rows } = await db().query(`SELECT
      (SELECT count(*)::int FROM jobs j JOIN job_submissions s ON s.job_id=j.id
        WHERE ${submissionWaits('j')} AND NOT s.is_test) submissions,
      (SELECT count(*)::int FROM jobs j WHERE j.needs_review AND j.status<>'merged'
        AND NOT EXISTS(SELECT 1 FROM job_submissions s WHERE s.job_id=j.id)) vacancies,
      (SELECT count(*)::int FROM job_reports WHERE resolved_at IS NULL) reports,
      (SELECT count(*)::int FROM employer_removal_requests WHERE status='review') removals`);
    return Response.json(rows[0], {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (e) {
    return apiError(e);
  }
}
