import assert from 'node:assert/strict';
import test from 'node:test';
import type { PoolClient } from 'pg';
import { invoicePayerSchema } from '../lib/invoice-payer';
import { updateInvoicePayerInTx } from '../lib/server/invoice-payer';

const payload = {
  invoiceId: '22222222-2222-4222-8222-222222222222',
  expectedRevision: '42',
  payerName: '  სატესტო კომპანია  ',
  payerTaxId: '123456789',
};
function client(revision: string | null) {
  const calls: { sql: string; values: unknown[] }[] = [];
  const c = {
    async query(sql: string, values: unknown[] = []) {
      calls.push({ sql, values });
      if (sql.startsWith('SELECT'))
        return {
          rows: revision
            ? [
                {
                  id: payload.invoiceId,
                  payer_name: 'ძველი',
                  payer_tax_id: '',
                  revision,
                },
              ]
            : [],
        };
      return {
        rows: [
          {
            id: payload.invoiceId,
            payer_name: values[1],
            payer_tax_id: values[2],
            revision: '43',
          },
        ],
      };
    },
  } as unknown as PoolClient;
  return { c, calls };
}
void test('payer validation trims input, allows clearing tax ID, rejects invalid or unrelated fields', () => {
  assert.equal(invoicePayerSchema.parse(payload).payerName, 'სატესტო კომპანია');
  assert.equal(
    invoicePayerSchema.parse({ ...payload, payerTaxId: '' }).payerTaxId,
    '',
  );
  for (const patch of [
    { payerName: ' ' },
    { payerName: 'a'.repeat(201) },
    { payerTaxId: 'abc' },
    { expectedRevision: '' },
    { invoiceId: 'bad' },
    { amountGel: 1 },
    { status: 'paid' },
  ]) {
    assert.equal(
      invoicePayerSchema.safeParse({ ...payload, ...patch }).success,
      false,
    );
  }
});
void test('payer edit locks the row, updates only payer fields and records an audit without creating invoices or email', async () => {
  const { c, calls } = client('42');
  const result = await updateInvoicePayerInTx(c, payload);
  assert.equal(result.invoice.payer_name, 'სატესტო კომპანია');
  assert.match(calls[0].sql, /FOR UPDATE$/);
  assert.equal(
    calls[1].sql,
    'UPDATE job_invoices SET payer_name=$2, payer_tax_id=$3 WHERE id=$1 RETURNING id, payer_name, payer_tax_id, xmin::text AS revision',
  );
  assert.equal(calls.length, 3);
  assert.match(calls[2].sql, /invoice.payer.updated/);
  assert.equal(
    calls[2].values[0] &&
      (calls[2].values[0] as { payer_name: string }).payer_name,
    'ძველი',
  );
});
void test('stale or missing invoice refuses mutation; malformed payload never queries the DB', async () => {
  for (const [revision, status] of [
    ['43', 409],
    [null, 404],
  ] as const) {
    const { c, calls } = client(revision);
    await assert.rejects(
      updateInvoicePayerInTx(c, payload),
      (e: unknown) => (e as { status: number }).status === status,
    );
    assert.equal(calls.length, 1);
  }
  const { c, calls } = client('42');
  await assert.rejects(
    updateInvoicePayerInTx(c, { ...payload, token: 'replacement' }),
  );
  assert.equal(calls.length, 0);
});
