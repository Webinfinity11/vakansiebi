'use client';
import { useEffect, useState, type SubmitEvent } from 'react';
import { adminDay } from '@/lib/admin-format';
import { SkeletonRows } from '../skeleton';

type Block = { value: string; company: string; createdAt: string };
const api = '/api/admin/submission-blocks';

async function read<T>(init?: RequestInit): Promise<T> {
  const response = await fetch(api, { cache: 'no-store', ...init });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(body.error || 'მონაცემები ვერ ჩაიტვირთა');
  return body as T;
}

/** Whose vacancies the public form and the company workspace no longer take. */
export function SenderBlocks() {
  const [blocks, setBlocks] = useState<Block[] | null>(null),
    [value, setValue] = useState(''),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    read<{ blocks: Block[] }>({ signal: abort.signal })
      .then((data) => setBlocks(data.blocks))
      .catch((e: Error) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, []);
  async function change(action: 'add' | 'remove', target: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const done = await read<{ value: string }>({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, value: target }),
      });
      setBlocks((await read<{ blocks: Block[] }>()).blocks);
      if (action === 'add') setValue('');
      setMessage(action === 'add' ? `${done.value} დაბლოკილია.` : `${done.value} აღარ არის დაბლოკილი.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="reports-section sender-blocks">
      <div className="reports-heading">
        <h2>დაბლოკილი გამომგზავნები</h2>
      </div>
      <form
        className="removal-search"
        onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
          event.preventDefault();
          if (value.trim()) void change('add', value);
        }}
      >
        <label htmlFor="sender-block">ელფოსტა ან დომენი, საიდანაც ვაკანსია აღარ მიიღება</label>
        <div>
          <input
            id="sender-block"
            className="ds-input"
            value={value}
            maxLength={254}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="hr@example.com ან example.com"
            onChange={(event) => setValue(event.target.value)}
          />
          <button type="submit" className="ds-btn ds-btn--primary" disabled={busy || !value.trim()}>
            დაბლოკვა
          </button>
        </div>
      </form>
      {error && (
        <p role="alert" className="records-error">
          {error}
        </p>
      )}
      {message && <output className="sender-blocks-done">{message}</output>}
      {!blocks ? (
        !error && <SkeletonRows rows={2} label="დაბლოკილების სია იტვირთება" />
      ) : blocks.length ? (
        <ul className="sender-blocks-list">
          {blocks.map((block) => (
            <li key={block.value}>
              <span>
                <strong>{block.value}</strong>
                <small>
                  {[block.company, adminDay(block.createdAt)].filter(Boolean).join(' · ')}
                </small>
              </span>
              <button
                type="button"
                className="ds-btn ds-btn--ghost ds-btn--sm"
                disabled={busy}
                aria-label={`${block.value} — ბლოკის მოხსნა`}
                onClick={() => void change('remove', block.value)}
              >
                მოხსნა
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sender-blocks-empty">დაბლოკილი ჯერ არავინ არის.</p>
      )}
    </section>
  );
}
