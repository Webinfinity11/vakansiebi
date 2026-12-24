import { ViewTransition, type ReactNode } from 'react';

/** The page's own content arrives softly on a navigation; the header stays put.
    Leaving and the browser's "back" are instant, so a list returns exactly where it was.
    The movement itself lives in motion.css. */
export function PageIn({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter="page-in" default="none">
      {children}
    </ViewTransition>
  );
}
