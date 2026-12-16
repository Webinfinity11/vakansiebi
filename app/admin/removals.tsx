'use client';
import { useEffect, useId, useState, type SubmitEvent } from 'react';
import { Search, X } from 'lucide-react';
import {
  removalCriteria,
  removalMailSubject,
  removalMailText,
  removalTerms,
  type RemovalMatch,
  type RemovalPreview,
} from '@/lib/employer-removal-input';
import { adminTime } from '@/lib/admin-format';
import { SkeletonRows } from '../skeleton';
import './removals.css';

type Rule = {
  id: string;
  email: string | null;
  companyNames: string[];
  phones: string[];
  allowedSourceHosts: string[];
  sourceUrls: string[];
  reason: string;
  evidence: string;
  active: boolean;
  createdAt: string;
  removed: number;
  request: {
    sender: string;
    source: string;
    excerpt: string;
    confirmationStatus: string | null;
  } | null;
};
type Request = {
  id: string;
  sender: string;
  excerpt: string;
  companyNames: string[];
  note: string;
  createdAt: string;
};
type Data = { rules: Rule[]; requests: Request[] };
type Found = { vacancies: RemovalMatch[]; blocked: number; more: boolean };
type Act = (action: string, body: Record<string, unknown>) => Promise<boolean>;

const api = '/api/admin/removals';
async function read<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...init });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(body.error || 'მონაცემები ვერ ჩაიტვირთა');
  return body as T;
}
const send = <T,>(body: Record<string, unknown>, signal?: AbortSignal) =>
  read<T>(api, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
const failure = (e: unknown) =>
  e instanceof Error ? e.message : 'მოქმედება ვერ შესრულდა';

export function RemovalsPanel({ onChange }: {
  /** The menu's count of waiting requests follows a decision. */
  onChange?: () => void;
}) {
  const [data, setData] = useState<Data | null>(null),
    [version, setVersion] = useState(0),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    read<Data>(api, { signal: abort.signal })
      .then(setData)
      .catch((e) => {
        if (!abort.signal.aborted) setError(failure(e));
      });
    return () => abort.abort();
  }, [version]);
  const act: Act = async (action, body) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await send<{ removed?: number; restored?: number }>({ action, ...body });
      setMessage(
        action === 'release'
          ? body.restore
            ? `ბლოკი მოიხსნა. საიტზე დაბრუნდა ${result.restored ?? 0} ვაკანსია.`
            : 'ბლოკი მოიხსნა. ახალი ვაკანსიები ისევ დაემატება.'
          : action === 'ignore'
            ? 'მოთხოვნა გამოტოვებულია.'
            : action === 'update'
              ? `ბლოკი შეიცვალა.${result.removed ? ` ამოღებულია კიდევ ${result.removed} ვაკანსია.` : ''}`
              : 'ვაკანსიები ამოღებულია და ბლოკი მოქმედებს.',
      );
      setVersion((v) => v + 1);
      onChange?.();
      return true;
    } catch (e) {
      setError(failure(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="admin-removals">
      {error && (
        <p role="alert" className="records-error">
          {error}
        </p>
      )}
      {message && <output className="removal-done">{message}</output>}
      {!!data?.requests.length && (
        <section className="reports-section">
          <div className="reports-heading">
            <h2>
              შენი გადაწყვეტილება სჭირდება <b>{data.requests.length}</b>
            </h2>
          </div>
          <ul className="reports-list">
            {data.requests.map((r) => (
              <RequestItem key={r.id} request={r} busy={busy} act={act} />
            ))}
          </ul>
        </section>
      )}
      <RemovalForm busy={busy} act={act} />
      {!data ? (
        !error && <SkeletonRows rows={3} label="ბლოკების სია იტვირთება" />
      ) : (
        <RuleList rules={data.rules} busy={busy} act={act} />
      )}
    </div>
  );
}

const reasonsFound: Record<RemovalMatch['match'], string> = {
  company: '',
  contact: 'საკონტაქტო ემთხვევა',
  link: 'ბმული ემთხვევა',
  mention: 'მხოლოდ ტექსტშია ნახსენები',
};

function RemovalForm({ busy, act }: { busy: boolean; act: Act }) {
  const [query, setQuery] = useState(''),
    [searched, setSearched] = useState(''),
    [found, setFound] = useState<Found | null>(null),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(''),
    [picked, setPicked] = useState<string[]>([]),
    [confirming, setConfirming] = useState(false);
  const terms = removalTerms(searched);
  async function search(event?: SubmitEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (query.trim().length < 2 || loading) return;
    setLoading(true);
    setError('');
    setConfirming(false);
    setPicked([]);
    try {
      setFound(
        await read<Found>(`${api}?${new URLSearchParams({ search: query })}`),
      );
      setSearched(query);
    } catch (e) {
      setFound(null);
      setError(failure(e));
    } finally {
      setLoading(false);
    }
  }
  const chosen = found?.vacancies.filter((v) => picked.includes(v.id)) ?? [];
  const groups = new Map<string, RemovalMatch[]>();
  for (const v of found?.vacancies ?? []) {
    const key = `${v.match}|${v.company}`;
    groups.set(key, [...(groups.get(key) ?? []), v]);
  }
  const toggle = (rows: RemovalMatch[], on: boolean) => {
    const ids = rows.map((v) => v.id);
    setPicked((old) =>
      on
        ? [...new Set([...old, ...ids])]
        : old.filter((id) => !ids.includes(id)),
    );
  };
  return (
    <section className="reports-section removal-form">
      <div className="reports-heading">
        <h2>ვაკანსიების ამოღება</h2>
      </div>
      <form className="removal-search" onSubmit={search} role="search">
        <label htmlFor="removal-query">
          კომპანიის სახელი, მეილი, ტელეფონი ან ვაკანსიის ბმული
        </label>
        <div>
          <input
            id="removal-query"
            className="ds-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="მაგ. Evolution, ევოლუშენი"
            autoComplete="off"
            disabled={confirming}
          />
          <button
            className="ds-btn ds-btn--primary"
            disabled={loading || confirming || query.trim().length < 2}
          >
            <Search size={16} aria-hidden="true" />
            {loading ? 'იძებნება…' : 'მოძებნა'}
          </button>
        </div>
        <small>რამდენიმე სახელი მძიმით გამოყავი, ქართულადაც და ლათინურადაც.</small>
      </form>
      {error && (
        <p role="alert" className="records-error">
          {error}
        </p>
      )}
      {found && !found.vacancies.length && (
        <p className="removal-empty">
          {found.blocked
            ? `ყველა ნაპოვნი ვაკანსია უკვე ამოღებულია (${found.blocked}).`
            : 'ასეთი ვაკანსია საიტზე არ არის.'}
        </p>
      )}
      {found && !found.vacancies.length && !found.blocked && !confirming && (
        <button
          className="ds-btn ds-btn--secondary ds-btn--sm"
          onClick={() => setConfirming(true)}
        >
          მაინც დაბლოკე მომავლისთვის
        </button>
      )}
      {!!found?.vacancies.length && !confirming && (
        <>
          <div className="removal-toolbar">
            <label className="removal-check">
              <input
                type="checkbox"
                checked={chosen.length === found.vacancies.length}
                onChange={(e) => toggle(found.vacancies, e.target.checked)}
              />
              ყველას მონიშვნა
            </label>
            <span>
              ნაპოვნია {found.vacancies.length}
              {found.more ? '+' : ''}
              {found.blocked ? ` · უკვე ამოღებულია ${found.blocked}` : ''}
            </span>
          </div>
          <div className="removal-results">
            {[...groups].map(([key, rows]) => (
              <fieldset key={key}>
                <legend>
                  <label className="removal-check">
                    <input
                      type="checkbox"
                      checked={rows.every((v) => picked.includes(v.id))}
                      onChange={(e) => toggle(rows, e.target.checked)}
                    />
                    <strong>{rows[0].company || 'კომპანია მითითებული არ არის'}</strong>
                    <span>{rows.length}</span>
                    {reasonsFound[rows[0].match] && (
                      <span className="ds-badge ds-badge--warning">
                        {reasonsFound[rows[0].match]}
                      </span>
                    )}
                  </label>
                </legend>
                <ul>
                  {rows.map((v) => (
                    <li key={v.id}>
                      <label className="removal-check">
                        <input
                          type="checkbox"
                          checked={picked.includes(v.id)}
                          onChange={(e) => toggle([v], e.target.checked)}
                        />
                        <span>{v.title}</span>
                      </label>
                      <span className="removal-source">
                        {!v.published && 'გამოუქვეყნებელი · '}
                        {v.url ? (
                          <a href={v.url} target="_blank" rel="noopener noreferrer">
                            {v.source || 'ბმული'}
                          </a>
                        ) : (
                          v.source
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </fieldset>
            ))}
          </div>
          <button
            className="ds-btn ds-btn--primary removal-next"
            disabled={!chosen.length || busy}
            onClick={() => setConfirming(true)}
          >
            {chosen.length
              ? `გაგრძელება · მონიშნულია ${chosen.length}`
              : 'მონიშნე ვაკანსიები'}
          </button>
        </>
      )}
      {confirming && (
        <RemovalConfirm
          chosen={chosen}
          everything={
            !found?.more && chosen.length === (found?.vacancies.length ?? 0)
          }
          query={searched}
          emails={terms.emails}
          busy={busy}
          act={act}
          back={() => setConfirming(false)}
          done={() => {
            setConfirming(false);
            setFound(null);
            setPicked([]);
            setQuery('');
          }}
        />
      )}
    </section>
  );
}

function RemovalConfirm({
  chosen,
  everything,
  query,
  emails,
  busy,
  act,
  back,
  done,
}: {
  chosen: RemovalMatch[];
  /** Every match is ticked: the whole company is meant, not a few of its vacancies. */
  everything: boolean;
  query: string;
  emails: string[];
  busy: boolean;
  act: Act;
  back: () => void;
  done: () => void;
}) {
  const name = useId();
  const terms = removalTerms(query);
  const [scope, setScope] = useState<'company' | 'selected'>(
      everything ? 'company' : 'selected',
    ),
    [notify, setNotify] = useState(false),
    [address, setAddress] = useState(emails[0] ?? ''),
    [preview, setPreview] = useState<{
      key: string;
      data?: RemovalPreview;
      error?: string;
    } | null>(null);
  // With nothing on the board yet, the typed terms themselves become the block.
  const criteria = chosen.length
    ? removalCriteria(chosen, terms, scope)
    : {
        companyNames: terms.names,
        ...(terms.emails[0] ? { email: terms.emails[0] } : {}),
        phones: terms.phones,
        sourceUrls: terms.urls,
      };
  // Only names and contacts reach beyond the ticked rows.
  const wide = chosen.some(
    (v) => v.match === 'company' || v.match === 'contact',
  );
  const key = JSON.stringify(criteria);
  useEffect(() => {
    const abort = new AbortController();
    send<RemovalPreview>(
      { action: 'preview', ...JSON.parse(key) },
      abort.signal,
    )
      .then((data) => setPreview({ key, data }))
      .catch((e) => {
        if (!abort.signal.aborted) setPreview({ key, error: failure(e) });
      });
    return () => abort.abort();
  }, [key]);
  const current = preview?.key === key ? preview : null;
  const live = chosen.filter((v) => v.published).length;
  const extra = (current?.data?.published ?? 0) - live;
  const blocks = [
    ...criteria.companyNames,
    ...('email' in criteria && criteria.email ? [criteria.email] : []),
    ...criteria.phones,
  ];
  // The letter says the whole company is off the board, so links alone never send it.
  const mailing = notify && blocks.length > 0;
  const badAddress = mailing && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(address.trim());
  return (
    <div className="removal-confirm">
      {wide && (
        <fieldset className="removal-scope">
          <legend>რა დაიბლოკოს?</legend>
          <label className="removal-check">
            <input
              type="radio"
              name={name}
              checked={scope === 'company'}
              onChange={() => setScope('company')}
            />
            <span>
              <strong>მთელი კომპანია</strong> — ახალი ვაკანსიებიც აღარ დაემატება
            </span>
          </label>
          <label className="removal-check">
            <input
              type="radio"
              name={name}
              checked={scope === 'selected'}
              onChange={() => setScope('selected')}
            />
            <span>
              <strong>მხოლოდ მონიშნული</strong> — კომპანიის სხვა ვაკანსიები დარჩება
            </span>
          </label>
        </fieldset>
      )}
      {emails.length > 1 && (
        <p role="alert" className="records-error">
          ერთ ჯერზე ერთი მეილი დაიბლოკება: {emails[0]}. დანარჩენი ცალკე მოძებნე.
        </p>
      )}
      <div aria-live="polite" className="removal-effect">
        {!current ? (
          <p>ვაკანსიები ითვლება…</p>
        ) : current.error ? (
          <p role="alert" className="records-error">
            {current.error}
          </p>
        ) : (
          current.data && (
            <>
              <p>
                საიტიდან ამოიღება{' '}
                <strong>{current.data.published} ვაკანსია</strong>
                {extra > 0 && ` — მონიშნულზე ${extra}-ით მეტი, რადგან იმავე წესს ემთხვევა`}
                .
              </p>
              {extra > 0 && (
                <ul>
                  {current.data.companies
                    .filter((c) => c.published)
                    .map((c) => (
                      <li key={c.name}>
                        {c.name || 'კომპანია მითითებული არ არის'}: {c.published}
                      </li>
                    ))}
                </ul>
              )}
              <p>
                დაიბლოკება:{' '}
                {[
                  blocks.join(' · '),
                  criteria.sourceUrls.length
                    ? `${criteria.sourceUrls.length} ბმული`
                    : '',
                ]
                  .filter(Boolean)
                  .join(' და ')}
              </p>
              <SourceExceptions hosts={current.data.allowedSourceHosts} />
            </>
          )
        )}
      </div>
      {blocks.length > 0 && (<div className="removal-mail">
        <label className="removal-check">
          <input
            type="checkbox"
            checked={notify}
            onChange={(e) => setNotify(e.target.checked)}
          />
          დამსაქმებელს წერილი გაეგზავნოს
        </label>
        {notify && (
          <>
            <label>
              მიმღები
              <input
                className="ds-input"
                type="email"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="hr@company.ge"
                autoComplete="off"
              />
            </label>
            <div className="removal-letter">
              <p>გამგზავნი: hr@jobx.ge</p>
              <p>თემა: {removalMailSubject}</p>
              <blockquote>{removalMailText}</blockquote>
            </div>
          </>
        )}
      </div>)}
      <div className="reports-actions">
        <button
          className="ds-btn ds-btn--danger"
          disabled={busy || !current?.data || badAddress}
          onClick={async () => {
            if (
              await act('block', {
                ...criteria,
                reason: 'დამსაქმებლის მოთხოვნით',
                ...(mailing ? { notify: address.trim() } : {}),
              })
            )
              done();
          }}
        >
          {busy
            ? 'სრულდება…'
            : mailing
              ? 'ამოღება, დაბლოკვა და წერილის გაგზავნა'
              : 'ამოღება და დაბლოკვა'}
        </button>
        <button
          className="ds-btn ds-btn--secondary"
          disabled={busy}
          onClick={back}
        >
          უკან
        </button>
      </div>
    </div>
  );
}

const mailStatus: Record<string, string> = {
  sent: 'წერილი გაგზავნილია',
  pending: 'წერილი რიგშია',
  sending: 'წერილი რიგშია',
  failed: 'წერილი ვერ გაიგზავნა',
};
const origins: Record<string, string> = {
  email: 'მოითხოვა მეილით',
  link: 'დაადასტურა ბმულით',
  admin: 'ადმინიდან',
};
// Gmail's one-click unsubscribe carries this line instead of any words of the employer.
const said = (text: string) =>
  /^This message was automatically generated by Gmail\.?$/i.test(text.trim())
    ? ''
    : text.trim();
const ruleName = (r: Rule) =>
  r.companyNames[0] || r.email || r.phones[0] || 'ცალკეული ბმულები';

function RuleList({
  rules,
  busy,
  act,
}: {
  rules: Rule[];
  busy: boolean;
  act: Act;
}) {
  const [filter, setFilter] = useState('');
  const q = filter.trim().toLowerCase();
  const digits = q.replace(/\D/g, '');
  const shown = rules.filter(
    (r) =>
      !q ||
      [...r.companyNames, r.email, r.request?.sender, r.reason, ...r.sourceUrls]
        .filter(Boolean)
        .some((v) => v!.toLowerCase().includes(q)) ||
      (digits.length > 4 && r.phones.some((p) => p.includes(digits))),
  );
  return (
    <section className="reports-section">
      <div className="reports-heading">
        <h2>
          დაბლოკილი <b>{rules.filter((r) => r.active).length}</b>
        </h2>
        {rules.length > 5 && (
          <input
            className="ds-input removal-filter"
            type="search"
            aria-label="დაბლოკილებში ძებნა"
            placeholder="ძებნა სიაში"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        )}
      </div>
      {!shown.length ? (
        <p>{rules.length ? 'სიაში ვერ მოიძებნა.' : 'დაბლოკილი კომპანია არ არის.'}</p>
      ) : (
        <ul className="reports-list">
          {shown.map((r) => (
            <RuleItem key={r.id} rule={r} busy={busy} act={act} />
          ))}
        </ul>
      )}
    </section>
  );
}

type Removed = {
  id: string;
  title: string;
  company: string;
  source: string;
  url: string;
};
function RuleItem({ rule: r, busy, act }: { rule: Rule; busy: boolean; act: Act }) {
  const [open, setOpen] = useState(false),
    [jobs, setJobs] = useState<Removed[] | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    read<Removed[]>(`${api}?rule=${r.id}`, { signal: abort.signal })
      .then(setJobs)
      .catch((e) => {
        if (!abort.signal.aborted) setError(failure(e));
      });
    return () => abort.abort();
  }, [open, r.id, r.removed]);
  const status = r.request?.confirmationStatus;
  const words = said(r.request?.excerpt || '') || r.evidence;
  return (
    <li className="removal-rule">
      <details onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>
          <strong>{ruleName(r)}</strong>
          {!r.active && <span className="ds-badge">განბლოკილია</span>}
          <span className="removal-count">ამოღებულია {r.removed}</span>
          <span
            className="removal-state"
            data-failed={status === 'failed' || undefined}
          >
            {status ? mailStatus[status] : ''}
          </span>
          <time dateTime={r.createdAt}>{adminTime(r.createdAt)}</time>
        </summary>
        <div className="removal-rule-body">
          <dl>
            {r.request && (
              <div>
                <dt>{origins[r.request.source] ?? 'მოითხოვა'}</dt>
                <dd>{r.request.sender}</dd>
              </div>
            )}
            <div>
              <dt>მიზეზი</dt>
              <dd>{r.reason}</dd>
            </div>
            {words && words !== r.reason && (
              <div>
                <dt>ტექსტი</dt>
                <dd className="removal-excerpt">{words}</dd>
              </div>
            )}
          </dl>
          <RuleConditions rule={r} busy={busy} act={act} />
          <SourceExceptions hosts={r.allowedSourceHosts} />
          {error ? (
            <p role="alert" className="records-error">
              {error}
            </p>
          ) : !jobs ? (
            <p>ვაკანსიები იტვირთება…</p>
          ) : (
            !!jobs.length && (
              <ul className="removal-jobs">
                {jobs.map((v) => (
                  <li key={v.id}>
                    <span>{v.title}</span>
                    {v.url && (
                      <a href={v.url} target="_blank" rel="noopener noreferrer">
                        {v.source || 'ბმული'}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )
          )}
          <RuleActions key={String(r.active)} rule={r} busy={busy} act={act} />
        </div>
      </details>
    </li>
  );
}

// Old rows keep the wording they were stored with; show one plain sentence.
const reasons: Record<string, string> = {
  'მოთხოვნის მნიშვნელობა შესამოწმებელია':
    'წერილში ამოღების მკაფიო თხოვნა ვერ ვიპოვეთ — წაიკითხე ტექსტი.',
  'გამგზავნის ავთენტურობა შესამოწმებელია':
    'გამგზავნის მისამართი ვერ დადასტურდა — შეიძლება ყალბი იყოს.',
  'გამგზავნი ცნობილ დამსაქმებელს ვერ დაუკავშირდა':
    'ეს მისამართი ჩვენს არცერთ ვაკანსიას არ უკავშირდება — აირჩიე კომპანია.',
};
type Company = { name: string; total: number; published: number };

function RequestItem({
  request: r,
  busy,
  act,
}: {
  request: Request;
  busy: boolean;
  act: Act;
}) {
  const [query, setQuery] = useState(''),
    [found, setFound] = useState<Company[] | null>(null),
    [picked, setPicked] = useState<string[]>([]);
  const needsCompany = !r.companyNames.length;
  useEffect(() => {
    if (!needsCompany || query.trim().length < 2) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      fetch(
        `/api/admin/removals?${new URLSearchParams({ companies: query.trim() })}`,
        { cache: 'no-store', signal: abort.signal },
      )
        .then((response) => (response.ok ? response.json() : []))
        .then((rows: Company[]) => {
          if (!abort.signal.aborted) setFound(rows);
        })
        .catch(() => {});
    }, 300);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [needsCompany, query]);
  const companies = needsCompany ? picked : r.companyNames;
  return (
    <li className="reports-item" data-review>
      <div className="reports-details">
        <strong>{r.sender}</strong>
        <p className="removal-why">{reasons[r.note] || r.note}</p>
        {said(r.excerpt) && <p className="removal-excerpt">{said(r.excerpt)}</p>}
        {!needsCompany && <p>კომპანია: {r.companyNames.join(' · ')}</p>}
        {needsCompany && (
          <div className="removal-company">
            <label>
              კომპანია
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="მოძებნე სახელით"
              />
            </label>
            {query.trim().length >= 2 && found && (
              <ul>
                {!found.length ? (
                  <li>ასეთი კომპანია ვერ მოიძებნა.</li>
                ) : (
                  found.map((c) => (
                    <li key={c.name}>
                      <label>
                        <input
                          type="checkbox"
                          checked={picked.includes(c.name)}
                          onChange={(e) =>
                            setPicked((v) =>
                              e.target.checked
                                ? [...v, c.name]
                                : v.filter((n) => n !== c.name),
                            )
                          }
                        />
                        {c.name} — გამოქვეყნებული {c.published}
                      </label>
                    </li>
                  ))
                )}
              </ul>
            )}
            {!!picked.length && <p>არჩეული: {picked.join(' · ')}</p>}
          </div>
        )}
        <div className="reports-meta">
          <time dateTime={r.createdAt}>{adminTime(r.createdAt)}</time>
        </div>
      </div>
      <div className="reports-actions">
          <button
            className="ds-btn ds-btn--primary ds-btn--sm"
            disabled={busy || !companies.length}
            onClick={() => {
              // Answering a request always sends the employer the standard confirmation.
              if (
                window.confirm(
                  `${companies.join(' · ')}: ამოვიღოთ ყველა ვაკანსია და დავბლოკოთ? ${r.sender} დადასტურების წერილს მიიღებს.`,
                )
              )
                void act('approve', {
                  id: r.id,
                  ...(needsCompany ? { companyNames: picked } : {}),
                });
            }}
          >
            ამოღება და დაბლოკვა
          </button>
          <button
            className="ds-btn ds-btn--secondary ds-btn--sm"
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  `დაიხუროს მოთხოვნა (${r.sender}) ამოღების გარეშე? ვაკანსიები საიტზე დარჩება და წერილი არ გაიგზავნება.`,
                )
              )
                void act('ignore', { id: r.id });
            }}
          >
            მოთხოვნის დახურვა
          </button>
      </div>
    </li>
  );
}

/** What the block matches: each condition can be taken off, new ones go in through one box. */
function RuleConditions({ rule: r, busy, act }: { rule: Rule; busy: boolean; act: Act }) {
  const [text, setText] = useState(''),
    [checking, setChecking] = useState(false),
    [error, setError] = useState('');
  const now = {
    companyNames: r.companyNames,
    email: r.email ?? undefined,
    phones: r.phones,
    sourceUrls: r.sourceUrls,
  };
  const save = (next: typeof now) => act('update', { id: r.id, ...next });
  const chips = [
    ...r.companyNames.map((value) => ({
      value,
      next: { ...now, companyNames: r.companyNames.filter((v) => v !== value) },
    })),
    ...(r.email ? [{ value: r.email, next: { ...now, email: undefined } }] : []),
    ...r.phones.map((value) => ({
      value,
      next: { ...now, phones: r.phones.filter((v) => v !== value) },
    })),
    ...r.sourceUrls.map((value) => ({
      value,
      next: { ...now, sourceUrls: r.sourceUrls.filter((v) => v !== value) },
    })),
  ];
  async function add(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const terms = removalTerms(text);
    if (terms.emails.length > 1 || (terms.emails[0] && r.email && r.email !== terms.emails[0]))
      return setError('ერთ ბლოკს ერთი მეილი აქვს. სხვა მეილი ზემოთ მოძებნე და ცალკე დაბლოკე.');
    const next = {
      companyNames: [...new Set([...r.companyNames, ...terms.names])],
      email: terms.emails[0] ?? r.email ?? undefined,
      phones: [...new Set([...r.phones, ...terms.phones])],
      sourceUrls: [...new Set([...r.sourceUrls, ...terms.urls])],
    };
    setChecking(true);
    setError('');
    try {
      const preview = await send<RemovalPreview>({ action: 'preview', ruleId: r.id, ...next });
      if (
        window.confirm(
          `დაემატოს ბლოკს: ${text.trim()}? საიტიდან ამოიღება ${preview.published} ვაკანსია.${exemptionMessage(preview.allowedSourceHosts)}`,
        ) &&
        (await save(next))
      )
        setText('');
    } catch (e) {
      setError(failure(e));
    } finally {
      setChecking(false);
    }
  }
  return (
    <div className="removal-conditions">
      <strong>რა არის დაბლოკილი</strong>
      <ul>
        {chips.map(({ value, next }) => (
          <li key={value}>
            <span>{value}</span>
            {r.active && chips.length > 1 && (
              <button
                type="button"
                aria-label={`${value} — ბლოკიდან ამოშლა`}
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`ამოიშალოს ბლოკიდან: ${value}? უკვე ამოღებული ვაკანსიები თავისით არ დაბრუნდება.`))
                    void save(next);
                }}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {r.active && (
        <form onSubmit={add}>
          <input
            className="ds-input"
            aria-label="ბლოკში დამატება"
            placeholder="დაამატე სახელი, მეილი, ტელეფონი ან ბმული"
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoComplete="off"
          />
          <button
            className="ds-btn ds-btn--secondary"
            disabled={busy || checking || text.trim().length < 2}
          >
            დამატება
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="records-error">
          {error}
        </p>
      )}
    </div>
  );
}

function RuleActions({ rule: r, busy, act }: { rule: Rule; busy: boolean; act: Act }) {
  const [lifting, setLifting] = useState(false);
  if (!r.active)
    return (
      <button
        className="ds-btn ds-btn--secondary"
        disabled={busy}
        onClick={() => {
          if (window.confirm(`${ruleName(r)}: ისევ დაიბლოკოს? შესაბამისი ვაკანსიები საიტიდან ამოიღება.`))
            void act('reactivate', { id: r.id });
        }}
      >
        ისევ დაბლოკვა
      </button>
    );
  if (!lifting)
    return (
      <button
        className="ds-btn ds-btn--secondary"
        disabled={busy}
        onClick={() => setLifting(true)}
      >
        განბლოკვა
      </button>
    );
  return (
    <div className="removal-lift">
      <p>
        <strong>{ruleName(r)}: განიბლოკოს?</strong> ახალი ვაკანსიები ისევ
        დაემატება. ამოღებულებიდან მხოლოდ ისინი დაბრუნდება, რომლებსაც ვადა არ
        გასვლია.
      </p>
      <div className="reports-actions">
        {!!r.removed && (
          <button
            className="ds-btn ds-btn--primary"
            disabled={busy}
            onClick={() => void act('release', { id: r.id, restore: true })}
          >
            განბლოკვა და ვაკანსიების დაბრუნება
          </button>
        )}
        <button
          className="ds-btn ds-btn--secondary"
          disabled={busy}
          onClick={() => void act('release', { id: r.id })}
        >
          მხოლოდ განბლოკვა
        </button>
        <button
          className="ds-btn ds-btn--ghost"
          disabled={busy}
          onClick={() => setLifting(false)}
        >
          გაუქმება
        </button>
      </div>
    </div>
  );
}

function exemptionMessage(hosts: string[] = []) {
  return hosts.length ? `\nგამონაკლისი წყაროები: ${hosts.join(', ')}. მათი ვაკანსიები ამ წესით არ დაიბლოკება.` : '';
}
function SourceExceptions({ hosts = [] }: { hosts?: string[] }) {
  return hosts.length ? (
    <p>გამონაკლისი წყაროები: {hosts.join(', ')}. მათი ვაკანსიები ამ წესით არ დაიბლოკება და მოსახსნელ რაოდენობაში არ შედის.</p>
  ) : null;
}
