'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { routeLocale } from '@/lib/locale-path';

/** usePathname is server-rendered too. No request headers or locale rewrites:
 * static routes retain static rendering, and other routes keep their URLs. */
export function LocaleDocument({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <html lang={routeLocale(pathname) ?? 'ka'} suppressHydrationWarning>
      {children}
    </html>
  );
}
