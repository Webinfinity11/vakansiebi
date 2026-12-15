'use client';
import { useSearchParams } from 'next/navigation';
import { useCallback, useState } from 'react';

/** Puts list state in the address without a navigation, so a refresh keeps it.
    An empty value removes its key. */
export function writeUrl(values: Record<string, string | number | null>) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(values))
    if (value === null || value === '') url.searchParams.delete(key);
    else url.searchParams.set(key, String(value));
  if (url.href !== window.location.href)
    window.history.replaceState(null, '', url);
}

/** A page number from the address; anything else is the first page. */
export const pageParam = (value: string | null) =>
  value && /^[1-9]\d{0,4}$/.test(value) ? Number(value) : 1;

/** One choice of a screen, remembered in the address under `key`. */
export function useUrlState<T extends string>(
  key: string,
  fallback: T,
  allowed: readonly T[],
): [T, (value: T) => void] {
  const params = useSearchParams();
  const [value, setValue] = useState<T>(
    () => allowed.find((item) => item === params.get(key)) ?? fallback,
  );
  const set = useCallback(
    (next: T) => {
      setValue(next);
      writeUrl({ [key]: next === fallback ? null : next });
    },
    [key, fallback],
  );
  return [value, set];
}

export function useUrlPage(
  key = 'page',
): [number, (value: number | ((page: number) => number)) => void] {
  const params = useSearchParams();
  const [page, setPage] = useState(() => pageParam(params.get(key)));
  const set = useCallback(
    (next: number | ((page: number) => number)) => {
      const value = typeof next === 'function' ? next(page) : next;
      setPage(value);
      writeUrl({ [key]: value > 1 ? value : null });
    },
    [key, page],
  );
  return [page, set];
}
