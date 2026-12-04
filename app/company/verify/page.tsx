import type { Metadata } from 'next';
import { PublicHeader } from '../../public-header';
import { VerifyCompanyEmail } from './verify-email';
import { siteName } from '@/lib/site-brand';
import '../../job-alerts.css';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: `ელფოსტის დადასტურება – ${siteName}`,
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function CompanyVerifyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  return (
    <div className="board-shell">
      <PublicHeader />
      <main className="alert-management">
        <VerifyCompanyEmail
          token={typeof params.token === 'string' ? params.token : ''}
        />
      </main>
    </div>
  );
}
