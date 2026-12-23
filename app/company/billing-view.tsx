'use client';
import './billing.css';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  invoiceContact,
  invoiceNumber,
  invoiceServiceLabel,
  invoiceStatuses,
  type JobInvoice,
} from '@/lib/billing';
import { companyRequest, formatDate } from './company-api';

type Billing = {
  invoices: JobInvoice[];
  settings: { payee_name: string; bank_name: string; iban: string } | null;
};
export function BillingView() {
  const [data, setData] = useState<Billing | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      setData(await companyRequest('billing'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ინვოისები ვერ ჩაიტვირთა.');
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  // One blue button on the page: the newest invoice still to be paid.
  const firstDue = data?.invoices.find((invoice) => invoice.status === 'pending');
  return (
    <>
      <header className="cp-head">
        <div className="cp-head-title">
          <h1>გადახდები</h1>
        </div>
        <button
          type="button"
          className="cp-btn cp-btn--ghost"
          disabled={busy}
          onClick={() => void load()}
        >
          განახლება
        </button>
      </header>
      {error && (
        <p className="cp-alert" role="alert">
          {error}
        </p>
      )}
      {busy && !data && <p role="status">იტვირთება…</p>}
      {data && (
        <>
          <section className="cb" aria-label="ინვოისები">
            {!data.invoices.length && <div className="cp-billing-empty"><p>ინვოისი ჯერ არ გაქვთ.</p><a className="cp-btn cp-btn--ghost" href="/company">ვაკანსიების სია</a></div>}
            <ul>
              {data.invoices.map((invoice) => (
                <li key={invoice.id}>
                  <div>
                    <strong>{invoice.vacancy_title}</strong>
                    <p>№{invoiceNumber(invoice.number)} · {formatDate(invoice.created_at)} · {invoiceServiceLabel(invoice)}, {invoice.service_days} დღე</p>
                  </div>
                  <div className="cb-sum">
                    <b>{invoice.amount_gel} ₾</b>
                    <span>{invoice.status === 'pending'
                      ? invoice.renewal_for_expires_at ? 'გასაგრძელებლად გადასახდელია' : 'გადასახდელია'
                      : invoice.status === 'paid' && !invoice.activated_at
                        ? 'გადახდილია, განთავსება მოწმდება'
                        : invoiceStatuses[invoice.status]}</span>
                  </div>
                  <div className="cb-acts">
                    {invoice.status === 'pending' && <Link className={`cp-btn ${invoice.id === firstDue?.id ? 'cp-btn--primary' : 'cp-btn--ghost'}`} href={`/company/jobs/${invoice.job_id}/promote`}>გადახდის მონაცემები</Link>}
                    <a className="cp-btn cp-btn--ghost" href={`/invoices/${invoice.token}`} target="_blank" rel="noreferrer" title="ინვოისის ნახვა და PDF-ის შენახვა">ინვოისი</a>
                  </div>
                </li>
              ))}
            </ul>
          </section>
          <section className="cp-settings">
            <div className="cp-settings-row">
              <div className="cp-settings-label">
                <h2>რეკვიზიტები</h2>
                <p>
                  გადარიცხვისას გამოიყენეთ კონკრეტულ ინვოისზე მითითებული
                  რეკვიზიტები და დანიშნულებაში ჩაწერეთ ინვოისის ნომერი.
                </p>
              </div>
              <div className="cp-fields">
                {data.settings ? (
                  <dl className="cp-facts">
                    <div>
                      <dt>მიმღები</dt>
                      <dd>{data.settings.payee_name}</dd>
                    </div>
                    <div>
                      <dt>ბანკი</dt>
                      <dd>{data.settings.bank_name}</dd>
                    </div>
                    <div>
                      <dt>IBAN</dt>
                      <dd style={{ overflowWrap: 'anywhere' }}>
                        {data.settings.iban}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p>გადახდის რეკვიზიტები ჯერ არ არის დამატებული.</p>
                )}
                <a href={`mailto:${invoiceContact.email}`}>
                  {invoiceContact.email}
                </a>
              </div>
            </div>
          </section>
        </>
      )}
    </>
  );
}
