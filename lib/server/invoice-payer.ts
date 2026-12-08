import type { PoolClient } from 'pg';
import { invoicePayerSchema } from '../invoice-payer';
import { ApiError } from './auth';
import { transaction } from './db';

export async function updateInvoicePayerInTx(c: PoolClient, raw: unknown) {
  const value = invoicePayerSchema.parse(raw);
  // Lock only the invoice: this operation never reads or mutates its job.
  const before = (
    await c.query(
      'SELECT id, payer_name, payer_tax_id, xmin::text AS revision FROM job_invoices WHERE id=$1 FOR UPDATE',
      [value.invoiceId],
    )
  ).rows[0];
  if (!before) throw new ApiError('ინვოისი ვერ მოიძებნა', 404);
  if (before.revision !== value.expectedRevision) {
    throw new ApiError(
      'ინვოისი უკვე შეიცვალა. გააუქმე რედაქტირება და განაახლე სია.',
      409,
    );
  }
  const invoice = (
    await c.query(
      'UPDATE job_invoices SET payer_name=$2, payer_tax_id=$3 WHERE id=$1 RETURNING id, payer_name, payer_tax_id, xmin::text AS revision',
      [value.invoiceId, value.payerName, value.payerTaxId],
    )
  ).rows[0];
  await c.query(
    "INSERT INTO audit_log(action,actor,before_data,after_data) VALUES('invoice.payer.updated','admin',$1,$2)",
    [before, invoice],
  );
  return { invoice };
}

export function updateInvoicePayer(raw: unknown) {
  return transaction((c) => updateInvoicePayerInTx(c, raw));
}
