'use client';

import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { ArrowLeft, Copy, Link2, Phone, User, X } from 'lucide-react';
import { adminDate, adminTime } from '@/lib/admin-format';
import { paidPlacementPrices, premiumDays, premiumDiscountPercent } from '@/lib/billing';
import { CALL_OUTCOMES, CALL_REJECTION_REASONS, CLOSED_OUTCOMES, isPhoneBlocked, isoToTbilisiLocalInput, normalizePhoneKey, suggestNoAnswerFollowup, tbilisiDateString, daysBetweenYmd, type CallActor, type CallLeadEvent, type CallLeadItem, type CallOutcome } from '@/lib/call-center';
import { assigned, atHour, duplicateAlarm, duplicateHeading, duplicateText, entityNames, leadMark, leadReason, nearTime, openingLine, outcomeLabel, outcomeLooks, owned, placementNames, repeatedLine, showPhone, telHref } from './call-format';

/** One call being written down. It starts empty: what was said before is in the history. */
export type Draft = { correction: boolean; rejectionReason: string; contactName: string; contactRole: string; contactEmail: string; extraPhone: string; outcome: CallOutcome | null; followupAt: string; nextStep: string; note: string; isUrgent: boolean; version: number };
export const draftFrom = (lead: CallLeadItem): Draft => ({ correction: false, rejectionReason: '', contactName: lead.work?.contactName ?? '', contactRole: lead.work?.contactRole ?? '', contactEmail: lead.work?.contactEmail ?? '', extraPhone: lead.work?.extraPhone ?? '', outcome: null, followupAt: '', nextStep: lead.work?.nextStep ?? '', note: '', isUrgent: lead.work?.isUrgent ?? false, version: lead.work?.version ?? 0 });

const eventNames: Record<CallLeadEvent['eventType'], string> = { email_outreach_marked: 'წერილი გაიგზავნა', claimed: 'კომპანია აიღო', reassigned: 'კომპანია გადაეცა', released: 'კომპანია გაათავისუფლა', outcome_saved: 'ზარი', note_updated: 'შენიშვნა', urgent_toggled: 'სასწრაფოობა შეიცვალა', dnc_toggled: 'დარეკვის შეზღუდვა შეიცვალა' };
const agreements = [['უფასო ანგარიში', 'რეგისტრაციის ბმულის გაგზავნა'], [`სტანდარტული, ${paidPlacementPrices.basic} ₾`, 'სტანდარტული პაკეტის ინვოისის გაგზავნა'], [`VIP, ${paidPlacementPrices.vip} ₾`, 'VIP-ის ინვოისის გაგზავნა'], [`SUPER VIP, ${paidPlacementPrices.premium} ₾`, 'SUPER VIP-ის ინვოისის გაგზავნა']] as const;
/** Worked out on the click, so the time is the time of pressing. */
const quickTimes: [string, () => string][] = [['1 საათში', () => isoToTbilisiLocalInput(new Date(Date.now() + 3600000).toISOString())], ['დღეს 18:00', () => atHour(0, 18)], ['ხვალ 10:00', () => atHour(1, 10)], ['ზეგ 10:00', () => atHour(2, 10)]];
const terms = `უფასო განთავსება და ანგარიში 0 ₾. სტანდარტული ${paidPlacementPrices.basic} ₾, VIP ${paidPlacementPrices.vip} ₾, SUPER VIP ${paidPlacementPrices.premium} ₾ (${premiumDiscountPercent}%-იანი ფასდაკლებით), სამივე ${premiumDays} დღით. გადახდა საბანკო გადარიცხვით.`;

type Props = {
  now: number; lead: CallLeadItem; draft: Draft; actor: CallActor; hint: string; busy: boolean; dirty: boolean; vacanciesFailed: boolean;
  onDraft: (patch: Partial<Draft>) => void; onDiscard: () => void;
  onStart: () => void; onClaim: (force: boolean) => void; onRelease: () => void; onSave: (next: boolean) => void; onSent: () => void;
  openLink: (key: string, label: string) => ReactNode; onBack: () => void; onCopy: (text: string, done: string) => void; onRetryVacancies: () => void;
};
export function LeadPanel({ now, lead, draft, actor, hint, busy, dirty, vacanciesFailed, onRetryVacancies, onDraft, onDiscard, onStart, onClaim, onRelease, onSave, onSent, openLink, onBack, onCopy }: Props) {
  const work = lead.work, mine = owned(lead, actor), taken = assigned(lead) && !mine;
  const readOnly = taken && actor.role === 'operator';
  const blocked = !!work?.doNotContact;
  const mark = leadMark(lead), MarkIcon = mark.icon;
  const phones = [...new Map([...lead.phones, work?.extraPhone || ''].filter(Boolean).map(phone => [normalizePhoneKey(phone) || phone, phone])).values()];
  const emails = [...new Set([...lead.emails, work?.contactEmail || ''].filter(Boolean))];
  const events = [...lead.events].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  // Taking and giving back a company is bookkeeping; the history shows calls, notes and changes.
  const history = events.filter(event => event.eventType !== 'claimed' && event.eventType !== 'released');
  // Unanswered calls say nothing about what was agreed, so the last real talk is shown.
  // A result that was corrected later was never said, so the correction stands in for it.
  const results = events.filter(event => event.outcome && (event.eventType === 'outcome_saved' || event.meta?.correction));
  const talk = results.find((event, index) => !results[index - 1]?.meta?.correction && event.outcome !== 'არ უპასუხა' && event.outcome !== 'არასწორი ნომერი');
  const lastCall = events.find(event => event.eventType === 'outcome_saved');
  const closed = !!draft.outcome && CLOSED_OUTCOMES.has(draft.outcome);
  const [allOthers, setAllOthers] = useState(false);
  const others = allOthers ? lead.duplicatePhoneCompanies : lead.duplicatePhoneCompanies.slice(0, 3);
  const warned = lead.duplicatePhoneCompanies.some(item => duplicateAlarm(item, actor));
  // The vacancy named in the opening line, so it can be looked at during the call.
  const spoken = lead.vacancies.find(job => job.active && job.title === lead.mainVacancy);
  const daysLeft = lead.nearestDeadline ? daysBetweenYmd(tbilisiDateString(), lead.nearestDeadline) : null;
  const formRef = useRef<HTMLFormElement>(null), resultRef = useRef<HTMLElement>(null);
  // On a phone the result is below the fold: one button leads there until it comes into view.
  const [far, setFar] = useState(false);
  useEffect(() => {
    const target = resultRef.current;
    if (!target) return;
    const observer = new IntersectionObserver(([entry]) => setFar(!entry.isIntersecting && entry.boundingClientRect.top > 0), { rootMargin: '0px 0px -120px 0px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  // Without a number there is no call that could go unanswered.
  const noNumber = !phones.length && !draft.extraPhone.trim();
  const impossible = (outcome: CallOutcome) => noNumber && (outcome === 'არ უპასუხა' || outcome === 'არასწორი ნომერი');
  const soonest = isoToTbilisiLocalInput(new Date(now).toISOString());
  function pick(outcome: CallOutcome) {
    if (impossible(outcome)) return;
    const followupAt = CLOSED_OUTCOMES.has(outcome) ? '' : draft.followupAt || (outcome === 'არ უპასუხა' ? suggestNoAnswerFollowup() : atHour(1, 10));
    onDraft({ outcome, followupAt, ...(outcome === 'პრეზენტაცია უნდა' && !draft.nextStep ? { nextStep: 'პრეზენტაციის გაგზავნა' } : {}) });
    // What the answer asks for next comes into view, clear of the save bar.
    window.setTimeout(() => document.getElementById('cw-note')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 50);
  }
  function correct() {
    if (!work?.outcome) return;
    onDraft({ correction: true, outcome: work.outcome, rejectionReason: work.rejectionReason, followupAt: isoToTbilisiLocalInput(work.followupAt), nextStep: work.nextStep, note: work.note });
    resultRef.current?.scrollIntoView({ behavior: 'smooth' });
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { if (dirty && !busy && !readOnly) { event.preventDefault(); onSave(!draft.correction && !event.shiftKey); } return; }
      if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || busy || readOnly || (event.target as HTMLElement).closest('input, textarea, select')) return;
      const outcome = CALL_OUTCOMES[Number(/^(?:Digit|Numpad)(\d)$/.exec(event.code)?.[1] ?? 0) - 1];
      if (outcome) { event.preventDefault(); pick(outcome); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return <div className="cw-company">
    <header className="cw-band">
      <button type="button" className="cw-back" onClick={onBack}><ArrowLeft size={18} aria-hidden="true" />უკან</button>
      <span className={`cw-band-icon cw-tone-${mark.tone}`}><MarkIcon size={22} aria-hidden="true" /></span>
      <div className="cw-band-text"><p>{[mark.label, work?.followupAt && !CLOSED_OUTCOMES.has(work.outcome as CallOutcome) ? nearTime(work.followupAt) : '', leadReason(lead)].filter(Boolean).join(' · ')}</p><h2>{lead.company}</h2></div>
      <div className="cw-band-actions">
        <button type="button" onClick={() => onCopy(window.location.href, 'ბმული დაკოპირდა.')}><Link2 size={17} aria-hidden="true" />ბმულის კოპირება</button>
        {mine && <button type="button" disabled={busy} onClick={onRelease}>{lastCall ? 'გათავისუფლება' : 'ზარი არ შედგა'}</button>}
        {taken && <><strong>მუშაობს: {work?.assignedActorLabel}</strong>{actor.role !== 'operator' && <button type="button" disabled={busy} onClick={() => onClaim(true)}>ჩემზე გადმოყვანა</button>}</>}
      </div>
    </header>

    {lead.duplicatePhoneCompanies.length > 0 && <aside className={`cw-known${warned ? ' is-warned' : ''}`} aria-label="რა ვიცით ამ კონტაქტზე">
      <strong>{duplicateHeading(lead.duplicatePhoneCompanies)}</strong>
      <ul>{others.map(other => <li key={`${other.employerKey}:${other.match}:${other.phone}`}>
        <div><b>{other.company}</b><span className={duplicateAlarm(other, actor) ? 'is-alarm' : ''}>{duplicateText(other, actor)}</span>{other.note && <q>{other.note}</q>}</div>
        {openLink(other.employerKey, 'ნახვა')}
      </li>)}</ul>
      {lead.duplicatePhoneCompanies.length > 3 && <button type="button" className="cw-link" onClick={() => setAllOthers(!allOthers)}>{allOthers ? 'ნაკლების ჩვენება' : `კიდევ ${lead.duplicatePhoneCompanies.length - 3} კომპანია`}</button>}
    </aside>}
    {blocked && <p className="cw-alert">კომპანიამ ითხოვა, აღარ დავურეკოთ. თუ ეს შეცდომითაა მონიშნული, ქვემოთ შედეგი გაასწორეთ.</p>}

    <div className="cw-columns">
      <div className="cw-steps">
        <section className="cw-card"><h3><i>1</i>{phones.length ? 'დაურეკეთ' : 'კონტაქტი'}</h3>
          <ul className="cw-contacts">
            {phones.map((phone, index) => <li key={phone} className={index ? '' : 'is-main'}><strong>{showPhone(phone)}</strong>
              {!index && work?.contactName && <span className="cw-person"><User size={16} aria-hidden="true" />{[work.contactName, work.contactRole].filter(Boolean).join(', ')}</span>}
              <span className="cw-contact-actions">
                <button type="button" className="cw-icon" aria-label={`ნომრის კოპირება: ${showPhone(phone)}`} title="ნომრის კოპირება" onClick={() => onCopy(phone, 'ნომერი დაკოპირდა.')}><Copy size={18} aria-hidden="true" /></button>
                {!blocked && !readOnly && !isPhoneBlocked(lead, phone) && /^5\d{8}$/.test(normalizePhoneKey(phone)) && <a className="cw-btn cw-wa" href={`https://wa.me/995${normalizePhoneKey(phone)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
                {!blocked && isPhoneBlocked(lead, phone) && <span className="cw-stop">ითხოვეს, აღარ დავურეკოთ</span>}
                {!blocked && !readOnly && !isPhoneBlocked(lead, phone) && <a className={`cw-btn${index ? '' : ' cw-btn--main'}`} href={telHref(phone)} onClick={onStart}><Phone size={17} aria-hidden="true" />დარეკვა</a>}
              </span></li>)}
            {emails.map(email => <li key={email}>{blocked ? <span>{email}</span> : <a href={`mailto:${email}`}>{email}</a>}<span className="cw-contact-actions"><button type="button" className="cw-icon" aria-label={`ელფოსტის კოპირება: ${email}`} title="ელფოსტის კოპირება" onClick={() => onCopy(email, 'ელფოსტა დაკოპირდა.')}><Copy size={18} aria-hidden="true" /></button></span></li>)}
            {!phones.length && emails.length > 0 && <li className="cw-muted">ტელეფონი არ აქვს. მისწერეთ, ან ნომერი თუ იპოვეთ, ქვემოთ ჩაწერეთ.</li>}
            {!phones.length && !emails.length && <li>კონტაქტი მითითებული არ არის. თუ იპოვით, ქვემოთ, საკონტაქტო პირში ჩაწერეთ.</li>}
          </ul>
        </section>

        <section className="cw-card"><h3><i>2</i>უთხარით</h3>
          {talk && <div className="cw-talk"><small>წინა საუბარი · {nearTime(talk.createdAt)} · {talk.actorName} · {outcomeLabel(talk.outcome!)}</small>{(talk.note || talk.rejectionReason) && <strong>{[talk.rejectionReason, talk.note].filter(Boolean).join('. ')}</strong>}</div>}
          <p className="cw-say">{[repeatedLine(talk?.outcome), openingLine(lead)].filter(Boolean).join(' ')}</p>
          {spoken && <p className="cw-spoken"><a href={spoken.url} target="_blank" rel="noopener noreferrer">ვაკანსიის ნახვა საიტზე</a></p>}
        </section>

        <section className="cw-card" ref={resultRef}><h3><i>3</i>ჩაინიშნეთ პასუხი{work?.outcome && !draft.correction && !readOnly && <button type="button" className="cw-link" onClick={correct}>ბოლო შედეგის გასწორება</button>}</h3>
          {draft.correction && <p className="cw-info">ბოლო შედეგს ასწორებთ. ეს ახალ ზარად არ ჩაითვლება. <button type="button" className="cw-link" onClick={onDiscard}>გაუქმება</button></p>}
          {readOnly && <p className="cw-info">ამ კომპანიაზე მუშაობს {work?.assignedActorLabel}. ჩანაწერის ნახვა შეგიძლიათ, შეცვლა არა.</p>}
          <form ref={formRef} onSubmit={(event: SyntheticEvent<HTMLFormElement>) => { event.preventDefault(); onSave(false); }}>
            <fieldset disabled={busy || readOnly}>
              <div className="cw-outcomes">{CALL_OUTCOMES.map((outcome, index) => { const look = outcomeLooks[outcome], Icon = look.icon; return <button type="button" key={outcome} title={`კლავიში ${index + 1}`} className={`cw-tone-${look.tone}`} aria-pressed={draft.outcome === outcome} disabled={impossible(outcome)} onClick={() => pick(outcome)}><span><Icon size={16} aria-hidden="true" /></span>{look.label}</button>; })}</div>
              {draft.outcome === 'უარი' && <fieldset className="cw-field"><legend>რატომ თქვა უარი?</legend><div className="cw-chips">{CALL_REJECTION_REASONS.map(reason => <button type="button" key={reason} aria-pressed={draft.rejectionReason === reason} onClick={() => onDraft({ rejectionReason: draft.rejectionReason === reason ? '' : reason })}>{reason}</button>)}</div></fieldset>}
              {draft.outcome === 'შეკვეთა / დათანხმდა' && <fieldset className="cw-field"><legend>რაზე დათანხმდა?</legend><div className="cw-chips">{agreements.map(([label, step]) => <button type="button" key={label} aria-pressed={draft.nextStep === step} onClick={() => onDraft({ nextStep: draft.nextStep === step ? '' : step })}>{label}</button>)}</div></fieldset>}
              {draft.outcome && !closed && <div className="cw-field"><label htmlFor="cw-followup">შემდეგი ზარი</label><div className="cw-when"><div className="cw-chips">{quickTimes.filter(([, value]) => value() > soonest).map(([label, value]) => <button type="button" key={label} aria-pressed={draft.followupAt === value()} onClick={() => onDraft({ followupAt: value() })}>{label}</button>)}</div>
                <input id="cw-followup" type="datetime-local" min={soonest} value={draft.followupAt} onChange={event => onDraft({ followupAt: event.target.value })} /></div></div>}
              <div className="cw-field"><label htmlFor="cw-note">შენიშვნა <small>(არასავალდებულო)</small></label><textarea id="cw-note" rows={3} value={draft.note} maxLength={10000} placeholder="რაზე შეთანხმდით, რა უთხარით" onChange={event => onDraft({ note: event.target.value })} /></div>
              <details className="cw-more" key={lead.employerKey}><summary>საკონტაქტო პირი და შემდეგი ნაბიჯი</summary><div className="cw-more-fields">
                <div className="cw-field"><label htmlFor="cw-name">სახელი</label><input id="cw-name" value={draft.contactName} maxLength={120} onChange={event => onDraft({ contactName: event.target.value })} /></div>
                <div className="cw-field"><label htmlFor="cw-role">თანამდებობა</label><input id="cw-role" value={draft.contactRole} maxLength={120} onChange={event => onDraft({ contactRole: event.target.value })} /></div>
                <div className="cw-field"><label htmlFor="cw-phone">დამატებითი ნომერი</label><input id="cw-phone" type="tel" value={draft.extraPhone} maxLength={40} onChange={event => onDraft({ extraPhone: event.target.value })} /></div>
                <div className="cw-field"><label htmlFor="cw-email">ელფოსტა</label><input id="cw-email" type="email" value={draft.contactEmail} maxLength={254} onChange={event => onDraft({ contactEmail: event.target.value })} /></div>
                <div className="cw-field cw-wide"><label htmlFor="cw-step">შემდეგი ნაბიჯი</label><input id="cw-step" value={draft.nextStep} maxLength={2000} placeholder="მაგ. პრეზენტაციის გაგზავნა" onChange={event => onDraft({ nextStep: event.target.value })} /></div>
                <label className="cw-check cw-wide"><input type="checkbox" checked={draft.isUrgent} onChange={event => onDraft({ isUrgent: event.target.checked })} />სასწრაფოდ ეძებს თანამშრომელს</label>
              </div></details>
            </fieldset>
            {dirty && !readOnly ? <div className="cw-save">
              {!draft.correction && <button type="button" className="cw-btn cw-btn--main" title="Ctrl + Enter" disabled={busy} onClick={() => onSave(true)}>{busy ? 'ინახება…' : 'შენახვა და შემდეგი'}</button>}
              <button type="submit" className={`cw-btn${draft.correction ? ' cw-btn--main' : ''}`} title={draft.correction ? 'Ctrl + Enter' : 'Ctrl + Shift + Enter'} disabled={busy}>შენახვა</button>
              <button type="button" className="cw-link cw-cancel" aria-label="გაუქმება" disabled={busy} onClick={onDiscard}><span>გაუქმება</span><X size={20} aria-hidden="true" /></button>
            </div> : dirty ? <div className="cw-save">
              {draft.note.trim() && <button type="button" className="cw-btn" onClick={() => onCopy(draft.note, 'ტექსტი დაკოპირდა.')}>ტექსტის კოპირება</button>}
              <button type="button" className="cw-btn" onClick={onDiscard}>ჩემი ჩანაწერის წაშლა</button>
            </div> : !readOnly && far && <button type="button" className="cw-btn cw-btn--main cw-jump" onClick={() => resultRef.current?.scrollIntoView({ behavior: 'smooth' })}>პასუხის ჩანიშვნა</button>}
          </form>
          {!readOnly && <p className="cw-keys"><kbd>1</kbd>–<kbd>8</kbd> პასუხი <kbd>Ctrl</kbd> + <kbd>Enter</kbd> შენახვა და შემდეგი <kbd>N</kbd> შემდეგი კომპანია <kbd>J</kbd> <kbd>K</kbd> სიაში ქვემოთ და ზემოთ <kbd>/</kbd> ძებნა</p>}
        </section>
      </div>

      <aside className="cw-side">
        {work?.outcome === 'შეკვეთა / დათანხმდა' && work.nextStep && <section className="cw-card"><h3>გასაკეთებელია</h3><p>{work.nextStep}</p><button type="button" className="cw-btn" disabled={busy || readOnly} onClick={onSent}>გაკეთებულია</button></section>}
        <section className="cw-card"><h3>ვის ეძებენ</h3>
          {lead.vacanciesLoaded === false && lead.totalJobsCount > 0 && (vacanciesFailed ? <p className="cw-muted">ვაკანსიები ვერ ჩაიტვირთა. <button type="button" className="cw-link" onClick={onRetryVacancies}>ხელახლა ცდა</button></p> : <p className="cw-muted">ვაკანსიები იტვირთება…</p>)}
          {!lead.activeJobsCount && <p className="cw-muted">აქტიური ვაკანსია აღარ აქვს.</p>}
          <ul className="cw-jobs">{lead.vacancies.slice(0, 12).map(job => <li key={job.id}><a href={job.url} target="_blank" rel="noopener noreferrer">{job.title}</a><small>{[job.city, job.source, job.datePosted && adminDate(job.datePosted), !job.active && 'დახურული'].filter(Boolean).join(' · ')}</small></li>)}</ul>
          {lead.vacancies.length > 12 && <p className="cw-muted">და კიდევ {lead.vacancies.length - 12}</p>}
        </section>
        {history.length > 0 && <section className="cw-card"><h3>აქამდე რა მოხდა</h3><ol className="cw-history">{history.map(event => <li key={event.id} className={event.outcome ? `cw-tone-${outcomeLooks[event.outcome].tone}` : ''}><b>{event.meta?.correction ? `შედეგი გასწორდა: ${event.outcome ? outcomeLabel(event.outcome) : ''}` : event.eventType === 'outcome_saved' && event.outcome ? outcomeLabel(event.outcome) : typeof event.meta?.done === 'string' ? `გაკეთებულია: ${event.meta.done}` : event.eventType === 'note_updated' && !event.note ? 'მონაცემები შეიცვალა' : eventNames[event.eventType]}{event.rejectionReason && `: ${event.rejectionReason}`}</b>{event.note && <p>{event.note}</p>}{event.followupAt && <p>შემდეგი ზარი: {adminTime(event.followupAt)}</p>}<small>{adminTime(event.createdAt)} · {event.actorName}</small></li>)}</ol></section>}
        <section className="cw-card"><h3>კომპანია JOBX-ზე</h3>
          <div className="cw-figures"><div><b>{lead.views30d}</b><span>ნახვა, 30 დღე</span></div>{daysLeft !== null && <div><b>{daysLeft ? `${daysLeft} დღე` : 'დღეს'}</b><span>ვადამდე</span></div>}</div>
          <dl><dt>დარეკილია</dt><dd>{work?.attemptCount ? `${work.attemptCount}-ჯერ` : 'ჯერ არა'}</dd><dt>ანგარიში</dt><dd>{lead.accountUnverified ? 'დაუდასტურებელი' : lead.hasCompanyAccount ? 'აქვს' : 'არ აქვს'}</dd>
            {lead.unpaidInvoice && <><dt>გადაუხდელი</dt><dd>{placementNames[lead.unpaidInvoice]}</dd></>}{lead.paidInvoices > 0 && <><dt>გადახდილი ინვოისი</dt><dd>{lead.paidInvoices}</dd></>}
            <dt>ტიპი</dt><dd>{entityNames[lead.entityType]}</dd><dt>წყარო</dt><dd>{lead.sourceLabels.join(', ') || '—'}</dd>{work?.emailOutreachSentAt && <><dt>წერილი</dt><dd>{adminDate(work.emailOutreachSentAt)}</dd></>}</dl>
        </section>
        <section className="cw-card"><h3>პირობები და ფასები</h3><p className="cw-pre">{hint || terms}</p></section>
      </aside>
    </div>
  </div>;
}
