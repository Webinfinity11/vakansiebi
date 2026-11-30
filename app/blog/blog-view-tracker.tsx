'use client';
import { useEffect } from 'react';
import { track } from '@/lib/analytics-client';

/* Counts one read of the article per visit; renders nothing. */
export function BlogViewTracker({ slug }: { slug: string }) {
  useEffect(() => {
    track('blog', slug);
  }, [slug]);
  return null;
}
