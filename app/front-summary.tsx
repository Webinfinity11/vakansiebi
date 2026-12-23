'use client';

import Link from 'next/link';
import { frontPageText } from '@/lib/front-page-text';
import { useUi } from './ui-language';

/* A few words under the unfiltered list: what a reader may be after, and the
   list that answers it. The counts stay in the heading. */
export function FrontSummary() {
  const { locale, localHref } = useUi();
  return (
    <p className="landing-copy">
      {frontPageText[locale].map((part) =>
        typeof part === 'string' ? (
          part
        ) : (
          <Link key={part.path} href={localHref(part.path)} prefetch={false}>
            {part.label}
          </Link>
        ),
      )}
    </p>
  );
}
