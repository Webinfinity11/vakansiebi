import { revalidateTag, unstable_cache } from 'next/cache';

/* A result shared by every server instance (Vercel's data cache), not only the
   one that computed it. The database bills for every minute it stays awake, and
   each instance used to rebuild the same answers for itself.

   Outside a Next.js request (tests, the scraper worker) there is no shared cache:
   the value is computed directly, exactly as before. The value must survive
   JSON, and Next.js refuses to store one larger than 2 MB. */
export async function sharedCache<T>(
  key: string[],
  tags: string[],
  seconds: number,
  load: () => Promise<T>,
): Promise<T> {
  try {
    return await unstable_cache(load, key, { tags, revalidate: seconds })();
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith('Invariant: incrementalCache missing')
    )
      return load();
    throw error;
  }
}

/* Drops a shared value at once, for changes a reader must see now (a removed
   employer, a deleted vacancy). Outside a request there is nothing to drop;
   the value then ages out on its own. */
export function expireSharedCache(tag: string) {
  try {
    revalidateTag(tag, { expire: 0 });
  } catch {}
}

export const publicJobsTag = 'public-jobs';
export const employerPagesTag = 'employer-pages';
export const trackingSettingsTag = 'tracking-settings';
export const siteFeaturesTag = 'site-features';
