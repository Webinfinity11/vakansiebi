import type { ReactNode } from 'react';
import { LightOnly } from './light-only';

export default function CompanyLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <LightOnly />
      {children}
    </>
  );
}
