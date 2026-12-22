'use client';

import { paidPlacements, placementFeatures, placementLabels } from '@/lib/placement';
import { paidPlacementPrices, placementDays, premiumOldPriceGEL, type CompanyInvoiceDetails } from '@/lib/billing';
import { formatUntilDate, type CompanyJob } from '../../../company-api';
import { PLACEMENT_REVIEW_NOTE, canPromoteJob } from '../../placement-eligibility';
import { PaymentDetails } from '../../../payment-details';
import { usePlacementOrder } from '../promote/promote';

export function SentPlacement({ job, reviewing, owner, approved }: { job: CompanyJob; reviewing: boolean; owner: boolean; approved: boolean }) {
  const { ordered, busy, error, order } = usePlacementOrder(job);
  const saved = job.invoice;
  const invoice: CompanyInvoiceDetails | null = ordered && ordered.token !== saved?.token ? ordered : saved ? {
    url: `/invoices/${saved.token}`, token: saved.token, number: saved.number,
    amountGel: saved.amount_gel, serviceDays: saved.service_days,
    placementTier: saved.placement_tier, payeeName: saved.payee_name,
    bankName: saved.bank_name, iban: saved.iban,
    status: saved.status as CompanyInvoiceDetails['status'], createdAt: saved.created_at,
    paidAt: null, activatedAt: saved.activated_at ?? null,
  } : null;

  const renewal = invoice?.token === saved?.token && !!saved?.renewal_for_expires_at;
  if (!owner || job.imported) return null;
  if (invoice?.status === 'pending') return <section className="cp-sent-payment">
    {job.placement && job.placement !== 'standard' && job.placementExpiresAt && new Date(job.placementExpiresAt).getTime() > Date.now() && <p>{placementLabels[job.placement]} აქტიურია {formatUntilDate(job.placementExpiresAt)}.</p>}
    <h2 role="status">{renewal ? 'გასაგრძელებლად გადასახდელია' : 'გადასახდელია'} — {invoice.amountGel} ₾</h2>
    {renewal && <p>თუ ვადა ჯერ არ დასრულებულა, ახალი {invoice.serviceDays} დღე მიმდინარე ვადის დასრულებიდან დაითვლება; სხვა შემთხვევაში — ჩარიცხვის დადასტურებიდან.</p>}
    <PaymentDetails invoice={invoice} nextNote={reviewing ? PLACEMENT_REVIEW_NOTE : undefined} />
  </section>;
  if (job.placement && job.placement !== 'standard' && job.placementExpiresAt && new Date(job.placementExpiresAt).getTime() > Date.now()) {
    return <p className="cp-sent-state">{placementLabels[job.placement]} განთავსება აქტიურია {formatUntilDate(job.placementExpiresAt)}.</p>;
  }
  if (invoice?.status === 'paid' && !invoice.activatedAt) return <p className="cp-sent-state">გადახდილია — განთავსება გააქტიურებას ელოდება.</p>;
  if (!canPromoteJob(job, owner, approved, new Date())) return null;

  return <section className="cp-sent-placement" aria-label="განთავსება" aria-busy={busy}>
    <div className="cp-sent-options">{paidPlacements.map(tier => <div className="cp-sent-option" key={tier}>
      <h2>{placementLabels[tier]}</h2>
      <p className="cp-sent-price">{tier === 'premium' && <><s>{premiumOldPriceGEL} ₾</s>{' '}</>}{paidPlacementPrices[tier]} ₾ · {placementDays[tier]} დღე</p>
      <ul>{placementFeatures[tier].map(feature => <li key={feature}>{feature}</li>)}</ul>
      <button type="button" className="cp-btn cp-btn--primary" disabled={busy} aria-label={`${placementLabels[tier]} — არჩევა`} onClick={() => void order(tier)}>არჩევა</button>
    </div>)}</div>
    {error && <p className="cp-alert" role="alert">{error}</p>}
  </section>;
}
