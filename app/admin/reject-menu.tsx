'use client';
import { useId, useRef, useState } from 'react';
import { senderBlocks } from '@/lib/submission-block';
import { rejectionGuidance, rejectionLabels, rejectionReasons, rejectionSchema, type RejectionReason } from '@/lib/job-rejection';

export type Rejection = { reason: RejectionReason; note: string; spam?: boolean };

export function RejectMenu({ disabled, sender, onReject }: {
  disabled?: boolean;
  /** Who sent the vacancy; without an address there is nobody to block. */
  sender?: string | null;
  onReject: (value: Rejection) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<RejectionReason>('incomplete');
  const [note, setNote] = useState('');
  const [spam, setSpam] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const blocks = senderBlocks(sender ?? '');
  function close() { setOpen(false); trigger.current?.focus(); }
  return <div className="admin-reject" onKeyDown={event => {
    if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(); }
  }}>
    <button ref={trigger} type="button" className="ds-btn ds-btn--danger ds-btn--sm" disabled={disabled || busy} aria-expanded={open} aria-controls={id} onClick={() => { setOpen(!open); setError(''); }}>უარყოფა</button>
    {open && <div id={id} className="admin-reject-menu" role="group" aria-label="უარყოფის მიზეზი">
      {!!blocks.length && <label className="admin-reject-spam">
        <input type="checkbox" autoFocus checked={spam} disabled={busy} onChange={event => { setSpam(event.target.checked); setError(''); }} />
        <span><strong>სპამია, გამომგზავნი დაიბლოკოს</strong><small>{spam ? `ვაკანსიას აღარ მივიღებთ მისამართიდან ${blocks[0]}${blocks[1] ? ` და ყველა სხვა მისამართიდან @${blocks[1]}` : ''}. უარყოფის წერილი არ გაიგზავნება.` : blocks[0]}</small></span>
      </label>}
      {!spam && <fieldset className="admin-reject-reasons" disabled={busy}>
        <legend>მიზეზი</legend>
        <div>{rejectionReasons.map((value, index) => <label key={value} className="admin-reject-reason">
          <input type="radio" name={`${id}-reason`} value={value} checked={reason === value} autoFocus={index === 0 && !blocks.length} onChange={() => setReason(value)} />
          <span>{rejectionLabels[value]}</span>
        </label>)}</div>
        <p className="admin-reject-guidance">კომპანია მიიღებს: {rejectionGuidance[reason]}</p>
      </fieldset>}
      {!spam && <label>შენიშვნა{reason === 'other' ? ' (სავალდებულო)' : ' (არასავალდებულო)'}<textarea value={note} maxLength={500} required={reason === 'other'} disabled={busy} onChange={event => setNote(event.target.value)} /></label>}
      {error && <p role="alert">{error}</p>}
      <div className="admin-quick-buttons"><button type="button" className="ds-btn ds-btn--danger ds-btn--sm" disabled={disabled || busy} onClick={async () => {
        const parsed = rejectionSchema.safeParse(spam ? { reason: 'rules', note: 'სპამი' } : { reason, note });
        if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
        setBusy(true); setError('');
        try { await onReject(spam ? { ...parsed.data, spam } : parsed.data); close(); } catch (e) { setError(e instanceof Error ? e.message : 'უარყოფა ვერ მოხერხდა.'); } finally { setBusy(false); }
      }}>{spam ? 'უარყოფა და დაბლოკვა' : 'უარყოფა'}</button><button type="button" className="ds-btn ds-btn--ghost ds-btn--sm" disabled={busy} onClick={close}>გაუქმება</button></div>
    </div>}
  </div>;
}

export function QuickModeration({ onPublish, onReject, sender, disabled, unpaid }: {
  /** Opens the confirmation; nothing is published by this click alone. */
  onPublish: () => void;
  onReject: (value: Rejection) => Promise<void>;
  sender?: string | null;
  disabled?: boolean;
  /** Its paid package is not settled yet, so publishing waits for the payment. */
  unpaid?: boolean;
}) {
  return <div className="admin-quick-moderation">
    <div className="admin-quick-buttons">
      <button type="button" className="ds-btn ds-btn--primary ds-btn--sm" disabled={disabled || unpaid} onClick={onPublish}>გამოქვეყნება</button>
      <RejectMenu disabled={disabled} sender={sender} onReject={onReject} />
      {unpaid && <small className="admin-quick-note">ჯერ ინვოისის გადახდა დაადასტურე ან პაკეტი შეცვალე: გახსენი განაცხადი.</small>}
    </div>
  </div>;
}
