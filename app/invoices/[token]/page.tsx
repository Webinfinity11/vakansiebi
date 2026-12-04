import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { getInvoice } from '@/lib/server/billing';
import {
  invoiceContact,
  invoiceNumber,
  invoiceStatuses,
  invoiceServiceLabel,
} from '@/lib/billing';
import { InvoiceActions } from './print-actions';
import '../../invoices.css';
import '../../invoices-print.css';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'ინვოისი — JOBX',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};
export default async function InvoicePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const invoice = await getInvoice(token);
  if (!invoice) notFound();
  const number = invoiceNumber(invoice.number);
  const service = invoiceServiceLabel(invoice);
  return (
    <main className="invoice-page">
      <div className="invoice-toolbar">
        <Link href="/">
          <ChevronLeft aria-hidden="true" />
          JOBX-ზე დაბრუნება
        </Link>
        <InvoiceActions />
      </div>
      <article className="invoice-paper">
        {process.env.NODE_ENV === 'development' && (
          <p className="invoice-test-notice">
            სატესტო ინვოისი. თანხის გადასარიცხად არ გამოიყენო.
          </p>
        )}
        <header className="invoice-heading">
          <Image src="/brand/jobx.png" alt="JOBX" width={120} height={40} />
          <div>
            <h1>ინვოისი</h1>
            <p>{number}</p>
          </div>
        </header>
        <div className="invoice-meta">
          <span>
            თარიღი:{' '}
            {new Date(invoice.created_at).toLocaleDateString('ka-GE', {
              timeZone: 'Asia/Tbilisi',
            })}
          </span>
          <strong
            className={`ds-badge invoice-status invoice-status-${invoice.status}`}
          >
            {invoiceStatuses[invoice.status as keyof typeof invoiceStatuses]}
          </strong>
        </div>
        <div className="invoice-parties">
          <section>
            <h2>მიმღები</h2>
            <p><strong>{invoice.payee_name}</strong></p>
            {invoice.payee_tax_id && <p>პ/ნ · ს/კ: {invoice.payee_tax_id}</p>}
            <p>{invoice.bank_name}</p>
            <p className="invoice-iban">{invoice.iban}</p>
          </section>
          <section>
            <h2>გადამხდელი</h2>
            <p><strong>{invoice.payer_name}</strong></p>
            {invoice.payer_tax_id && <p>ს/კ: {invoice.payer_tax_id}</p>}
            <h2>ვაკანსია / მომსახურება</h2>
            <p>{invoice.vacancy_title}</p>
          </section>
        </div>
        <table>
          <thead>
            <tr>
              <th>მომსახურება</th>
              <th>პერიოდი</th>
              <th>ღირებულება</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{service} JOBX-ზე</td>
              <td>{invoice.service_days} დღე</td>
              <td>{invoice.amount_gel} ₾</td>
            </tr>
          </tbody>
        </table>
        <p className="invoice-total">
          <span>
            {invoice.status === 'pending'
              ? 'სულ გადასახდელი'
              : 'ინვოისის თანხა'}
          </span>
          <strong>{invoice.amount_gel} ₾</strong>
        </p>
        {invoice.status === 'pending' && (
          <section className="invoice-payment">
            <h2>საბანკო გადარიცხვა</h2>
            <p>
              გადარიცხვის დანიშნულებაში მიუთითეთ: <strong>{number}</strong>
            </p>
            <p>
              {invoice.renewal_for_expires_at
                ? `თუ ვადა ჯერ არ დასრულებულა, ახალი ${invoice.service_days} დღე მიმდინარე ვადის დასრულებიდან დაითვლება; სხვა შემთხვევაში — ჩარიცხვის დადასტურებიდან.`
                : invoice.job_id
                  ? `განთავსება გააქტიურდება განცხადებისა და ჩარიცხვის დადასტურების შემდეგ. ${invoice.service_days} დღის ათვლა დაიწყება გააქტიურებიდან.`
                  : `მომსახურება გააქტიურდება ჩარიცხვის დადასტურების შემდეგ (${invoice.service_days} დღე).`}
            </p>
          </section>
        )}
        {invoice.status === 'paid' && (
          <p className="invoice-payment">
            {invoice.activated_at
              ? `${service} გააქტიურებულია.`
              : invoice.job_id
                ? 'გადახდა დადასტურებულია. განცხადება ელოდება გამოქვეყნებას.'
                : 'გადახდა დადასტურებულია.'}
          </p>
        )}
        {invoice.status === 'cancelled' && (
          <p className="invoice-payment">
            ინვოისი გაუქმებულია. თანხა არ გადარიცხოთ.
          </p>
        )}
        {invoice.status === 'refund_required' && (
          <p className="invoice-payment">
            განთავსება არ გააქტიურებულა. თანხის დაბრუნებას ადმინისტრატორი
            დაამუშავებს.
          </p>
        )}
        {invoice.status === 'refunded' && (
          <p className="invoice-payment">თანხის დაბრუნება დადასტურებულია.</p>
        )}
        <footer>
          <p>ინვოისთან ან გადახდასთან დაკავშირებით დაგვიკავშირდით:</p>
          <p>
            <a href={`mailto:${invoiceContact.email}`}>{invoiceContact.email}</a>
            {' · '}
            <a href={`tel:${invoiceContact.telephone}`}>{invoiceContact.phone}</a>
          </p>
          <p>JOBX · jobx.ge</p>
        </footer>
      </article>
    </main>
  );
}
