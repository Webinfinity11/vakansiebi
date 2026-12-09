'use client';
import type { ReactNode } from 'react';
import { useUi } from './ui-language';
export type LocalCopy = { ka: string; en: string };
export function LocalText({ ka, en }: LocalCopy) {
  return useUi().locale === 'en' ? en : ka;
}

/** The same choice for whole passages that carry links or other markup. */
export function LocalBlock({ ka, en }: { ka: ReactNode; en: ReactNode }) {
  return useUi().locale === 'en' ? en : ka;
}

const georgianMonths = [
  'იანვარი',
  'თებერვალი',
  'მარტი',
  'აპრილი',
  'მაისი',
  'ივნისი',
  'ივლისი',
  'აგვისტო',
  'სექტემბერი',
  'ოქტომბერი',
  'ნოემბერი',
  'დეკემბერი',
];

/* Georgian month names are spelled out here rather than taken from Intl: browsers without
   Georgian locale data fall back to English, so the server's "30 ნოემბერი, 2026" would turn
   into "November 30, 2026" in the browser, fail hydration and re-render the whole page. */
export function georgianDate(value: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      timeZone: 'Asia/Tbilisi',
    })
      .formatToParts(new Date(value))
      .map((part) => [part.type, part.value]),
  );
  return `${Number(parts.day)} ${georgianMonths[Number(parts.month) - 1]}, ${parts.year}`;
}

export function LocalDate({ value }: { value: string }) {
  const { locale } = useUi();
  if (locale !== 'en') return georgianDate(value);
  return new Intl.DateTimeFormat('en-GB', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Asia/Tbilisi',
  }).format(new Date(value));
}
