import type { Metadata } from 'next';
import { ApiError } from '@/lib/server/auth';
import { readClaim } from '@/lib/server/vacancy-claims';
import { Brand } from '../../brand';
import { ClaimForm } from './claim-form';
import './claim.css';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'ვაკანსიის მართვა – JOBX',
  robots: { index: false, follow: false },
  referrer: 'same-origin',
};
export default async function ClaimPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  const value = typeof token === 'string' ? token : '';
  let claim: Awaited<ReturnType<typeof readClaim>> = null;
  let problem = 'ბმული არ მოქმედებს ან ვადა გაუვიდა.';
  try {
    claim = await readClaim(value);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    problem = error.message;
  }
  return (
    <main className="vacancy-claim">
      <Brand />
      <h1>მართეთ თქვენი ვაკანსია</h1>
      {claim ? <ClaimForm token={value} claim={claim} /> : <p role="alert">{problem}</p>}
      <p className="vacancy-claim__help">
        კითხვებისთვის: <a href="mailto:hr@jobx.ge">hr@jobx.ge</a>
      </p>
    </main>
  );
}
