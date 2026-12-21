import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { cachedSiteFeatures } from '@/lib/server/site-features';
import { siteName } from '@/lib/site-brand';
import { Suspense } from 'react';
import { PublicHeader } from '../public-header';
import { SwipeDeck, SwipeLoading } from './swipe-deck';
import './swipe.css';

// A personal way through the same list; the list itself is what search engines index.
export const metadata: Metadata = {
  title: `ვაკანსიების არჩევა Swipe-ით — ${siteName}`,
  robots: { index: false, follow: true },
};

export default async function SwipePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Paused in the admin: the same search on the ordinary list.
  if (!(await cachedSiteFeatures()).swipe) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(await searchParams))
      if (key !== 'from' && typeof value === 'string') query.set(key, value);
    redirect(query.size ? `/?${query}` : '/');
  }
  return (
    <div className="board-shell swipe-page">
      <PublicHeader />
      <Suspense fallback={<SwipeLoading />}>
        <SwipeDeck />
      </Suspense>
    </div>
  );
}
