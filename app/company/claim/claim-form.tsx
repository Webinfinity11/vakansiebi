'use client';
import { useState, type FormEvent } from 'react';
import type { VacancyClaimState } from '@/lib/server/vacancy-claims';

const buttons = { new: 'შესვლა', waiting: 'შესვლა', attach: 'ვაკანსიის დამატება ანგარიშში' };

export function ClaimForm({ token, claim }: { token: string; claim: VacancyClaimState }) {
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const { state, email, title, company } = claim;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/company/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...fields, token }),
      });
      const data = (await response.json().catch(() => ({}))) as { signedIn?: boolean; error?: string };
      if (!response.ok) throw Error(data.error || '');
      if (data.signedIn) {
        window.location.assign('/company');
        return;
      }
      setDone(true);
      setBusy(false);
    } catch (e) {
      setError((e instanceof Error && e.message) || 'ვერ შესრულდა. სცადეთ ხელახლა.');
      setBusy(false);
    }
  }

  const signIn = <a className="ds-btn ds-btn--primary" href="/company">შესვლა</a>;
  if (done)
    return (
      <div role="status">
        <p>ვაკანსია უკვე თქვენს ანგარიშშია. შედით ელფოსტით <strong>{email}</strong>.</p>
        {signIn}
      </div>
    );
  return (
    <>
      <dl>
        <div><dt>ვაკანსია</dt><dd>{title}</dd></div>
        {company && <div><dt>კომპანია</dt><dd>{company}</dd></div>}
        <div><dt>ელფოსტა</dt><dd>{email}</dd></div>
      </dl>
      {state === 'taken' ? (
        <p role="alert">ამ კომპანიას ან ვაკანსიას JOBX-ზე უკვე აქვს ანგარიში. თუ წვდომა არ გაქვთ, მოგვწერეთ.</p>
      ) : state === 'ready' ? (
        <><p>ვაკანსია უკვე თქვენს ანგარიშშია.</p>{signIn}</>
      ) : (
        <form onSubmit={submit}>
          <p>
            {state === 'new'
              ? 'ანგარიშიდან შეცვლით ან დახურავთ ვაკანსიას, ნახავთ კანდიდატებს და დაამატებთ ახალ ვაკანსიებს.'
              : state === 'waiting'
                ? 'ანგარიში უკვე მზადაა. მოიფიქრეთ პაროლი და შედით.'
                : 'ამ ელფოსტით ანგარიში უკვე გაქვთ.'}
          </p>
          {state === 'new' && !company && (
            <label>
              კომპანიის სახელი
              <input name="company" required minLength={2} maxLength={160} autoComplete="organization" />
            </label>
          )}
          {claim.needsPhone && (
            <label>
              ტელეფონი
              <input name="phone" type="tel" required pattern="\+?[0-9 \(\)\-]{9,25}" maxLength={25}
                title="მიუთითეთ სწორი ტელეფონის ნომერი." autoComplete="tel" placeholder="555 12 34 56" />
            </label>
          )}
          {state !== 'attach' && (
            <label>
              მოიფიქრეთ პაროლი
              <input name="password" type={shown ? 'text' : 'password'} required minLength={8} maxLength={128}
                autoComplete="new-password" spellCheck={false} aria-describedby="claim-password-hint" />
              <small id="claim-password-hint">სულ მცირე 8 სიმბოლო. შემდეგში შეხვალთ ამ პაროლით და ზემოთ მითითებული ელფოსტით.</small>
            </label>
          )}
          {state !== 'attach' && (
            <label className="vacancy-claim__show">
              <input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} />
              პაროლის ჩვენება
            </label>
          )}
          {error && <p className="vacancy-claim__error" role="alert">{error}</p>}
          <button className="ds-btn ds-btn--primary" disabled={busy}>{busy ? 'ერთი წამი…' : buttons[state]}</button>
        </form>
      )}
    </>
  );
}
