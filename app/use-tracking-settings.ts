'use client';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { analyticsPage } from '@/lib/google-analytics';
import type { TrackingSettings } from '@/lib/tracking';

/* The server already validated these settings with the full schema before
   storing them. Checking only the shape here keeps the schema library out of
   the script every public page loads. */
const texts = ['googleId', 'yandexId', 'topGeId', 'customHtml'] as const;
const flags = [
  'googleEnabled',
  'yandexEnabled',
  'topGeEnabled',
  'customEnabled',
] as const;
function readSettings(value: unknown): TrackingSettings {
  const record = value as Record<string, unknown> | null;
  if (
    !record ||
    typeof record !== 'object' ||
    texts.some((key) => typeof record[key] !== 'string') ||
    flags.some((key) => typeof record[key] !== 'boolean')
  )
    throw new Error('Tracking unavailable');
  return record as TrackingSettings;
}

// All counters share one settings request per document. A reload reads fresh settings.
let pending: Promise<TrackingSettings> | undefined;
export function useTrackingSettings() {
  const pathname = usePathname();
  const [settings, setSettings] = useState<TrackingSettings | null>(null);
  useEffect(() => {
    if (
      process.env.NODE_ENV !== 'production' ||
      !analyticsPage(window.location.href, { includeCv: true })
    )
      return;
    let active = true;
    pending ||= fetch('/api/tracking', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('Tracking unavailable');
        return readSettings(await response.json());
      })
      .catch((error) => {
        pending = undefined;
        throw error;
      });
    void pending
      .then((value) => {
        if (active) setSettings(value);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pathname]);
  return settings;
}
