'use client';
import { useEffect, useState } from 'react';
import { Phone, RefreshCw, Building2, ArrowRight, Check } from 'lucide-react';
import {
  fixture,
  startWork,
  saveWork,
  simulateRefresh,
  pending,
  dueToday,
  offsetDate,
  outcomes,
  type State,
  type Work,
  type Outcome,
} from './model';
import './queue.css';
const KEY = 'jobx-local-call-queue-v1';
const tabs = ['ახალი კომპანიები', 'მუშაობაში', 'დღეს გადასარეკი', 'ყველა'];
const date = (s: string) =>
  new Date(s).toLocaleDateString('ka-GE', { day: 'numeric', month: 'short' });
export default function Queue() {
  const [state, setState] = useState<State>();
  const [tab, setTab] = useState(0);
  const [recent, setRecent] = useState(false);
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('');
  const [storageError, setStorageError] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const raw = localStorage.getItem(KEY);
        const value = raw ? JSON.parse(raw) : null;
        setState(
          value?.version === 1 && Array.isArray(value.leads) && value.work
            ? value
            : fixture(),
        );
      } catch {
        setState(fixture());
        setMessage('შენახული ნიმუში ვერ ჩაიტვირთა.');
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  function update(next: State) {
    setState(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
      setStorageError('');
    } catch {
      setStorageError(
        'ბრაუზერში შენახვა ვერ მოხერხდა — ცვლილება მხოლოდ ამ გვერდზეა.',
      );
    }
  }
  if (!state)
    return (
      <main className="cq">
        <p>რიგი იტვირთება…</p>
      </main>
    );
  const matchesTab = (id: string, index: number) =>
    index === 0
      ? !state.work[id]
      : index === 1
        ? pending(state.work[id])
        : index === 2
          ? dueToday(state.work[id])
          : true;
  const shown = state.leads.filter(
    (l) =>
      matchesTab(l.id, tab) &&
      (!recent || l.jobs.some((j) => j.published >= offsetDate(-6))) &&
      `${l.company} ${l.phone}`.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <main className="cq">
      <header className="cq-top">
        <strong>
          JOBX <span>ადმინისტრაცია / ლოკალური ნიმუში</span>
        </strong>
        <span className="cq-demo">საცდელი მონაცემები</span>
      </header>
      <div className="cq-heading">
        <div>
          <h1>ზარების რიგი</h1>
          <p>კომპანიები, ზარების შედეგები და დაგეგმილი გადარეკვები.</p>
        </div>
        <button
          className="cq-button"
          disabled={state.refreshed}
          onClick={() => {
            update(simulateRefresh(state));
            setMessage(
              'სიმულაცია დასრულდა: „ალფა სტუდიოს“ ვაკანსიები დაიხურა, დაემატა კომპანია. დაწყებული სამუშაო შენარჩუნებულია.',
            );
          }}
        >
          <RefreshCw size={16} />
          {state.refreshed ? 'განახლება ნაჩვენებია' : 'განახლების სიმულაცია'}
        </button>
      </div>
      <aside className="cq-notice">
        <Check size={18} />
        <div>
          <strong>დაწყებული სამუშაო ცალკე ინახება</strong>
          <p>
            ვაკანსიის დახურვა არ შლის ზარის შედეგს, ჩანაწერს ან გადასარეკ დროს.
            სცადეთ „ალფა სტუდიოზე“ მუშაობის დაწყება და განახლების სიმულაცია.
          </p>
        </div>
      </aside>
      <nav className="cq-tabs" aria-label="ზარების რიგის ხედები">
        {tabs.map((t, i) => (
          <button key={t} aria-pressed={tab === i} onClick={() => setTab(i)}>
            {t}
            <span>{state.leads.filter((l) => matchesTab(l.id, i)).length}</span>
          </button>
        ))}
      </nav>
      <div className="cq-toolbar">
        <input
          aria-label="კომპანიის ან ნომრის ძებნა"
          placeholder="კომპანია ან ტელეფონი"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <label>
          <input
            type="checkbox"
            checked={recent}
            onChange={(e) => setRecent(e.target.checked)}
          />{' '}
          ბოლო 7 დღეში გამოქვეყნებული
        </label>
        <span>{shown.length} კომპანია</span>
      </div>
      {storageError && <output className="cq-feedback">{storageError}</output>}
      {message && <output className="cq-feedback">{message}</output>}
      <div className="cq-list">
        {shown.map((lead) => {
          const work = state.work[lead.id];
          const active = lead.jobs.filter((j) => j.active).length;
          const latest = [...lead.jobs].sort((a, b) =>
            b.published.localeCompare(a.published),
          )[0];
          const duplicates = state.leads.filter(
            (l) => l.id !== lead.id && l.phone && l.phone === lead.phone,
          );
          return (
            <article className="cq-card" key={lead.id}>
              <div className="cq-row">
                <div className="cq-company">
                  <div className="cq-icon">
                    <Building2 size={21} />
                  </div>
                  <div>
                    <h2>{lead.company}</h2>
                    <span className="cq-muted">
                      {lead.phone || 'ტელეფონი არ არის მითითებული'}
                    </span>
                  </div>
                </div>
                <div className="cq-facts">
                  <span>
                    ბოლო გამოქვეყნება <b>{date(latest.published)}</b>
                  </span>
                  <span>
                    ვადა <b>{date(latest.deadline)}</b>
                  </span>
                  <span className={active ? 'cq-badge' : 'cq-closed'}>
                    {active ? `${active} აქტიური` : 'ვაკანსიები დახურულია'}
                  </span>
                </div>
                <div className="cq-actions">
                  {work ? (
                    <span className="cq-status">
                      {pending(work) ? 'მუშაობაში · მე' : 'დასრულებული'}
                      {work.outcome && <small>{work.outcome}</small>}
                    </span>
                  ) : (
                    <button
                      className="cq-button cq-primary"
                      onClick={() => {
                        update(startWork(state, lead.id));
                        setTab(1);
                        setMessage(`${lead.company} გადავიდა „მუშაობაში“.`);
                      }}
                    >
                      ვიწყებ მუშაობას <ArrowRight size={15} />
                    </button>
                  )}
                  {lead.phone && work?.outcome !== 'აღარ დავუკავშირდეთ' && (
                    <a
                      className="cq-button"
                      href={`tel:${lead.phone.replaceAll(' ', '')}`}
                      aria-label={`${lead.company} — დარეკვა`}
                    >
                      <Phone size={15} />
                      დარეკვა
                    </a>
                  )}
                </div>
              </div>
              <div className="cq-reason">
                {dueToday(work)
                  ? 'პრიორიტეტი: დაგეგმილი ან ვადაგადაცილებული გადარეკვა'
                  : latest.published >= offsetDate(-6)
                    ? 'რიგშია: გამოქვეყნდა ბოლო 7 დღეში'
                    : 'რიგშია: წინა პერიოდის განცხადება'}
                {work?.followup && (
                  <span>გადასარეკი: {work.followup.replace('T', ' ')}</span>
                )}
              </div>
              {duplicates.length > 0 && (
                <p className="cq-warning">
                  საერთო ნომერი: {duplicates.map((d) => d.company).join(', ')} —
                  დაკავშირებამდე გადაამოწმეთ.
                </p>
              )}
              {work && (
                <WorkForm
                  key={`${lead.id}-${work.history.length}`}
                  work={work}
                  onSave={(values) => {
                    update(saveWork(state, lead.id, values));
                    setMessage(
                      `${lead.company} — შედეგი შენახულია ამ ბრაუზერში.`,
                    );
                  }}
                />
              )}
              <details className="cq-details">
                <summary>
                  ვაკანსიები ({lead.jobs.length})
                  {work ? ` და ზარების ისტორია (${work.history.length})` : ''}
                </summary>
                <ul>
                  {lead.jobs.map((job, i) => (
                    <li key={i}>
                      <strong>{job.title}</strong>
                      <span>
                        {date(job.published)} → {date(job.deadline)} ·{' '}
                        {job.active ? 'აქტიური' : 'დახურული'}
                      </span>
                    </li>
                  ))}
                </ul>
                {work && (
                  <>
                    <h3>ზარების ისტორია</h3>
                    <ul>
                      {work.history.map((h, i) => (
                        <li key={i}>
                          <span>{new Date(h.at).toLocaleString('ka-GE')}</span>
                          <p>{h.text}</p>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </details>
            </article>
          );
        })}
      </div>
      {!shown.length && (
        <div className="cq-empty">
          <Building2 size={28} />
          <h2>ამ ხედში კომპანია არ არის</h2>
          <p>აირჩიეთ სხვა ჩანართი ან შეცვალეთ ფილტრი.</p>
          <button
            className="cq-button"
            onClick={() => {
              setTab(3);
              setRecent(false);
              setQuery('');
            }}
          >
            ყველა კომპანიის ნახვა
          </button>
        </div>
      )}
      <footer className="cq-footer">
        მხოლოდ ამ ბრაუზერის საცდელი ჩანაწერები. ნომრები გამოგონილია. „დარეკვა“
        შედეგს არ ინახავს. რამდენიმე ოპერატორის ერთდროული მუშაობა ამ ნიმუშში არ
        არის განხორციელებული.
      </footer>
    </main>
  );
}
function WorkForm({
  work,
  onSave,
}: {
  work: Work;
  onSave: (v: Pick<Work, 'outcome' | 'followup' | 'note'>) => void;
}) {
  const [outcome, setOutcome] = useState<Outcome | ''>(work.outcome || '');
  const [followup, setFollowup] = useState(work.followup);
  const [note, setNote] = useState(work.note);
  const closed = outcome === 'უარი' || outcome === 'აღარ დავუკავშირდეთ';
  return (
    <form
      className="cq-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ outcome: outcome || undefined, followup, note });
      }}
    >
      <label>
        ზარის შედეგი
        <select
          required
          value={outcome}
          onChange={(e) => setOutcome(e.target.value as Outcome)}
        >
          <option value="">აირჩიეთ შედეგი</option>
          {outcomes.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      </label>
      <label>
        გადასარეკი დრო
        <input
          type="datetime-local"
          disabled={closed}
          required={outcome === 'გადასარეკია'}
          value={closed ? '' : followup}
          onChange={(e) => setFollowup(e.target.value)}
        />
      </label>
      <div className="cq-quick">
        <button
          type="button"
          disabled={closed}
          onClick={() => setFollowup(`${offsetDate(0)}T18:00`)}
        >
          დღეს
        </button>
        <button
          type="button"
          disabled={closed}
          onClick={() => setFollowup(`${offsetDate(1)}T10:00`)}
        >
          ხვალ
        </button>
        <button
          type="button"
          disabled={!followup || closed}
          onClick={() => setFollowup('')}
        >
          გასუფთავება
        </button>
      </div>
      <details className="cq-note">
        <summary>მოკლე ჩანაწერი {note ? '•' : ''}</summary>
        <textarea
          aria-label="მოკლე ჩანაწერი"
          maxLength={500}
          rows={2}
          placeholder="საუბრის მნიშვნელოვანი დეტალი (არასავალდებულო)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </details>
      <button className="cq-button cq-primary" type="submit">
        შედეგის შენახვა
      </button>
    </form>
  );
}
