import { billingSettingsSchema } from '@/lib/billing';
import { billingOverview, billingSettings } from '@/lib/server/billing';
import { invoiceEmailEnabled } from '@/lib/server/invoice-email';
import { db, transaction } from '@/lib/server/db';
import {
  apiError,
  requireAdmin,
  checkOrigin,
  readBody,
} from '@/lib/server/auth';
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  try {
    await requireAdmin();
    const page = Math.max(
      1,
      Math.min(
        10000,
        Math.floor(Number(new URL(req.url).searchParams.get('page'))) || 1,
      ),
    );
    const asked = new URL(req.url).searchParams.get('status');
    const status =
      asked === 'pending' || asked === 'refund_required' ? asked : null;
    const invoices = (
      await db().query(
        'SELECT id,job_id,number,token,payer_name,payer_tax_id,vacancy_title,service_description,amount_gel,placement_tier,service_days,status,created_at,activated_at,xmin::text AS revision FROM job_invoices WHERE ($2::text IS NULL OR status=$2) ORDER BY created_at DESC LIMIT 30 OFFSET $1',
        [(page - 1) * 30, status],
      )
    ).rows;
    const total = (
      await db().query(
        'SELECT count(*)::int total FROM job_invoices WHERE ($1::text IS NULL OR status=$1)',
        [status],
      )
    ).rows[0].total;
    return Response.json(
      {
        settings: await billingSettings(),
        emailEnabled: invoiceEmailEnabled(),
        invoices,
        total,
        ...(await billingOverview()),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (e) {
    return apiError(e);
  }
}
export async function POST(req: Request) {
  try {
    await requireAdmin();
    checkOrigin(req);
    const value = billingSettingsSchema.parse(await readBody(req));
    await transaction(async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(917450)');
      const before =
        (
          await c.query(
            'SELECT payee_name,payee_tax_id,bank_name,iban FROM billing_settings WHERE id=true',
          )
        ).rows[0] || null;
      await c.query(
        `INSERT INTO billing_settings(id,payee_name,payee_tax_id,bank_name,iban) VALUES(true,$1,$2,$3,$4)
      ON CONFLICT(id) DO UPDATE SET payee_name=$1,payee_tax_id=$2,bank_name=$3,iban=$4,updated_at=now()`,
        [value.payee_name, value.payee_tax_id || '', value.bank_name, value.iban],
      );
      await c.query(
        "INSERT INTO audit_log(action,actor,before_data,after_data) VALUES('billing.settings.updated','admin',$1,$2)",
        [before, value],
      );
    });
    return Response.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
