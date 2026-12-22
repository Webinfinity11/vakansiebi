'use client';

import { useRef, useState, useSyncExternalStore, type SyntheticEvent } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Brand } from '../brand';
import type { CallActor } from '@/lib/call-center';

/** A failed connection or a broken answer reads in Georgian, never as the browser's English text. */
export function errorText(error: unknown) {
  if (error instanceof TypeError) return 'სერვერთან კავშირი ვერ დამყარდა. შეამოწმეთ ინტერნეტი და სცადეთ ხელახლა.';
  if (error instanceof SyntaxError) return 'სერვერმა პასუხი ვერ დააბრუნა. სცადეთ ხელახლა.';
  return (error as Error)?.message || 'მოქმედება ვერ შესრულდა. სცადეთ ხელახლა.';
}
export async function callRequest<T>(url: string, body?: unknown, method = 'POST'): Promise<T> {
  const response = await fetch(url, {
    method, cache: 'no-store',
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || 'მოქმედება ვერ შესრულდა. სცადეთ ხელახლა.'), { status: response.status });
  return data as T;
}
export const DRAFTS_KEY = 'jobx-calls-drafts';
const ENDED_KEY = 'jobx-calls-ended';
/** True while the page itself reloads or signs out, so the browser does not ask about unsaved text. */
export const leaving = { current: false };
/** The session is over: the sign-in form says so, and the unsaved text waits in this tab. */
export function sessionEnded() {
  leaving.current = true;
  try { window.sessionStorage.setItem(ENDED_KEY, window.sessionStorage.getItem(DRAFTS_KEY) ? 'drafts' : 'plain'); } catch { /* The form opens without the note. */ }
  window.location.reload();
}
export async function logoutCalls(actor: CallActor) {
  await callRequest(actor.role === 'admin' ? '/api/admin/session' : '/api/calls/session', undefined, 'DELETE');
  leaving.current = true;
  try { window.sessionStorage.removeItem(DRAFTS_KEY); } catch { /* Nothing was kept. */ }
  // The next person at this computer starts from the queue, not from the last open company.
  window.location.assign('/calls');
}
const endedNote = () => { try { return window.sessionStorage.getItem(ENDED_KEY) ?? ''; } catch { return ''; } };
export function CallsLogin() {
  const ended = useSyncExternalStore(() => () => {}, endedNote, () => '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const values = new FormData(event.currentTarget);
    if (!(values.get('username') as string | null)?.trim() || !values.get('password')) { setError('ჩაწერეთ მომხმარებლის სახელი და პაროლი.'); return; }
    lock.current = true; setBusy(true); setError('');
    try {
      await callRequest('/api/calls/session', { username: values.get('username'), password: values.get('password') });
      try { window.sessionStorage.removeItem(ENDED_KEY); } catch { /* Only the note stays. */ }
      window.location.reload();
    } catch (error) { setError(errorText(error)); }
    finally { lock.current = false; setBusy(false); }
  }
  return <main className="calls-page calls-auth"><Brand /><form method="post" className="calls-auth-card" onSubmit={submit} noValidate>
    <ShieldCheck aria-hidden="true" /><h1>ქოლცენტრი</h1><p>{ended ? `სესია დასრულდა, შედით ხელახლა.${ended === 'drafts' ? ' შეუნახავი ჩანაწერი დაგხვდებათ.' : ''}` : 'შედით თქვენი მომხმარებლის სახელითა და პაროლით.'}</p>
    <label>მომხმარებლის სახელი<input name="username" autoComplete="username" required maxLength={64} autoCapitalize="none" spellCheck={false} /></label>
    <label>პაროლი<input name="password" type="password" autoComplete="current-password" required maxLength={128} /></label>
    {error && <p className="calls-alert" role="alert">{error}</p>}
    <button className="ds-btn ds-btn--primary" disabled={busy}>{busy ? 'შესვლა…' : 'შესვლა'}</button>
  </form></main>;
}
export function CallsPasswordForm({ actor, onDone }: { actor: CallActor; onDone?: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const values = new FormData(event.currentTarget);
    if (values.get('nextPassword') !== values.get('confirm')) { setError('პაროლები ერთმანეთს არ ემთხვევა.'); return; }
    lock.current = true; setBusy(true); setError('');
    try {
      await callRequest('/api/calls/password', { currentPassword: values.get('currentPassword') || '', nextPassword: values.get('nextPassword') });
      if (onDone) onDone(); else window.location.reload();
    } catch (error) { setError(errorText(error)); }
    finally { lock.current = false; setBusy(false); }
  }
  return <form method="post" className="calls-password-form" onSubmit={submit}>
    <input type="text" name="username" autoComplete="username" value={actor.username} readOnly hidden />
    {!actor.mustChangePassword && <label>მიმდინარე პაროლი<input type="password" name="currentPassword" autoComplete="current-password" required maxLength={128} /></label>}
    <label>ახალი პაროლი<input type="password" name="nextPassword" autoComplete="new-password" required minLength={8} maxLength={128} /></label>
    <small>მინიმუმ 8 სიმბოლო</small>
    <label>გაიმეორეთ ახალი პაროლი<input type="password" name="confirm" autoComplete="new-password" required minLength={8} maxLength={128} /></label>
    {error && <p className="calls-alert" role="alert">{error}</p>}
    <button className="ds-btn ds-btn--primary" disabled={busy}>{busy ? 'ინახება…' : 'პაროლის შეცვლა'}</button>
  </form>;
}
export function CallsPasswordGate({ actor }: { actor: CallActor }) {
  const [error, setError] = useState('');
  return <main className="calls-page calls-auth"><Brand /><section className="calls-auth-card">
    <h1>შეცვალეთ დროებითი პაროლი</h1><p>{actor.displayName}, მუშაობის დაწყებამდე შექმენით თქვენი პირადი პაროლი.</p>
    <CallsPasswordForm actor={actor} />
    {error && <p role="alert" className="calls-alert">{error}</p>}
    <button className="ds-btn ds-btn--ghost" onClick={() => void logoutCalls(actor).catch(error => setError(errorText(error)))}>გასვლა</button>
  </section></main>;
}
