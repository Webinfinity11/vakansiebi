import type { PoolClient } from 'pg';
import { ApiError } from './auth';
import { db } from './db';
import { blockCandidates, blockValue, senderBlocks } from '../submission-block';

type Client = Pick<PoolClient, 'query'>;

/** Says so plainly: a company blocked by mistake must know whom to write to. */
export async function assertSenderAllowed(c: Client, emails: (string | null | undefined)[]) {
  const values = blockCandidates(emails);
  if (!values.length) return;
  if ((await c.query('SELECT 1 FROM submission_blocks WHERE value=ANY($1::text[]) LIMIT 1', [values])).rowCount)
    throw new ApiError(
      'ამ ელფოსტიდან ვაკანსიის დამატება შეზღუდულია. თუ ფიქრობთ, რომ ეს შეცდომაა, მოგვწერეთ: hr@jobx.ge',
      403,
    );
}

async function save(c: Client, values: string[], company = '') {
  await c.query(
    `INSERT INTO submission_blocks(value,company) SELECT unnest($1::text[]),$2
     ON CONFLICT(value) DO NOTHING`,
    [values, company.slice(0, 160)],
  );
}

/** Runs inside the rejection's transaction: the refusal and the block stand or fall together. */
export async function blockSubmissionSender(c: Client, jobId: string) {
  const row = (
    await c.query(
      `SELECT s.notification_email AS email,j.draft->>'company' AS company
       FROM job_submissions s JOIN jobs j ON j.id=s.job_id WHERE s.job_id=$1`,
      [jobId],
    )
  ).rows[0];
  const values = senderBlocks(row?.email ?? '');
  if (!values.length) throw new ApiError('გამომგზავნის ელფოსტა მითითებული არ არის, ამიტომ ვერ დაიბლოკება.');
  await save(c, values, row.company ?? '');
  return values;
}

export async function submissionBlocks() {
  return (
    await db().query<{ value: string; company: string; createdAt: string }>(
      'SELECT value,company,created_at AS "createdAt" FROM submission_blocks ORDER BY created_at DESC,value LIMIT 500',
    )
  ).rows;
}

export async function addSubmissionBlock(input: string) {
  const value = blockValue(input);
  if (!value)
    throw new ApiError('ჩაწერეთ ელფოსტა ან კომპანიის დომენი. gmail.com და მსგავსი საერთო დომენი მთლიანად ვერ დაიბლოკება.');
  await save(db(), [value]);
  return { value };
}

export async function removeSubmissionBlock(value: string) {
  await db().query('DELETE FROM submission_blocks WHERE value=$1', [value.trim().toLowerCase()]);
  return { value };
}
