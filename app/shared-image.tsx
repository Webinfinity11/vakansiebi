import { ViewTransition, type ReactNode } from 'react';
import { transitionName } from '@/lib/transition-name';

/** The same picture on a card and on the page it opens: it travels from one to the other. */
export function SharedImage({
  kind,
  id,
  children,
}: {
  kind: Parameters<typeof transitionName>[0];
  id: string;
  children: ReactNode;
}) {
  // Next ships the React that has it; the plain package used by the unit tests does not.
  if (!ViewTransition) return children;
  return (
    <ViewTransition name={transitionName(kind, id)} share="shared-image" default="none">
      {children}
    </ViewTransition>
  );
}
