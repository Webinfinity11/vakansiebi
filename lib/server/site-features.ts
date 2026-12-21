import { db } from './db';
import { expireSharedCache, sharedCache, siteFeaturesTag } from './shared-cache';

export type SiteFeatures = { swipe: boolean };

export async function siteFeatures(): Promise<SiteFeatures> {
  const { rows } = await db().query(
    'SELECT swipe_enabled FROM site_features WHERE id=true',
  );
  // No row means the migration has not run: everything optional stays off.
  return { swipe: Boolean(rows[0]?.swipe_enabled) };
}

export function cachedSiteFeatures(): Promise<SiteFeatures> {
  return sharedCache(['site-features-v1'], [siteFeaturesTag], 300, siteFeatures);
}

export function expireSiteFeatures() {
  expireSharedCache(siteFeaturesTag);
}
