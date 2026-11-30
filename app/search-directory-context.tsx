'use client';
import { UiLandingLinkLabel, useUi } from '@/app/ui-language';

import { createContext, useContext, use, type ReactNode } from 'react';
import Link from 'next/link';
import type { LandingCount } from '@/lib/seo-landing';

const DirectoryContext = createContext<Promise<LandingCount[] | null> | null>(
  null,
);
export function useSearchDirectory() {
  const pending = useContext(DirectoryContext);
  return pending ? use(pending) : null;
}

export function SearchDirectoryProvider({
  rows,
  children,
}: {
  rows: Promise<LandingCount[] | null>;
  children: ReactNode;
}) {
  return (
    <DirectoryContext.Provider value={rows}>
      {children}
    </DirectoryContext.Provider>
  );
}

// Native details keeps every link in server HTML without making a wall of links.
export function DirectoryLinks({
  links,
  limit = 8,
}: {
  links: { path: string; label: string }[];
  limit?: number;
}) {
  const { ui, localHref } = useUi();
  /* The name alone. A count beside every link turns a short list of places to
     go into a table of numbers to compare, and the number is stale the moment
     a vacancy expires. */
  const list = (items: typeof links) => (
    <ul>
      {items.map(({ path, label }) => (
        <li key={path}>
          <Link href={localHref(path)} prefetch={false}>
            <UiLandingLinkLabel path={path} label={label} />
          </Link>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      {list(links.slice(0, limit))}
      {links.length > limit && (
        <details>
          <summary>
            {ui('მეტის ჩვენება (')}
            {links.length - limit})
          </summary>
          {list(links.slice(limit))}
          <button
            type="button"
            className="directory-collapse"
            onClick={(event) => {
              const details = event.currentTarget.closest('details');
              if (details) {
                details.open = false;
                details.querySelector('summary')?.focus();
              }
            }}
          >
            {ui('ნაკლების ჩვენება')}
          </button>
        </details>
      )}
    </>
  );
}
