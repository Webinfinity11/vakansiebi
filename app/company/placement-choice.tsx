'use client';
import './billing.css';
import { useId } from 'react';
import { paidPlacementPrices, placementDays, premiumDiscountPercent, premiumOldPriceGEL } from '@/lib/billing';
import { paidPlacements, placementFeatures, placementLabels, type PlacementTier } from '@/lib/placement';
export function PlacementChoice({ value, onChange, disabled = false, includeStandard = true }: { value: PlacementTier; onChange: (value: PlacementTier) => void; disabled?: boolean; includeStandard?: boolean }) {
  const name = useId();
  const choices: PlacementTier[] = includeStandard ? ['standard', ...paidPlacements] : [...paidPlacements];
  return <fieldset className="cp-placement" disabled={disabled}>
    <legend>განთავსება</legend>
    <div className="cp-placement-options">{choices.map(tier => <label key={tier} data-selected={value === tier}>
      <input type="radio" name={name} value={tier} checked={value === tier} onChange={() => onChange(tier)} />
      <span>
        <strong>{placementLabels[tier]}</strong>
        <b>{tier === 'standard' ? '0 ₾' : <>{tier === 'premium' && <><s>{premiumOldPriceGEL} ₾</s>{' '}</>}{paidPlacementPrices[tier]} ₾ · {placementDays[tier]} დღე</>}</b>
        {tier === 'premium' && <small>{premiumDiscountPercent}%-იანი ფასდაკლება</small>}
        <small>{placementFeatures[tier].join(' · ')}</small>
      </span>
    </label>)}</div>
    {value !== 'standard' && <p className="cp-subtle">ვაკანსიისა და ჩარიცხვის დადასტურების შემდეგ განთავსება გააქტიურდება {placementDays[value]} დღით.</p>}
  </fieldset>;
}
