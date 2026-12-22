import assert from 'node:assert/strict';
import test from 'node:test';
import type { PoolClient } from 'pg';
import { acceptedPlacementTerms, paidPlacementPrices, placementDays, premiumDiscountPercent, premiumOldPriceGEL } from '../lib/billing';
import { placementFeatures, placementLabels, placementTiers, type PaidPlacement } from '../lib/placement';
import { approvePlacement } from '../lib/server/job-placement';
import { englishUi } from '../lib/ui-english';

test('the published offer: names, prices, terms and the SUPER VIP discount', () => {
  assert.deepEqual(placementTiers.map((tier) => placementLabels[tier]), ['უფასო', 'სტანდარტული', 'VIP', 'SUPER VIP']);
  assert.deepEqual(paidPlacementPrices, { basic: 30, vip: 50, premium: 100 });
  assert.deepEqual(placementDays, { basic: 30, vip: 30, premium: 30 });
  assert.equal(premiumOldPriceGEL, 200);
  assert.equal(premiumDiscountPercent, 50);
});

test('every package line has an English version', () => {
  for (const tier of placementTiers) for (const line of placementFeatures[tier])
    assert.ok(englishUi[line], line);
});

test('invoices issued at an earlier price still activate; an unknown amount does not', async () => {
  const activate = async (tier: PaidPlacement, amount: number, days: number) => {
    const updates: unknown[][] = [];
    const c = { query: async (sql: string, args: unknown[] = []) => {
      if (sql.includes('FROM job_submissions')) return { rows: [{}] };
      if (sql.includes('FROM job_invoices')) return { rows: [{ id: 'i', status: 'paid', placement_tier: tier, amount_gel: amount, service_days: days, activated_at: null, paid_at: new Date() }] };
      if (sql.startsWith('UPDATE job_invoices')) return { rows: [{ activated_at: new Date() }] };
      if (sql.startsWith('SELECT draft,published')) return { rows: [{ draft: {}, published: null }] };
      if (sql.startsWith('UPDATE jobs')) updates.push(args);
      return { rows: [] };
    } } as unknown as PoolClient;
    await approvePlacement(c, { id: 'j', placement_tier: 'standard', placement_expires_at: null }, '', tier);
    return updates[0][2];
  };
  for (const tier of ['basic', 'vip', 'premium'] as const) {
    assert.equal(await activate(tier, paidPlacementPrices[tier], placementDays[tier]), tier);
    for (const amount of acceptedPlacementTerms[tier].amounts)
      assert.equal(await activate(tier, amount, 30), tier);
  }
  await assert.rejects(activate('basic', 20, 30), /ჩარიცხვა/);
  await assert.rejects(activate('vip', 30, 30), /ჩარიცხვა/);
});
