'use client';

import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { Check, Copy, ExternalLink, Search, X } from 'lucide-react';
import {
  invoiceNumber,
  invoiceServiceLabel,
  premiumDays,
  premiumPriceGEL,
  vipDays,
  vipPriceGEL,
  type CompanyInvoiceDetails,
} from '@/lib/billing';
import { placementLabels } from '@/lib/placement';
import type { InvoiceJobOption } from '@/lib/server/manual-billing';
import { SelectField } from '../select-field';

type CreatedResult = {
  invoice: CompanyInvoiceDetails;
  emailQueued: boolean;
};

type Mode = 'standalone' | 'job';
type PricePreset = 'premium' | 'vip' | 'custom';

export function ManualInvoiceForm({
  emailEnabled,
  onCreated,
  onClose,
}: {
  emailEnabled: boolean;
  onCreated: () => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<Mode>('standalone');

  // Job search state (mode === 'job')
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<InvoiceJobOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [selected, setSelected] = useState<InvoiceJobOption | null>(null);

  // Invoice fields
  const [preset, setPreset] = useState<PricePreset>('premium');
  const [payerName, setPayerName] = useState('');
  const [payerTaxId, setPayerTaxId] = useState('');
  const [vacancyTitle, setVacancyTitle] = useState('');
  const [customAmount, setCustomAmount] = useState(String(premiumPriceGEL));
  const [customDays, setCustomDays] = useState(String(premiumDays));
  const [serviceDescription, setServiceDescription] = useState('');
  const [billingEmail, setBillingEmail] = useState('');
  const [sendEmail, setSendEmail] = useState(false);

  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<CreatedResult | null>(null);
  const [createdService, setCreatedService] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (mode !== 'job') return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearching(true);
      setSearchError('');
      void fetch(
        `/api/admin/billing/invoices?q=${encodeURIComponent(query.trim())}`,
        { signal: controller.signal, cache: 'no-store' },
      )
        .then(async (r) => {
          const d = await r.json();
          if (!r.ok) throw Error(d.error || 'ვაკანსიები ვერ მოიძებნა');
          setResults(d.jobs || []);
        })
        .catch((e) => {
          if (!controller.signal.aborted) {
            setSearchError(
              e instanceof Error ? e.message : 'ძიება ვერ მოხერხდა',
            );
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [mode, query]);

  function pickJob(job: InvoiceJobOption) {
    setSelected(job);
    setPayerName(job.company);
    setVacancyTitle(job.title);
    setBillingEmail(job.suggestedEmail);
    setSendEmail(emailEnabled && Boolean(job.suggestedEmail));
    setError('');
    setCreated(null);
  }

  function switchMode(next: Mode) {
    setMode(next);
    setError('');
    setCreated(null);
    if (next === 'job' && preset === 'custom') {
      setPreset('premium');
    }
  }

  const effectiveAmount =
    preset === 'vip'
      ? vipPriceGEL
      : preset === 'premium'
        ? premiumPriceGEL
        : Math.max(1, Math.floor(Number(customAmount)) || 0);

  const effectiveDays =
    preset === 'vip'
      ? vipDays
      : preset === 'premium'
        ? premiumDays
        : Math.max(1, Math.floor(Number(customDays)) || 30);

  const blockedReason =
    mode === 'job' && selected?.pendingInvoiceNumber
      ? `ამ ვაკანსიაზე უკვე არის გადასახდელი ინვოისი #${invoiceNumber(selected.pendingInvoiceNumber)}.`
      : mode === 'job' && selected?.placementActive
        ? `ამ ვაკანსიაზე ${placementLabels[selected.placementTier]} უკვე აქტიურია.`
        : '';

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === 'job' && !selected) {
      setError('ჯერ აირჩიე ვაკანსია სიიდან');
      return;
    }
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    setCreated(null);
    try {
      const payload =
        mode === 'standalone'
          ? {
              mode: 'standalone' as const,
              placement: preset === 'vip' ? ('vip' as const) : ('premium' as const),
              payerName: payerName.trim(),
              payerTaxId: payerTaxId.trim(),
              vacancyTitle: vacancyTitle.trim(),
              amountGel: effectiveAmount,
              serviceDays: effectiveDays,
              serviceDescription:
                preset === 'custom' ? serviceDescription.trim() : '',
              billingEmail: billingEmail.trim(),
              sendEmail: emailEnabled && sendEmail,
            }
          : {
              mode: 'job' as const,
              jobId: selected!.id,
              placement: preset === 'vip' ? ('vip' as const) : ('premium' as const),
              payerName: payerName.trim(),
              payerTaxId: payerTaxId.trim(),
              vacancyTitle: vacancyTitle.trim(),
              billingEmail: billingEmail.trim(),
              sendEmail: emailEnabled && sendEmail,
            };

      const r = await fetch('/api/admin/billing/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'ინვოისის შექმნა ვერ მოხერხდა');
      setCreated(d as CreatedResult);
      setCreatedService(
        invoiceServiceLabel({
          placement_tier: (d as CreatedResult).invoice.placementTier,
          service_description:
            mode === 'standalone' && preset === 'custom'
              ? serviceDescription.trim()
              : undefined,
        }),
      );
      setCopied(false);
      // An emptied form, so a second press cannot issue the same invoice again.
      setSelected(null);
      setPayerName('');
      setPayerTaxId('');
      setVacancyTitle('');
      setServiceDescription('');
      setBillingEmail('');
      setSendEmail(false);
      setPreset('premium');
      setCustomAmount(String(premiumPriceGEL));
      setCustomDays(String(premiumDays));
      onCreated();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'ინვოისის შექმნა ვერ მოხერხდა',
      );
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  async function copyInvoiceUrl(path: string) {
    const fullUrl = `${window.location.origin}${path}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError(`ბმული: ${fullUrl}`);
    }
  }

  const showForm = mode === 'standalone' || Boolean(selected);

  return (
    <section
      className="records-card ds-card manual-invoice-card"
      aria-labelledby="bl-manual-create"
    >
      <header>
        <div>
          <h2 id="bl-manual-create">ინვოისის ხელით შექმნა</h2>
          <p>
            გამოწერე ინვოისი პირდაპირ კომპანიაზე (ვაკანსიის გარეშეც) ან მიაბი
            საიტზე უკვე გამოქვეყნებულ ვაკანსიას.
          </p>
        </div>
        <button
          type="button"
          className="ds-btn ds-btn--ghost ds-btn--sm"
          onClick={onClose}
          disabled={busy}
        >
          <X size={16} aria-hidden="true" />
          დახურვა
        </button>
      </header>

      <div className="manual-invoice-modes" role="tablist" aria-label="ინვოისის ტიპი">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'standalone'}
          className={`ds-btn ds-btn--sm ${mode === 'standalone' ? 'ds-btn--primary' : 'ds-btn--secondary'}`}
          onClick={() => switchMode('standalone')}
          disabled={busy}
        >
          ახალი ინვოისი (კომპანიაზე)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'job'}
          className={`ds-btn ds-btn--sm ${mode === 'job' ? 'ds-btn--primary' : 'ds-btn--secondary'}`}
          onClick={() => switchMode('job')}
          disabled={busy}
        >
          არსებულ ვაკანსიაზე მიბმა
        </button>
      </div>

      {mode === 'job' && (
        <div className="manual-invoice-search">
          <label htmlFor="manual-invoice-q">
            ვაკანსიის ძიება (კომპანია, პოზიცია ან ID)
            <div className="manual-invoice-search-input">
              <Search size={16} aria-hidden="true" />
              <input
                id="manual-invoice-q"
                type="search"
                className="ds-input"
                placeholder="მაგ: იზივეი, ოლიმპი, გაყიდვების მენეჯერი…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                disabled={busy}
              />
            </div>
          </label>
          {searchError && (
            <p role="alert" className="records-hint">
              {searchError}
            </p>
          )}
          <ul
            className="manual-invoice-results"
            aria-label="ნაპოვნი ვაკანსიები"
          >
            {searching && !results.length && (
              <li className="manual-invoice-empty">იძებნება…</li>
            )}
            {!searching && !results.length && (
              <li className="manual-invoice-empty">
                შესაბამისი ვაკანსია ვერ მოიძებნა.
              </li>
            )}
            {results.map((job) => {
              const isPicked = selected?.id === job.id;
              const disabled = Boolean(
                job.pendingInvoiceNumber || job.placementActive,
              );
              return (
                <li key={job.id}>
                  <button
                    type="button"
                    className="manual-invoice-option"
                    data-selected={isPicked || undefined}
                    onClick={() => pickJob(job)}
                    disabled={busy}
                  >
                    <span className="manual-invoice-option-main">
                      <strong>{job.company || 'კომპანია'}</strong>
                      <span>{job.title}</span>
                      <small>
                        {[job.city, job.source].filter(Boolean).join(' · ')}
                      </small>
                    </span>
                    <span className="manual-invoice-option-meta">
                      {job.pendingInvoiceNumber ? (
                        <span className="ds-badge">
                          ინვოისი #{invoiceNumber(job.pendingInvoiceNumber)}
                        </span>
                      ) : job.placementActive ? (
                        <span className="ds-badge ds-badge--accent">
                          {placementLabels[job.placementTier]}
                        </span>
                      ) : job.status === 'pending' ? (
                        <span className="ds-badge">შესამოწმებელი</span>
                      ) : (
                        <span className="ds-badge ds-badge--success">
                          აქტიური
                        </span>
                      )}
                      {isPicked && !disabled && (
                        <Check size={16} aria-hidden="true" />
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {showForm && (
        <form className="records-form" onSubmit={submit}>
          {mode === 'job' && selected && (
            <div className="manual-invoice-picked">
              <strong>{selected.company}</strong> — {selected.title}
            </div>
          )}
          {blockedReason && (
            <p role="alert" className="records-message">
              {blockedReason}
            </p>
          )}
          <div className="records-fields">
            <label htmlFor="manual-invoice-payer">
              გადამხდელი კომპანია *
              <input
                id="manual-invoice-payer"
                className="ds-input"
                placeholder="მაგ: შპს ოლიმპი"
                value={payerName}
                onChange={(e) => setPayerName(e.target.value)}
                maxLength={200}
                required
                disabled={busy || Boolean(blockedReason)}
              />
            </label>
            <label htmlFor="manual-invoice-tax-id">
              საიდენტიფიკაციო კოდი (ს/კ)
              <input
                id="manual-invoice-tax-id"
                className="ds-input"
                placeholder="მაგ: 421277460"
                value={payerTaxId}
                onChange={(e) => setPayerTaxId(e.target.value)}
                maxLength={32}
                disabled={busy || Boolean(blockedReason)}
              />
            </label>
            <label htmlFor="manual-invoice-title">
              ვაკანსია / მომსახურება *
              <input
                id="manual-invoice-title"
                className="ds-input"
                placeholder="მაგ: გაყიდვების მენეჯერი (სუპერ VIP)"
                value={vacancyTitle}
                onChange={(e) => setVacancyTitle(e.target.value)}
                maxLength={240}
                required
                disabled={busy || Boolean(blockedReason)}
              />
            </label>
            <label htmlFor="manual-invoice-tier">
              პაკეტი
              <SelectField
                id="manual-invoice-tier"
                label="პაკეტი"
                value={preset}
                onChange={(v) => setPreset(v as PricePreset)}
                disabled={busy || Boolean(blockedReason)}
                options={
                  mode === 'standalone'
                    ? [
                        {
                          value: 'premium',
                          label: `სუპერ VIP — ${premiumPriceGEL} ₾ / ${premiumDays} დღე`,
                        },
                        {
                          value: 'vip',
                          label: `VIP — ${vipPriceGEL} ₾ / ${vipDays} დღე`,
                        },
                        {
                          value: 'custom',
                          label: 'ინდივიდუალური თანხა / პაკეტი',
                        },
                      ]
                    : [
                        {
                          value: 'premium',
                          label: `სუპერ VIP — ${premiumPriceGEL} ₾ / ${premiumDays} დღე`,
                        },
                        {
                          value: 'vip',
                          label: `VIP — ${vipPriceGEL} ₾ / ${vipDays} დღე`,
                        },
                      ]
                }
              />
            </label>
            {mode === 'standalone' && preset === 'custom' && (
              <>
                <label htmlFor="manual-invoice-amount">
                  თანხა (₾) *
                  <input
                    id="manual-invoice-amount"
                    type="number"
                    min={1}
                    max={50000}
                    className="ds-input"
                    value={customAmount}
                    onChange={(e) => setCustomAmount(e.target.value)}
                    required
                    disabled={busy}
                  />
                </label>
                <label htmlFor="manual-invoice-days">
                  პერიოდი (დღე) *
                  <input
                    id="manual-invoice-days"
                    type="number"
                    min={1}
                    max={365}
                    className="ds-input"
                    value={customDays}
                    onChange={(e) => setCustomDays(e.target.value)}
                    required
                    disabled={busy}
                  />
                </label>
                <label htmlFor="manual-invoice-service-desc">
                  მომსახურების დასახელება ცხრილში
                  <input
                    id="manual-invoice-service-desc"
                    className="ds-input"
                    placeholder="მაგ: სუპერ VIP პაკეტი (3 ვაკანსია)"
                    value={serviceDescription}
                    onChange={(e) => setServiceDescription(e.target.value)}
                    maxLength={200}
                    disabled={busy}
                  />
                </label>
              </>
            )}
            <label htmlFor="manual-invoice-email">
              ელფოსტა ინვოისისთვის {sendEmail ? '*' : '(არასავალდებულო)'}
              <input
                id="manual-invoice-email"
                type="email"
                className="ds-input"
                placeholder="hr@company.ge"
                value={billingEmail}
                onChange={(e) => setBillingEmail(e.target.value)}
                maxLength={254}
                required={emailEnabled && sendEmail}
                disabled={busy || Boolean(blockedReason)}
              />
            </label>
          </div>

          {emailEnabled ? (
            <label className="manual-invoice-check">
              <input
                type="checkbox"
                checked={sendEmail}
                onChange={(e) => setSendEmail(e.target.checked)}
                disabled={busy || Boolean(blockedReason)}
              />
              <span>ინვოისის გაგზავნა მითითებულ ელფოსტაზეც</span>
            </label>
          ) : (
            <p className="records-hint">
              ელფოსტის ავტომატური გაგზავნა გამორთულია — ინვოისის ბმული
              შეიქმნება და შეგიძლია WhatsApp-ით ან მეილით გაგზავნო.
            </p>
          )}

          <div className="records-form-actions">
            <button
              type="submit"
              className="ds-btn ds-btn--primary"
              disabled={busy || Boolean(blockedReason)}
            >
              {busy && <span className="ds-spinner" aria-hidden="true" />}
              {busy ? 'იქმნება…' : `ინვოისის შექმნა (${effectiveAmount} ₾)`}
            </button>
          </div>
        </form>
      )}

      {error && (
        <p role="alert" className="records-message">
          {error}
        </p>
      )}

      {created && (
        <output className="manual-invoice-created">
          <div>
            <strong>
              ინვოისი #{created.invoice.number} შექმნილია —{' '}
              {createdService}{' '}
              ({created.invoice.amountGel} ₾ / {created.invoice.serviceDays}{' '}
              დღე)
            </strong>
            <p>
              {created.emailQueued
                ? 'ინვოისი გაიგზავნა ელფოსტაზე და ბმული მზადაა WhatsApp-ში გასაგზავნადაც.'
                : 'ბმული მზადაა — დააკოპირე და გაუგზავნე კლიენტს WhatsApp-ში ან ელფოსტით.'}
            </p>
          </div>
          <div className="records-form-actions">
            <button
              type="button"
              className="ds-btn ds-btn--primary ds-btn--sm"
              onClick={() => void copyInvoiceUrl(created.invoice.url)}
            >
              {copied ? (
                <Check size={16} aria-hidden="true" />
              ) : (
                <Copy size={16} aria-hidden="true" />
              )}
              {copied ? 'დაკოპირდა' : 'ბმულის კოპირება'}
            </button>
            <a
              className="ds-btn ds-btn--secondary ds-btn--sm"
              href={created.invoice.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink size={16} aria-hidden="true" />
              ინვოისის გახსნა
            </a>
          </div>
        </output>
      )}
    </section>
  );
}
