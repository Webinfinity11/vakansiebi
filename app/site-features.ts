'use client';
import { useEffect, useState } from 'react';

export type SiteFeatures = { swipe: boolean };
const hidden: SiteFeatures = { swipe: false };
let request: Promise<SiteFeatures> | null = null;

/* Optional features an admin can switch off. Until the answer arrives they stay
   hidden, so a paused feature never flashes into view. One request per page load. */
export function useSiteFeatures(): SiteFeatures {
  const [features, setFeatures] = useState(hidden);
  useEffect(() => {
    let live = true;
    request ??= fetch('/api/features')
      .then((r) => (r.ok ? r.json() : hidden))
      .then((data) => ({ swipe: data?.swipe === true }))
      .catch(() => {
        request = null;
        return hidden;
      });
    void request.then((value) => {
      if (live) setFeatures(value);
    });
    return () => {
      live = false;
    };
  }, []);
  return features;
}
