import type { Metadata } from 'next';
import { readRemovalToken } from '@/lib/employer-opt-out';
import { db } from '@/lib/server/db';
import { companyNamesForClaim } from '@/lib/server/removal-requests';
import { Brand } from '../brand';
import './removal.css';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'ვაკანსიების ამოღება — JOBX',
  robots: { index: false, follow: false },
  referrer: 'same-origin',
};
export default async function EmployerRemoval({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; done?: string; confirm?: string }>;
}) {
  const params = await searchParams;
  const claim = readRemovalToken(params.token || '');
  if (!claim)
    return (
      <main className="employer-removal">
        <Brand />
        <h1>ბმული არ მოქმედებს</h1>
        <p>
          ამოღების მოთხოვნისთვის მოგვწერეთ{' '}
          <a href="mailto:hr@jobx.ge">hr@jobx.ge</a>-ზე.
        </p>
      </main>
    );
  const rule = (
    await db().query(
      'SELECT id FROM employer_suppressions WHERE email=$1 AND active',
      [claim.email],
    )
  ).rows[0];
  const confirming = !rule && params.confirm === '1';
  const companies = confirming
    ? await companyNamesForClaim(claim).catch(() => [] as string[])
    : [];
  return (
    <main className="employer-removal">
      <Brand />
      <h1>
        {rule
          ? 'ვაკანსიები ამოღებულია'
          : confirming
            ? 'ნამდვილად ამოვიღოთ?'
            : 'ვაკანსიების ამოღება'}
      </h1>
      {rule ? (
        <p>
          ახალი ვაკანსიებიც აღარ განთავსდება. დადასტურებას ელფოსტაზე მიიღებთ.
        </p>
      ) : params.confirm === '1' ? (
        // Second step: nothing is removed until the employer confirms here.
        <>
          <p>
            {companies.length > 0 && (
              <>
                <strong>{companies.join(', ')}</strong> —{' '}
              </>
            )}
            ყველა ვაკანსია ამოიღება და აღარ აღდგება.
          </p>
          <div className="employer-removal__actions">
            <form method="post" action="/api/employer-removal">
              <input type="hidden" name="token" value={params.token} />
              <button className="ds-btn ds-btn--danger" type="submit">
                დიახ, ამოიღეთ
              </button>
            </form>
            <a
              className="ds-btn ds-btn--secondary"
              href={`/employer-removal?token=${encodeURIComponent(params.token || '')}`}
            >
              გაუქმება
            </a>
          </div>
        </>
      ) : (
        <>
          <p>
            თქვენი კომპანიის ვაკანსიები JOBX-დან ამოიღება და ახლები აღარ
            განთავსდება.
          </p>
          {/* Opening the next step only shows a question; it removes nothing. */}
          <form method="get" action="/employer-removal">
            <input type="hidden" name="token" value={params.token} />
            <input type="hidden" name="confirm" value="1" />
            <button className="ds-btn ds-btn--primary" type="submit">
              ვაკანსიების ამოღება
            </button>
          </form>
        </>
      )}
      <p>
        კითხვებისთვის: <a href="mailto:hr@jobx.ge">hr@jobx.ge</a>
      </p>
    </main>
  );
}
