'use client';
import { adminDate, adminUntil } from '@/lib/admin-format';
import { adminFetch } from '@/lib/admin-request';
import { useUnsaved } from './unsaved';
import { useUrlPage, useUrlState } from './url-state';
import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Pencil,
  Plus,
} from 'lucide-react';
import { SkeletonRows } from '../skeleton';
import { InvoiceEmailTest } from './invoice-email-test';
import { ManualInvoiceForm } from './manual-invoice-form';
import {
  InvoicePayerEditor,
  type EditableInvoice,
} from './invoice-payer-editor';
import './admin-records.css';
import './invoice-payer.css';
import {
  billingSettingsSchema,
  invoiceNumber,
  invoiceStatuses,
  invoiceServiceLabel,
  paidPlacementPrices,
  placementDays,
} from '@/lib/billing';
import { paidPlacements, placementLabels, type PlacementTier } from '@/lib/placement';
type Placement = {
  id: string;
  title: string | null;
  company: string | null;
  tier: PlacementTier;
  expires_at: string;
  invoice_status: keyof typeof invoiceStatuses | null;
};
type Totals = {
  this_month: number;
  last_month: number;
  awaiting: number;
  awaiting_count: number;
  refunds_due: number;
  refunds_due_count: number;
};
const day = 86400000;
const blankPayee = { payee_name: '', payee_tax_id: '', bank_name: '', iban: '' };
/* Each invoice state in the colour of its meaning, the same badges as every other status. */
const invoiceTone: Record<keyof typeof invoiceStatuses, string> = {
  pending: 'ds-badge ds-badge--accent',
  paid: 'ds-badge ds-badge--success',
  cancelled: 'ds-badge',
  refund_required: 'ds-badge ds-badge--danger',
  refunded: 'ds-badge',
};
/* Whole days left, rounded up, so a promotion ending tonight reads "1 დღე" rather than "0". */
function daysLeft(expires: string, now: number) {
  return Math.max(1, Math.ceil((Date.parse(expires) - now) / day));
}
export function BillingSettings({
  refresh,
  onReview,
}: {
  /** Grows when a vacancy's payment was decided in the editor. */
  refresh: number;
  onReview: (id: string) => void;
}) {
  const [invoices, setInvoices] = useState<EditableInvoice[]>([]);
  const [editingInvoice, setEditingInvoice] = useState<EditableInvoice | null>(
    null,
  );
  const [page, setPage] = useUrlPage();
  const [filter, setFilter] = useUrlState('status', 'all', [
    'all',
    'pending',
    'refund_required',
  ]);
  const working = useRef(false);
  const [total, setTotal] = useState(0);
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [values, setValues] = useState(blankPayee);
  const [saved, setSaved] = useState(values);
  const [editing, setEditing] = useState(false);
  // What the reload may overwrite: never a form someone is filling in.
  const typing = useRef(false);
  useEffect(() => {
    typing.current = editing;
  }, [editing]);
  useUnsaved(editing && JSON.stringify(values) !== JSON.stringify(saved));
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState('');
  const [loadError, setLoadError] = useState('');
  const [version, setVersion] = useState(0);
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [creating, setCreating] = useState(false);
  const [invoiceMessage, setInvoiceMessage] = useState('');
  const [actionBusyId, setActionBusyId] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState<{
    id: string;
    action: 'confirm-payment' | 'cancel';
  } | null>(null);
  const [copiedToken, setCopiedToken] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void adminFetch<{
      settings: Record<keyof typeof blankPayee, string | null> | null;
      emailEnabled: boolean;
      invoices: EditableInvoice[];
      total: number;
      placements: Placement[];
      totals: Totals | null;
    }>(`/api/admin/billing?page=${page}&status=${filter}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then((d) => {
        if (d.settings) {
          const next = {
            payee_name: d.settings.payee_name || '',
            payee_tax_id: d.settings.payee_tax_id || '',
            bank_name: d.settings.bank_name || '',
            iban: d.settings.iban || '',
          };
          if (!typing.current) setValues(next);
          setSaved(next);
        }
        setEmailEnabled(Boolean(d.emailEnabled));
        setInvoices(d.invoices || []);
        setTotal(d.total || 0);
        setPlacements(d.placements || []);
        setTotals(d.totals || null);
        setLoadedAt(Date.now());
        setLoadError('');
        setReady(true);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setLoadError(e.message);
      });
    return () => controller.abort();
  }, [page, version, refresh, filter]);

  async function runInvoiceAction(
    invoiceId: string,
    action: 'confirm-payment' | 'cancel',
  ) {
    if (working.current) return;
    working.current = true;
    setActionBusyId(invoiceId);
    setInvoiceMessage('');
    try {
      const d = await adminFetch<{ activated?: boolean }>('/api/admin/billing/invoices', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invoiceId, action }),
      });
      setPendingConfirm(null);
      setInvoiceMessage(
        action === 'cancel'
          ? 'ინვოისი გაუქმდა.'
          : d.activated
            ? 'ჩარიცხვა დადასტურდა და ფასიანი განთავსება გააქტიურდა.'
            : 'ჩარიცხვა დადასტურდა. ახლა შეგიძლია განცხადება გამოაქვეყნო.',
      );
      setVersion((n) => n + 1);
    } catch (e) {
      setInvoiceMessage(
        e instanceof Error ? e.message : 'მოქმედება ვერ შესრულდა',
      );
    } finally {
      working.current = false;
      setActionBusyId('');
    }
  }

  async function copyLink(token: string) {
    const fullUrl = `${window.location.origin}/invoices/${token}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedToken(token);
      setTimeout(
        () => setCopiedToken((curr) => (curr === token ? '' : curr)),
        2200,
      );
    } catch {
      setInvoiceMessage(`ბმული: ${fullUrl}`);
    }
  }
  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = billingSettingsSchema.safeParse(values);
    if (!parsed.success) {
      setMessage(parsed.error.issues[0].message);
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      await adminFetch('/api/admin/billing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      setSaved(parsed.data);
      setEditing(false);
      setMessage(
        'რეკვიზიტები შენახულია. ცვლილება მხოლოდ ახალ ინვოისებზე გავრცელდება.',
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'შენახვა ვერ მოხერხდა');
    } finally {
      setBusy(false);
    }
  }
  const showOnly = (status: typeof filter) => {
    setPage(1);
    setFilter(status);
    requestAnimationFrame(() =>
      document.getElementById('bl-inv')?.scrollIntoView({ block: 'start' }),
    );
  };
  const noPayee = ready && !saved.iban;
  const payee = [
    ['payee_name', 'მიმღები'],
    ['payee_tax_id', 'პ/ნ · ს/კ (არასავალდებულო)'],
    ['bank_name', 'ბანკი'],
    ['iban', 'ანგარიში (IBAN)'],
  ] as const;
  return (
    <div className="records">
      {loadError && (
        <div role="alert" className="records-error">
          <p>{loadError}</p>
          <button
            type="button"
            className="ds-btn ds-btn--secondary ds-btn--sm"
            onClick={() => {
              setLoadError('');
              setVersion((n) => n + 1);
            }}
          >
            ხელახლა ცდა
          </button>
        </div>
      )}
      {!ready && !loadError && (
        <SkeletonRows rows={3} block label="ინვოისები იტვირთება" />
      )}
      {totals && (
        <dl className="billing-totals records-totals">
          <div>
            <dt>ამ თვეში გადახდილი</dt>
            <dd>{totals.this_month} ₾</dd>
          </div>
          <div>
            <dt>წინა თვეში</dt>
            <dd>{totals.last_month} ₾</dd>
          </div>
          <div>
            <dt>გადახდის მოლოდინში</dt>
            <dd>
              {totals.awaiting} ₾ <small>({totals.awaiting_count})</small>
            </dd>
            {totals.awaiting_count > 0 && (
              <button type="button" onClick={() => showOnly('pending')}>
                ინვოისების ნახვა
              </button>
            )}
          </div>
          <div data-alert={totals.refunds_due_count > 0 || undefined}>
            <dt>დასაბრუნებელი</dt>
            <dd>
              {totals.refunds_due} ₾ <small>({totals.refunds_due_count})</small>
            </dd>
            {totals.refunds_due_count > 0 && (
              <button type="button" onClick={() => showOnly('refund_required')}>
                ინვოისების ნახვა
              </button>
            )}
          </div>
        </dl>
      )}
      {ready && (
        <>
          <section className="records-card ds-card" aria-labelledby="bl-live">
            <header>
              <h2 id="bl-live">
                აქტიური განთავსებები <b>{placements.length}</b>
              </h2>
            </header>
            {placements.length ? (
              <ul className="records-rows">
                {placements.map((p) => {
                  const left = daysLeft(p.expires_at, loadedAt);
                  return (
                    <li key={p.id}>
                      <div className="records-main">
                        <strong>{p.title || 'ვაკანსია'}</strong>
                        <span>{p.company}</span>
                      </div>
                      <span className="records-cell">
                        <span
                          className={
                            p.tier === 'premium'
                              ? 'ds-badge ds-badge--violet'
                              : 'ds-badge ds-badge--accent'
                          }
                        >
                          {placementLabels[p.tier]}
                        </span>
                        {p.invoice_status && (
                          <span className={invoiceTone[p.invoice_status]}>
                            {invoiceStatuses[p.invoice_status]}
                          </span>
                        )}
                      </span>
                      <span
                        className="records-cell records-num"
                        data-soon={left <= 3 || undefined}
                      >
                        <span className="records-long">
                          დარჩა {left} დღე · {adminUntil(p.expires_at)}
                        </span>
                        {/* A phone has no room for the sentence; the same two facts, short. */}
                        <span className="records-short" aria-hidden="true">
                          {left} დღე · {adminDate(p.expires_at)}
                        </span>
                      </span>
                      <span className="records-actions">
                        <button
                          type="button"
                          className="ds-btn ds-btn--secondary ds-btn--sm"
                          aria-label={`ვაკანსიის გახსნა: ${p.title || 'ვაკანსია'}`}
                          onClick={() => onReview(p.id)}
                        >
                          გახსნა
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="records-empty">
                აქტიური VIP ან SUPER VIP განთავსება არ არის.
              </p>
            )}
          </section>
          {creating && (
            <ManualInvoiceForm
              emailEnabled={emailEnabled}
              onCreated={() => {
                setPage(1);
                setVersion((n) => n + 1);
              }}
              onClose={() => setCreating(false)}
            />
          )}
          {editingInvoice && (
            <InvoicePayerEditor
              key={editingInvoice.id}
              invoice={editingInvoice}
              onSaved={() => {
                setEditingInvoice(null);
                setInvoiceMessage('გადამხდელის რეკვიზიტები შენახულია.');
                setVersion((n) => n + 1);
              }}
              onClose={() => {
                setEditingInvoice(null);
                setVersion((n) => n + 1);
              }}
            />
          )}
          <section className="records-card ds-card" aria-labelledby="bl-inv">
            <header>
              <h2 id="bl-inv">
                ინვოისები <b>{total}</b>
              </h2>
              {!creating && (
                <button
                  type="button"
                  className="ds-btn ds-btn--primary ds-btn--sm"
                  disabled={noPayee}
                  onClick={() => {
                    setInvoiceMessage('');
                    setCreating(true);
                  }}
                >
                  <Plus size={16} aria-hidden="true" />
                  ინვოისის შექმნა
                </button>
              )}
            </header>
            {noPayee && (
              <p className="records-hint">
                ინვოისის შესაქმნელად ჯერ ქვემოთ შეავსე მიმღების რეკვიზიტები.
              </p>
            )}
            <fieldset className="admin-chips" aria-label="ინვოისების სტატუსი">
              {(
                [
                  ['all', 'ყველა'],
                  ['pending', 'გადახდის მოლოდინში'],
                  ['refund_required', 'დასაბრუნებელი'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className="ds-chip"
                  aria-pressed={filter === key}
                  onClick={() => {
                    setPage(1);
                    setFilter(key);
                  }}
                >
                  {label}
                </button>
              ))}
            </fieldset>
            {invoiceMessage && (
              <output className="records-message">{invoiceMessage}</output>
            )}
            {invoices.length ? (
              <ul className="records-rows records-rows--invoices">
                <li className="records-head" aria-hidden="true">
                  <span>ნომერი</span>
                  <span>გადამხდელი · ვაკანსია</span>
                  <span>თანხა</span>
                  <span>სტატუსი</span>
                  <span />
                </li>
                {invoices.map((inv) => {
                  const rowBusy = actionBusyId === inv.id;
                  const isConfirming = pendingConfirm?.id === inv.id;
                  return (
                    <li key={inv.token}>
                      <span className="records-num records-strong">
                        {invoiceNumber(inv.number)}
                      </span>
                      <div className="records-main">
                        <strong>
                          {inv.payer_name}
                          {inv.payer_tax_id ? ` · ს/კ ${inv.payer_tax_id}` : ''}
                        </strong>
                        <span>{inv.vacancy_title}</span>
                        <small>
                          {invoiceServiceLabel(inv)} · {inv.service_days} დღე
                        </small>
                      </div>
                      <span className="records-num records-strong">
                        {inv.amount_gel} ₾
                      </span>
                      <span className="records-cell">
                        <span className={invoiceTone[inv.status]}>
                          {invoiceStatuses[inv.status]}
                        </span>
                      </span>
                      <span className="records-actions">
                        {inv.status === 'pending' && inv.id && !isConfirming && (
                          <>
                            <button
                              type="button"
                              className="ds-btn ds-btn--primary ds-btn--sm"
                              disabled={rowBusy}
                              onClick={() =>
                                setPendingConfirm({
                                  id: inv.id,
                                  action: 'confirm-payment',
                                })
                              }
                            >
                              ჩაირიცხა
                            </button>
                            <button
                              type="button"
                              className="ds-btn ds-btn--ghost ds-btn--sm"
                              disabled={rowBusy}
                              onClick={() =>
                                setPendingConfirm({
                                  id: inv.id,
                                  action: 'cancel',
                                })
                              }
                            >
                              გაუქმება
                            </button>
                          </>
                        )}
                        {isConfirming && pendingConfirm && (
                          <>
                            <small className="records-warn">
                              {pendingConfirm.action === 'confirm-payment'
                                ? `${inv.amount_gel} ₾ ნამდვილად ჩაირიცხა? გადახდილს ვეღარ დააბრუნებ მოლოდინში.`
                                : 'გაუქმებული ინვოისი ვეღარ აღდგება.'}
                            </small>
                            <button
                              type="button"
                              className="ds-btn ds-btn--primary ds-btn--sm"
                              disabled={rowBusy}
                              onClick={() =>
                                void runInvoiceAction(
                                  pendingConfirm.id,
                                  pendingConfirm.action,
                                )
                              }
                            >
                              {rowBusy
                                ? 'მუშავდება…'
                                : pendingConfirm.action === 'confirm-payment'
                                  ? 'დიახ, ჩაირიცხა'
                                  : 'დიახ, გააუქმე'}
                            </button>
                            <button
                              type="button"
                              className="ds-btn ds-btn--secondary ds-btn--sm"
                              disabled={rowBusy}
                              onClick={() => setPendingConfirm(null)}
                            >
                              უკან
                            </button>
                          </>
                        )}
                        {inv.job_id && (
                          <button
                            type="button"
                            className="ds-btn ds-btn--ghost ds-btn--sm"
                            onClick={() => onReview(inv.job_id!)}
                          >
                            ვაკანსია
                          </button>
                        )}
                        <button
                          type="button"
                          className="ds-btn ds-btn--ghost ds-btn--icon ds-btn--sm"
                          disabled={rowBusy || !!editingInvoice}
                          aria-label={`ინვოისი ${invoiceNumber(inv.number)}: გადამხდელის რედაქტირება`}
                          title="გადამხდელის რედაქტირება"
                          onClick={() => {
                            setInvoiceMessage('');
                            setEditingInvoice(inv);
                          }}
                        >
                          <Pencil size={16} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="ds-btn ds-btn--ghost ds-btn--icon ds-btn--sm"
                          aria-label={`ინვოისი ${invoiceNumber(inv.number)}: ბმულის კოპირება`}
                          title={
                            copiedToken === inv.token
                              ? 'დაკოპირდა'
                              : 'ბმულის კოპირება'
                          }
                          onClick={() => void copyLink(inv.token)}
                        >
                          {copiedToken === inv.token ? (
                            <Check size={16} aria-hidden="true" />
                          ) : (
                            <Copy size={16} aria-hidden="true" />
                          )}
                        </button>
                        <a
                          className="ds-btn ds-btn--ghost ds-btn--icon ds-btn--sm"
                          href={`/invoices/${inv.token}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`ინვოისი ${invoiceNumber(inv.number)}: გახსნა`}
                          title="ინვოისის გახსნა"
                        >
                          <ExternalLink size={16} aria-hidden="true" />
                        </a>
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="records-empty">
                {filter === 'all'
                  ? 'ინვოისები ჯერ არ არის.'
                  : 'ასეთი ინვოისი არ არის.'}
              </p>
            )}
            {(page > 1 || page * 30 < total) && (
              <div className="records-pages">
                <span>
                  გვერდი {page} / {Math.max(1, Math.ceil(total / 30))}
                </span>
                <button
                  type="button"
                  className="ds-btn ds-btn--secondary ds-btn--sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  წინა
                </button>
                <button
                  type="button"
                  className="ds-btn ds-btn--secondary ds-btn--sm"
                  disabled={page * 30 >= total}
                  onClick={() => setPage((p) => p + 1)}
                >
                  შემდეგი
                </button>
              </div>
            )}
          </section>
          <section className="records-card ds-card" aria-labelledby="bl-payee">
            <header>
              <div>
                <h2 id="bl-payee">ინვოისის რეკვიზიტები</h2>
                <p>
                  {paidPlacements
                    .map((tier) => `${placementLabels[tier]} — ${paidPlacementPrices[tier]} ₾ / ${placementDays[tier]} დღე`)
                    .join('; ')}
                  . თანხა ირიცხება ამ
                  ანგარიშზე; ჩარიცხვას ადმინისტრატორი ადასტურებს.
                </p>
              </div>
              {!editing && (
                <button
                  type="button"
                  className="ds-btn ds-btn--secondary ds-btn--sm"
                  onClick={() => {
                    setMessage('');
                    setEditing(true);
                  }}
                >
                  <Pencil size={16} aria-hidden="true" />
                  რედაქტირება
                </button>
              )}
            </header>
            {editing ? (
              <form className="records-form" onSubmit={save}>
                <div className="records-fields">
                  {payee.map(([key, label]) => (
                    <label key={key}>
                      {label}
                      <input
                        className="ds-input"
                        value={values[key]}
                        onInput={(e) => {
                          const value = e.currentTarget.value;
                          setValues((v) => ({ ...v, [key]: value }));
                        }}
                        onChange={() => {}}
                        required={key !== 'payee_tax_id'}
                        maxLength={
                          key === 'iban' || key === 'payee_tax_id' ? 32 : 200
                        }
                        disabled={busy}
                      />
                    </label>
                  ))}
                </div>
                <div className="records-form-actions">
                  <button className="ds-btn ds-btn--primary" disabled={busy}>
                    {busy && <span className="ds-spinner" aria-hidden="true" />}
                    {busy ? 'ინახება…' : 'შენახვა'}
                  </button>
                  <button
                    type="button"
                    className="ds-btn ds-btn--secondary"
                    disabled={busy}
                    onClick={() => {
                      setValues(saved);
                      setMessage('');
                      setEditing(false);
                    }}
                  >
                    გაუქმება
                  </button>
                </div>
              </form>
            ) : (
              <dl className="records-values">
                {payee.map(([key, label]) => (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd data-mono={key === 'iban' || undefined}>
                      {saved[key] || 'არ არის მითითებული'}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {message && <output className="records-message">{message}</output>}
          </section>
          <details className="records-card records-test ds-card">
            <summary>
              <ChevronDown size={16} aria-hidden="true" />
              ტესტი
              <span>ინვოისის წერილის სატესტო გაგზავნა</span>
            </summary>
            <InvoiceEmailTest invoices={invoices} />
          </details>
        </>
      )}
    </div>
  );
}
