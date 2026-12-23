'use client';
import { Fragment, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { adminClock, adminDay } from '@/lib/admin-format';
import { runMessage } from '@/lib/run-messages';
import { sourceCheck } from '@/lib/source-checks';
import { listingSourceNames, type Source, type SourceRun } from '@/lib/types';
import './source-checks.css';

const when = (value: string) => `${adminDay(value)}, ${adminClock(value)}`;
const runNames: Record<string, string> = { success: 'შემოწმდა', partial: 'შემოწმდა', running: 'მოწმდება', deferred: 'ვერ შემოწმდა', failed: 'ვერ შემოწმდა', interrupted: 'შეწყდა' };
const order = { problem: 0, running: 1, ok: 1, off: 2 };

/** One line per board: does it work, when was it checked and what it brought. The separate
    checks open on request. */
export function SourceChecks({ sources, runs, now }: { sources: Source[]; runs: SourceRun[]; now: number }) {
  const [open, setOpen] = useState<string | null>(null);
  const rows = sources.map(source => {
    const own = runs.filter(run => run.source_id === source.id);
    return { source, runs: own, check: sourceCheck(source, own, now) };
  });
  const on = rows.filter(row => row.check.state !== 'off')
    .sort((a, b) => order[a.check.state] - order[b.check.state] || (b.source.imported_7d ?? 0) - (a.source.imported_7d ?? 0));
  const off = rows.filter(row => row.check.state === 'off');
  const problems = on.filter(row => row.check.state === 'problem');
  const name = (source: Source) => listingSourceNames[source.id as keyof typeof listingSourceNames] || source.id;
  const sum = (key: 'imported_24h' | 'imported_7d') => rows.reduce((total, row) => total + (row.source[key] ?? 0), 0);
  return <div className="source-checks">
    <p className="sc-summary" data-bad={problems.length > 0 || undefined}>
      <strong>{problems.length ? `პრობლემაა: ${problems.map(row => name(row.source)).join(', ')}` : `ყველაფერი მუშაობს: ${on.length} საიტი`}</strong>
      <span>ახალი ვაკანსია 24 საათში: <b>{sum('imported_24h')}</b>, 7 დღეში: <b>{sum('imported_7d')}</b></span>
    </p>
    <table className="sc-table">
      <thead><tr><th scope="col">საიტი</th><th scope="col">მდგომარეობა</th><th scope="col">ბოლოს შემოწმდა</th><th scope="col">ახალი 24 საათში</th><th scope="col">ახალი 7 დღეში</th><th scope="col"><span className="sr-only">შემოწმებები</span></th></tr></thead>
      <tbody>{on.map(({ source, runs: own, check }) => {
        const expanded = open === source.id, id = `sc-${source.id}`;
        return <Fragment key={source.id}>
          <tr className="sc-row">
            <th scope="row">{name(source)}</th>
            <td className="sc-state"><span data-state={check.state}>{check.label}</span>{check.note && <small>{check.note}</small>}</td>
            <td data-label="ბოლოს შემოწმდა">{own[0] ? <time dateTime={own[0].started_at}>{when(own[0].started_at)}</time> : '—'}</td>
            <td data-label="ახალი 24 საათში" className="sc-num">{source.imported_24h ?? 0}</td>
            <td data-label="ახალი 7 დღეში" className="sc-num">{source.imported_7d ?? 0}</td>
            <td className="sc-action">{own.length > 0 && <button type="button" className="ds-btn ds-btn--ghost ds-btn--sm" aria-expanded={expanded} aria-controls={id} aria-label={`${name(source)}: ბოლო შემოწმებები`} onClick={() => setOpen(expanded ? null : source.id)}>{expanded ? 'დახურვა' : 'შემოწმებები'}{expanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}</button>}</td>
          </tr>
          {expanded && <tr id={id} className="sc-runs"><td colSpan={6}><ol>{own.map(run => <li key={run.id}>
            <time dateTime={run.started_at}>{when(run.started_at)}</time>
            <span data-state={['failed', 'interrupted', 'deferred'].includes(run.status) ? 'problem' : 'ok'}>{runNames[run.status] ?? run.status}</span>
            <span>{run.imported > 0 ? `${run.imported} ახალი` : 'ახალი არ იყო'}{run.changed > 0 && `, ${run.changed} შეიცვალა`}</span>
            {run.error && <small>{runMessage(run.error)}</small>}
          </li>)}</ol></td></tr>}
        </Fragment>;
      })}</tbody>
    </table>
    {off.length > 0 && <p className="sc-off">გამორთულია და არ მოწმდება: {off.map(row => name(row.source)).join(', ')}. ჩართვა „სკრაპერების“ გვერდიდან შეიძლება.</p>}
  </div>;
}
