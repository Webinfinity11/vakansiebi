'use client';
import { useState } from 'react';
import Link from 'next/link';

export function VerifyCompanyEmail({ token }: { token: string }) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/company/register', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const body = await response.json();
      if (!response.ok) throw Error(body.error || 'დადასტურება ვერ მოხერხდა.');
      setDone(true);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'დადასტურება ვერ მოხერხდა. სცადეთ ხელახლა.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>ელფოსტის დადასტურება</h1>
      <p>
        {done
          ? 'ელფოსტა დადასტურდა.'
          : token
            ? ''
            : 'ბმული აღარ მოქმედებს. ახალს ანგარიშში შესვლის შემდეგ მიიღებთ.'}
      </p>
      {error && <p role="alert">{error}</p>}
      {!done && token && (
        <button
          type="button"
          className="ds-btn ds-btn--primary"
          disabled={busy}
          onClick={() => void confirm()}
        >
          {busy ? 'მოწმდება…' : 'ელფოსტის დადასტურება'}
        </button>
      )}
      {done && (
        <p>
          <Link className="ds-btn ds-btn--primary" href="/company">
            გაგრძელება
          </Link>
        </p>
      )}
      {!done && (
        <p>
          <Link className="ds-btn ds-btn--secondary" href="/company">კომპანიის სივრცე</Link>
        </p>
      )}
    </>
  );
}
