'use client';
import { useEffect } from 'react';

export const leaveQuestion =
  'შეუნახავი ცვლილებები დაიკარგება. გაგრძელდეს?';

/** While a form has unsaved edits, closing the tab or following any admin link asks first.
    The menu's links are client-side navigations, which `beforeunload` alone never sees. */
export function useUnsaved(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => event.preventDefault();
    const follow = (event: MouseEvent) => {
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey)
        return;
      const link = (event.target as Element | null)?.closest?.('a[href]');
      if (
        !link ||
        link.getAttribute('target') === '_blank' ||
        link.getAttribute('href')!.startsWith('#')
      )
        return;
      if (window.confirm(leaveQuestion)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', follow, true);
    return () => {
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('click', follow, true);
    };
  }, [dirty]);
}
