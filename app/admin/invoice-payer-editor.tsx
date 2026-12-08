'use client';

import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { invoiceNumber, type JobInvoice } from '@/lib/billing';
import { invoicePayerSchema } from '@/lib/invoice-payer';

export type EditableInvoice = JobInvoice & { revision: string };

export function InvoicePayerEditor({
  invoice,
  onSaved,
  onClose,
}: {
  invoice: EditableInvoice;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [payerName, setPayerName] = useState(invoice.payer_name);
  const [payerTaxId, setPayerTaxId] = useState(invoice.payer_tax_id || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    nameInput.current?.focus();
  }, []);

  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = invoicePayerSchema.safeParse({
      invoiceId: invoice.id,
      expectedRevision: invoice.revision,
      payerName,
      payerTaxId,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/admin/billing/invoices/payer', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'შენახვა ვერ მოხერხდა');
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'შენახვა ვერ მოხერხდა');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="records-card ds-card"
      aria-labelledby="invoice-payer-title"
    >
      <header>
        <h2 id="invoice-payer-title">
          ინვოისი {invoiceNumber(invoice.number)} · გადამხდელი
        </h2>
      </header>
      <form className="records-form" onSubmit={save}>
        <div className="records-fields">
          <label>
            გადამხდელის სახელი
            <input
              className="ds-input"
              value={payerName}
              onChange={(e) => setPayerName(e.target.value)}
              required
              minLength={2}
              maxLength={200}
              disabled={busy}
              ref={nameInput}
            />
          </label>
          <label>
            პ/ნ · ს/კ (არასავალდებულო)
            <input
              className="ds-input"
              value={payerTaxId}
              onChange={(e) => setPayerTaxId(e.target.value)}
              maxLength={32}
              disabled={busy}
            />
          </label>
        </div>
        <p className="records-hint">
          ცვლილება აისახება ინვოისის არსებულ ბმულზე და ბეჭდვისას. უკვე
          ჩამოტვირთული PDF თავიდან ჩამოტვირთე.
        </p>
        {error && (
          <p className="records-error" role="alert">
            {error}
          </p>
        )}
        <div className="records-form-actions">
          <button className="ds-btn ds-btn--primary" disabled={busy}>
            {busy ? 'ინახება…' : 'შენახვა'}
          </button>
          <button
            type="button"
            className="ds-btn ds-btn--secondary"
            disabled={busy}
            onClick={onClose}
          >
            გაუქმება
          </button>
        </div>
      </form>
    </section>
  );
}
