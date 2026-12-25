'use client';
import { useUi } from '@/app/ui-language';

import Image from 'next/image';
import { createPortal, flushSync } from 'react-dom';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  accentPresets,
  textPresets,
  contrastRatio,
  cvFonts,
  photoShapes,
  sampleCv,
  cvProgress,
  clearCv,
  cvLanguages,
  cvTemplates,
  cvText,
  downloadCv,
  emptyCv,
  formatPeriod,
  languageLevels,
  newId,
  readCv,
  writeCv,
  type Cv,
  type LanguageLevel,
} from '../../lib/cv';
import { track } from '../../lib/analytics-client';
import { createResumeSync, savedResumeIdentity } from '../../lib/resume-client';
import { PhotoEditor } from './photo-editor';
import { SelectField } from '../select-field';
import { SkeletonRows } from '../skeleton';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Phone,
  Mail,
  MapPin,
  Link,
  ChevronUp,
  ChevronDown,
  Trash2,
  Plus,
  Check,
  Download,
  ImagePlus,
  Pencil,
  X,
  RotateCcw,
} from 'lucide-react';

function Field({
  label,
  hint,
  value,
  onChange,
  placeholder,
  maxLength,
  type = 'text',
  multiline = false,
  disabled = false,
  wide = false,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  maxLength: number;
  type?: string;
  multiline?: boolean;
  disabled?: boolean;
  wide?: boolean;
}) {
  const props = {
    value,
    placeholder,
    maxLength,
    disabled,
    onChange: (
      event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => onChange(event.target.value),
  };
  return (
    <label className={`cv-field${wide ? ' cv-wide' : ''}`}>
      <span>{label}</span>
      {multiline ? <textarea {...props} /> : <input {...props} type={type} />}
      {hint && <small>{hint}</small>}
    </label>
  );
}

const monthNames = [
  'იანვარი',
  'თებერვალი',
  'მარტი',
  'აპრილი',
  'მაისი',
  'ივნისი',
  'ივლისი',
  'აგვისტო',
  'სექტემბერი',
  'ოქტომბერი',
  'ნოემბერი',
  'დეკემბერი',
];
const thisYear = new Date().getFullYear();
const yearOptions = Array.from({ length: 61 }, (_, i) => String(thisYear - i));
/* An empty first entry clears the half, as the old select's first option did. */
const monthOptions = [
  { value: '', label: 'თვე' },
  ...monthNames.map((name, i) => ({
    value: String(i + 1).padStart(2, '0'),
    label: name,
  })),
];
const yearChoices = [{ value: '', label: 'წელი' }, ...yearOptions];

/* The browser's month input shows an English calendar and a "--------- ----" mask. Two
   Georgian dropdowns say the same thing plainly. The stored value stays YYYY-MM, and a half
   choice is held here until both halves exist, so the saved record is never half a date. */
function MonthField({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const { ui } = useUi();
  const [draft, setDraft] = useState(() => {
    const [year = '', month = ''] = value.split('-');
    return { year, month };
  });
  // A complete draft with an empty value means the record was cleared from outside.
  const [year, month] = value
    ? value.split('-')
    : draft.year && draft.month
      ? ['', '']
      : [draft.year, draft.month];
  function set(next: { year: string; month: string }) {
    setDraft(next);
    onChange(next.year && next.month ? `${next.year}-${next.month}` : '');
  }
  return (
    <fieldset className="cv-field cv-month" disabled={disabled}>
      <legend>{label}</legend>
      <div>
        <SelectField
          label={ui('{0}: თვე', [label])}
          placeholder={ui('თვე')}
          value={month}
          disabled={disabled}
          options={monthOptions}
          onChange={(value) => set({ year, month: value })}
        />
        <SelectField
          label={ui('{0}: წელი', [label])}
          placeholder={ui('წელი')}
          value={year}
          disabled={disabled}
          options={yearChoices}
          onChange={(value) => set({ year: value, month })}
        />
      </div>
    </fieldset>
  );
}

/* A native colour input renders as a bare square that reads as a stray block. It stays the
   control — invisible, over the swatch — so the platform picker still opens. */
function CustomColor({
  label,
  value,
  active,
  onChange,
}: {
  label: string;
  value: string;
  active: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <label
      className="cv-custom-color"
      title={label}
      data-active={active || undefined}
      style={{ '--swatch': value } as CSSProperties}
    >
      <span className="cv-custom-color-dot" aria-hidden="true">
        {active ? <Check size={16} /> : <Plus size={16} />}
      </span>
      <input
        type="color"
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function Section({
  title,
  children,
  open,
  complete,
  onToggle,
  id,
}: {
  title: string;
  children: ReactNode;
  open: boolean;
  complete: boolean;
  onToggle: () => void;
  id: string;
}) {
  return (
    <section className="cv-section">
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`cv-section-${id}`}
          onClick={onToggle}
        >
          <span>{title}</span>
          {complete && (
            <Check className="cv-complete" size={20} aria-hidden="true" />
          )}
          <ChevronDown
            size={20}
            aria-hidden="true"
            className={open ? 'cv-chevron-open' : ''}
          />
        </button>
      </h2>
      <div id={`cv-section-${id}`} hidden={!open} className="cv-section-body">
        {children}
      </div>
    </section>
  );
}

function BulletLines({ text }: { text: string }) {
  const lines = text
    .split('\n')
    .map((line) => line.trim().replace(/^[•*–-]\s+/, ''))
    .filter(Boolean);
  return lines.length ? (
    <ul className="cv-document-bullets">
      {lines.map((line, i) => (
        <li key={i}>{line}</li>
      ))}
    </ul>
  ) : null;
}

export function CvSheet({
  cv,
  samplePhoto = false,
}: {
  cv: Cv;
  samplePhoto?: boolean;
}) {
  const photo = cv.photo || (samplePhoto ? '/cv-sample-photo.svg' : '');
  const t = cvText[cv.language];
  const experience = cv.experience.filter(
    (item) =>
      item.role || item.company || item.description || item.from || item.to,
  );
  const education = cv.education.filter(
    (item) =>
      item.degree || item.school || item.description || item.from || item.to,
  );
  const languages = cv.languages.filter((item) => item.name.trim());
  const levels = { a1: 1, a2: 2, b1: 3, b2: 4, c1: 5, c2: 5, native: 5 };
  return (
    <article
      className="cv-page"
      data-template={cv.template}
      data-font={cv.font}
      data-photo-shape={cv.photoShape}
      style={
        { '--cv-accent': cv.accent, '--cv-text': cv.textColor } as CSSProperties
      }
      lang={cv.language}
    >
      <footer className="cv-document-brand">jobx.ge</footer>
      <header className="cv-document-header">
        <div className="cv-identity">
          {cv.fullName && <p className="cv-person-name">{cv.fullName}</p>}
          {cv.title && <p className="cv-document-title">{cv.title}</p>}
        </div>
      </header>
      {photo &&
        (cv.showPhoto || (!cv.photo && samplePhoto)) &&
        cv.template !== 'compact' && (
          <div className="cv-document-photo">
            <Image src={photo} width={112} height={112} alt="" unoptimized />
          </div>
        )}
      <div className="cv-document-contact">
        {(
          [
            { key: 'phone', Icon: Phone },
            { key: 'email', Icon: Mail },
            { key: 'city', Icon: MapPin },
            { key: 'link', Icon: Link },
          ] as const
        ).map(
          ({ key, Icon }) =>
            cv[key] && (
              <div key={key}>
                <Icon size={13} aria-hidden="true" />
                {key === 'link' && /^https?:\/\//i.test(cv.link) ? (
                  <a href={cv.link} target="_blank" rel="noreferrer">
                    {cv.link}
                  </a>
                ) : (
                  <span>{cv[key]}</span>
                )}
              </div>
            ),
        )}
      </div>
      <div className="cv-document-main">
        {cv.summary.trim() && (
          <section>
            <h2>{t.summary}</h2>
            <p className="cv-document-summary">{cv.summary}</p>
          </section>
        )}
        {experience.length > 0 && (
          <section>
            <h2>{t.experience}</h2>
            {experience.map((item) => (
              <div className="cv-document-entry" key={item.id}>
                <div className="cv-entry-heading">
                  <div>
                    <h3>{item.role}</h3>
                    <p className="cv-organization">{item.company}</p>
                  </div>
                  <span className="cv-period">
                    {formatPeriod(
                      item.from,
                      item.to,
                      item.current,
                      cv.language,
                    )}
                  </span>
                </div>
                <BulletLines text={item.description} />
              </div>
            ))}
          </section>
        )}
        {education.length > 0 && (
          <section>
            <h2>{t.education}</h2>
            {education.map((item) => (
              <div className="cv-document-entry" key={item.id}>
                <div className="cv-entry-heading">
                  <div>
                    <h3>{item.degree}</h3>
                    <p className="cv-organization">{item.school}</p>
                  </div>
                  <span className="cv-period">
                    {formatPeriod(item.from, item.to, false, cv.language)}
                  </span>
                </div>
                <BulletLines text={item.description} />
              </div>
            ))}
          </section>
        )}
      </div>
      {cv.skills.length > 0 && (
        <section className="cv-document-skills">
          <h2>{t.skills}</h2>
          <ul>
            {cv.skills.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </section>
      )}
      {languages.length > 0 && (
        <section className="cv-document-languages">
          <h2>{t.languages}</h2>
          <ul>
            {languages.map((item) => (
              <li key={item.id}>
                <div>
                  <strong>{item.name}</strong>
                  <span>{t.languageLevels[item.level]}</span>
                </div>
                <div className="cv-language-dots" aria-hidden="true">
                  {Array.from({ length: 5 }, (_, i) => (
                    <i key={i} data-filled={i < levels[item.level]} />
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}

/** The phone's tabs; a wide screen shows all three at once. */
type CvView = 'form' | 'template' | 'preview';

function Preview({
  cv,
  samplePhoto,
  view,
}: {
  cv: Cv;
  samplePhoto: boolean;
  view: string;
}) {
  const { locale } = useUi();
  const container = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ scale: 0.65, height: 1123 });
  useEffect(() => {
    const outer = container.current,
      inner = paper.current;
    if (!outer || !inner) return;
    const measure = () => {
      const page = inner.querySelector('article');
      if (outer.clientWidth && page)
        setSize({
          scale: Math.min(1, outer.clientWidth / 794),
          height: Math.max(1123, page.scrollHeight),
        });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(outer);
    if (inner.firstElementChild) observer.observe(inner.firstElementChild);
    measure();
    return () => observer.disconnect();
  }, [cv, view]);
  return (
    <aside className="cv-preview" aria-label={cvText[locale].preview}>
      <div className="cv-preview-heading">
        <span>{cvText[locale].preview}</span>
        <span>A4</span>
      </div>
      <div
        ref={container}
        className="cv-preview-viewport"
        style={
          {
            '--cv-scale': size.scale,
            height: size.height * size.scale,
          } as CSSProperties
        }
      >
        <div ref={paper} className="cv-preview-paper">
          <CvSheet cv={cv} samplePhoto={samplePhoto} />
          {size.height > 1123 && (
            <div className="cv-page-break">{cvText[locale].pageBreak}</div>
          )}
        </div>
      </div>
    </aside>
  );
}

type CvSection =
  | 'contact'
  | 'summary'
  | 'experience'
  | 'education'
  | 'skills'
  | 'languages';

function hasCvContent(cv: Cv): boolean {
  return (
    [
      cv.fullName,
      cv.title,
      cv.phone,
      cv.email,
      cv.city,
      cv.link,
      cv.summary,
      cv.photo,
    ].some((value) => value.trim()) ||
    cv.experience.some(
      (item) =>
        [item.company, item.role, item.description, item.from, item.to].some(
          (value) => value.trim(),
        ) || item.current,
    ) ||
    cv.education.some((item) =>
      [item.school, item.degree, item.description, item.from, item.to].some(
        (value) => value.trim(),
      ),
    ) ||
    cv.skills.some((value) => value.trim()) ||
    cv.languages.some((item) => item.name.trim())
  );
}

export function CvBuilder() {
  const { ui, locale } = useUi();
  const [printing, setPrinting] = useState(false);
  const [cv, setCv] = useState<Cv>(() => emptyCv());
  const [mounted, setMounted] = useState(false);
  const [view, setView] = useState<CvView>('form');
  const layout = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [skill, setSkill] = useState('');
  const [photoSource, setPhotoSource] = useState<File | string | null>(null);
  const [openSection, setOpenSection] = useState<CvSection | ''>('contact');
  const dirty = useRef(false);
  const resumeSync = useRef<ReturnType<typeof createResumeSync> | null>(null);

  /* How far this CV gets, in step names and nothing else. The counts describe
     sections and choices, never the person filling them in. No text, photo,
     id or session is sent, so a person is never followed between steps —
     only the steps are counted. */
  const sent = useRef(new Set<string>());
  const lastSection = useRef<CvSection>('contact');
  const printed = useRef(false);
  const once = useCallback((value: string) => {
    if (sent.current.has(value)) return;
    sent.current.add(value);
    track('resume', value);
  }, []);

  useEffect(() => {
    try {
      // Every print saves again; the step is counted once per visit, like the others.
      resumeSync.current = createResumeSync(window.localStorage, fetch, (ok) =>
        once(ok ? 'stored' : 'store_failed'),
      );
    } catch {
      return;
    }
    const retry = () => {
      void resumeSync.current?.retry();
    };
    retry();
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [once]);

  useEffect(() => {
    once('opened');
    const leave = () => {
      if (!sent.current.has('started') || printed.current) return;
      if (sent.current.has('left')) return;
      sent.current.add('left');
      once(`left_${lastSection.current}`);
    };
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, [once]);

  useEffect(() => {
    if (view === 'preview') once('preview');
  }, [view, once]);

  function toggleSection(section: CvSection) {
    const next = openSection === section ? '' : section;
    if (next) {
      lastSection.current = next;
      once(`section_${next}`);
    }
    setOpenSection(next);
  }

  const t = cvText[locale];

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const stored = readCv(window.localStorage);
        setCv(stored ?? emptyCv(locale));
        // A visit that resumes a filled CV is a started one, so its later
        // print or leaving counts against a start rather than against nothing.
        if (stored && hasCvContent(stored)) once('started');
      } catch {
        // A browser that refuses storage loses the CV on reload; worth knowing how often.
        once('storage_error');
        setError(cvText[locale].storageError);
      }
      setMounted(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [once, locale]);

  useEffect(() => {
    if (!mounted || !dirty.current) return;
    const timer = window.setTimeout(() => {
      try {
        writeCv(window.localStorage, cv);
        setStatus(cvText[locale].saved);
      } catch {
        once('storage_error');
        setError(cvText[locale].storageError);
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [cv, mounted, once, locale]);

  useEffect(() => {
    let scrollBeforePrint = 0;
    const beforePrint = () => {
      scrollBeforePrint = window.scrollY;
      // Chromium offsets fixed print footers when printing a scrolled long preview.
      window.scrollTo({ top: 0, behavior: 'instant' });
      flushSync(() => setPrinting(true));
    };
    const afterPrint = () => {
      setPrinting(false);
      requestAnimationFrame(() =>
        window.scrollTo({ top: scrollBeforePrint, behavior: 'instant' }),
      );
    };
    window.addEventListener('beforeprint', beforePrint);
    window.addEventListener('afterprint', afterPrint);
    return () => {
      window.removeEventListener('beforeprint', beforePrint);
      window.removeEventListener('afterprint', afterPrint);
    };
  }, []);

  /** Another tab starts at its top, not where the last one was scrolled to. */
  function showView(next: CvView) {
    flushSync(() => setView(next));
    // The language or the save buttons stand above the layout, unless the tab has neither.
    const top = toolbar.current?.offsetHeight ? toolbar.current : layout.current;
    if (top && top.getBoundingClientRect().top < 128)
      top.scrollIntoView({ block: 'start' });
  }

  function printCv() {
    void resumeSync.current?.save(cv);
    printed.current = true;
    once('printed');
    flushSync(() => setPrinting(true));
    window.requestAnimationFrame(() => {
      downloadCv(cv.fullName);
    });
  }

  function update(patch: Partial<Cv>) {
    const appearanceKeys = [
      'template',
      'accent',
      'textColor',
      'font',
      'photoShape',
      'showPhoto',
      'language',
      'listed',
    ];
    if (
      Object.keys(patch).some((key) => !appearanceKeys.includes(key)) &&
      !hasCvContent(cv) &&
      hasCvContent({ ...cv, ...patch })
    )
      once('started');
    for (const [key, value] of [
      ['accent', 'style_accent'],
      ['textColor', 'style_text'],
      ['font', 'style_font'],
      ['photoShape', 'style_photo_shape'],
    ] as const) {
      if (patch[key] !== undefined && patch[key] !== cv[key]) once(value);
    }
    if (patch.photo !== undefined && patch.photo !== cv.photo) {
      once(patch.photo ? 'photo_added' : 'photo_removed');
    }
    if (patch.language !== undefined && patch.language !== cv.language) {
      track('resume', `language_${patch.language}`);
    }
    dirty.current = true;
    setStatus('');
    setCv((value) => ({ ...value, ...patch }));
  }
  function clear() {
    if (!window.confirm(t.clearConfirm)) return;
    track('resume', 'cleared');
    void resumeSync.current?.clear();
    setPhotoSource(null);
    dirty.current = false;
    try {
      clearCv(window.localStorage);
      setError('');
    } catch {
      setError(t.storageError);
    }
    setCv(emptyCv(cv.language));
    setSkill('');
    setStatus(t.cleared);
  }
  function addSkills(value: string) {
    const additions = value
      .split(',')
      .map((item) => item.trim().slice(0, 60))
      .filter(Boolean);
    update({ skills: [...new Set([...cv.skills, ...additions])].slice(0, 40) });
    setSkill('');
  }
  function entryActions(
    key: 'experience' | 'education' | 'languages',
    index: number,
  ) {
    const items = cv[key];
    const move = (offset: number) => {
      const next = [...items];
      [next[index], next[index + offset]] = [next[index + offset], next[index]];
      update({ [key]: next });
    };
    return (
      <div className="cv-entry-actions">
        <button
          type="button"
          className="ds-btn ds-btn--secondary ds-btn--icon"
          aria-label={t.moveUp}
          disabled={index === 0}
          onClick={() => move(-1)}
        >
          <ChevronUp aria-hidden="true" />
        </button>
        <button
          type="button"
          className="ds-btn ds-btn--secondary ds-btn--icon"
          aria-label={t.moveDown}
          disabled={index === items.length - 1}
          onClick={() => move(1)}
        >
          <ChevronDown aria-hidden="true" />
        </button>
        <button
          type="button"
          className="ds-btn ds-btn--danger ds-btn--icon"
          aria-label={t.remove}
          onClick={() => update({ [key]: items.filter((_, i) => i !== index) })}
        >
          <Trash2 aria-hidden="true" />
        </button>
      </div>
    );
  }

  if (!mounted)
    return (
      <main className="cv-main" aria-busy="true">
        <div key="intro" className="cv-intro">
          <h1>{t.heading}</h1>
          <p className="cv-note">{t.intro}</p>
        </div>
        <div key="loading" className="cv-loading">
          <SkeletonRows rows={3} block label={ui('რედაქტორი იტვირთება')} />
          <span className="ds-skeleton ds-skeleton--block cv-loading-paper" />
        </div>
      </main>
    );
  const contactKeys = [
    'fullName',
    'title',
    'phone',
    'email',
    'city',
    'link',
  ] as const;
  const limits = {
    fullName: 120,
    title: 120,
    phone: 32,
    email: 120,
    city: 80,
    link: 200,
  };
  const experiences = cv.experience.filter(
    (item) =>
      item.company || item.role || item.description || item.from || item.to,
  );
  const education = cv.education.filter(
    (item) =>
      item.school || item.degree || item.description || item.from || item.to,
  );
  const languages = cv.languages.filter((item) => item.name.trim());
  const skills = cv.skills.filter((item) => item.trim());
  const sample = sampleCv(cv.language);
  const displayCv: Cv = { ...cv };
  for (const key of [...contactKeys, 'summary'] as const) {
    displayCv[key] = cv[key].trim() ? cv[key] : sample[key];
  }
  displayCv.experience = cv.experience.length
    ? cv.experience
    : sample.experience;
  displayCv.education = cv.education.length ? cv.education : sample.education;
  displayCv.skills = cv.skills.length ? cv.skills : sample.skills;
  displayCv.languages = cv.languages.length ? cv.languages : sample.languages;
  const canPrint = cvProgress(cv) > 0;
  const completion = {
    contact: Boolean(cv.fullName && (cv.email || cv.phone)),
    summary: Boolean(cv.summary.trim()),
    experience: experiences.length > 0,
    education: education.length > 0,
    skills: skills.length >= 3,
    languages: languages.length > 0,
  };
  return (
    <main className="cv-main">
      {mounted &&
        createPortal(
          <div className="cv-print-brand" data-template={cv.template}>
            jobx.ge
          </div>,
          document.body,
        )}
      <div key="intro" className="cv-intro">
        <h1>{t.heading}</h1>
        <p className="cv-note">{t.intro}</p>
      </div>
      <div className="cv-mobile-tabs cv-segment">
        {(
          [
            ['form', ui('ფორმა')],
            ['template', t.template],
            ['preview', t.preview],
          ] as const
        ).map(([name, label]) => (
          <button
            key={name}
            type="button"
            aria-pressed={view === name}
            onClick={() => showView(name)}
          >
            {label}
          </button>
        ))}
      </div>
      <div ref={toolbar} className="cv-toolbar" data-view={view}>
        <div className="cv-segment" aria-label={ui('რეზიუმეს ენა')}>
          <span>{ui('რეზიუმეს ენა:')}</span>
          {cvLanguages.map((language) => (
            <button
              key={language}
              type="button"
              aria-pressed={cv.language === language}
              onClick={() =>
                update({
                  language,
                  showPhoto: cv.photo ? cv.showPhoto : language === 'ka',
                })
              }
            >
              {language === 'ka' ? ui('ქართული') : 'English'}
            </button>
          ))}
        </div>
        <div className="cv-actions">
          <button
            className="cv-primary"
            type="button"
            disabled={!canPrint}
            aria-describedby={!canPrint ? 'cv-print-hint' : undefined}
            onClick={printCv}
          >
            <Download aria-hidden="true" />
            {t.print}
          </button>
          <button
            type="button"
            className="ds-btn ds-btn--secondary"
            onClick={clear}
          >
            <RotateCcw aria-hidden="true" />
            {t.clear}
          </button>
        </div>
      </div>
      {!canPrint && (
        <p id="cv-print-hint" className="cv-note">
          {t.printHint}
        </p>
      )}
      <output className="cv-message">{ui(error || status)}</output>
      <div ref={layout} className="cv-layout" data-view={view}>
        <div className="cv-editor-column">
          <section className="cv-gallery" aria-label={t.gallery}>
            <div className="cv-gallery-heading">
              <h2>{t.gallery}</h2>
            </div>
            <div className="cv-gallery-track">
              {cvTemplates.map((template) => (
                <div className="cv-template-option" key={template}>
                  <button
                    type="button"
                    className="cv-template"
                    title={
                      template === 'modern'
                        ? `${t.templates[template].name} — ${t.atsNote}`
                        : t.templates[template].name
                    }
                    aria-label={t.templates[template].name}
                    aria-pressed={cv.template === template}
                    onClick={() => {
                      track('resume', `template_${template}`);
                      update({ template });
                    }}
                    style={
                      { '--cv-selected-accent': cv.accent } as CSSProperties
                    }
                  >
                    <span className="cv-template-thumbnail" aria-hidden="true">
                      <span className="cv-template-paper">
                        <CvSheet cv={{ ...displayCv, template }} samplePhoto />
                      </span>
                    </span>
                    {cv.template === template && (
                      <span className="cv-template-check" aria-hidden="true">
                        <Check size={14} aria-hidden="true" />
                      </span>
                    )}
                  </button>
                </div>
              ))}
            </div>
          </section>
          <section className="cv-style" aria-label={t.accent}>
            <div className="cv-style-colors">
              <h2>{t.accent}</h2>
              <div className="cv-swatches">
                {accentPresets.map((accent) => (
                  <button
                    type="button"
                    key={accent}
                    aria-label={`${t.accent} ${accent}`}
                    aria-pressed={cv.accent.toLowerCase() === accent}
                    onClick={() => update({ accent })}
                    style={{ '--swatch': accent } as CSSProperties}
                  >
                    {cv.accent.toLowerCase() === accent && <Check size={16} />}
                  </button>
                ))}
                <CustomColor
                  label={t.customColor}
                  value={cv.accent}
                  active={
                    !(accentPresets as readonly string[]).includes(
                      cv.accent.toLowerCase(),
                    )
                  }
                  onChange={(accent) => update({ accent })}
                />
              </div>
            </div>
            <div className="cv-style-colors">
              <h2>{t.textColor}</h2>
              <div className="cv-swatches">
                {textPresets.map((textColor) => (
                  <button
                    type="button"
                    key={textColor}
                    aria-label={`${t.textColor} ${textColor}`}
                    aria-pressed={cv.textColor.toLowerCase() === textColor}
                    onClick={() => update({ textColor })}
                    style={{ '--swatch': textColor } as CSSProperties}
                  >
                    {cv.textColor.toLowerCase() === textColor && (
                      <Check size={16} />
                    )}
                  </button>
                ))}
                <CustomColor
                  label={`${t.textColor}: ${t.customColor}`}
                  value={cv.textColor}
                  active={
                    !(textPresets as readonly string[]).includes(
                      cv.textColor.toLowerCase(),
                    )
                  }
                  onChange={(textColor) => update({ textColor })}
                />
              </div>
              {contrastRatio(cv.textColor, '#ffffff') < 4.5 && (
                <output className="cv-text-contrast-warning">
                  {t.textContrastWarning}
                </output>
              )}
            </div>
            <div>
              <h2>{t.font}</h2>
              <div className="cv-style-options">
                {cvFonts.map((font) => (
                  <button
                    key={font}
                    type="button"
                    className="ds-chip"
                    data-font={font}
                    aria-pressed={cv.font === font}
                    onClick={() => update({ font })}
                  >
                    {t.fonts[font]}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <h2>{t.photoShape}</h2>
              <div className="cv-style-options">
                {photoShapes.map((photoShape) => (
                  <button
                    key={photoShape}
                    type="button"
                    className="ds-chip"
                    aria-pressed={cv.photoShape === photoShape}
                    onClick={() => update({ photoShape })}
                  >
                    {t.photoShapes[photoShape]}
                  </button>
                ))}
              </div>
            </div>
          </section>
          <form
            className="cv-form"
            onSubmit={(event) => event.preventDefault()}
          >
            <div className="cv-progress">
              <div>
                <span>{t.progress}</span>
                <strong>{cvProgress(cv)}%</strong>
              </div>
              <progress max={100} value={cvProgress(cv)} />
            </div>
            <label className="cv-check" htmlFor="cv-listed">
              <Checkbox
                id="cv-listed"
                checked={cv.listed}
                onCheckedChange={(checked) => {
                  const listed = checked === true;
                  update({ listed });
                  // A copy already on JOBX follows the choice straight away.
                  try {
                    if (savedResumeIdentity(window.localStorage))
                      void resumeSync.current?.save({ ...cv, listed });
                  } catch {}
                }}
              />
              {t.listed}
            </label>
            <details className="cv-storage">
              <summary>
                {cv.listed ? t.storageListed : t.storageUnlisted} <span>{t.storageMore}</span>
              </summary>
              <div>
                <p>{t.listedNote}</p>
                <p>{t.storageNote}</p>
              </div>
            </details>
            <Section
              title={t.contact}
              id="contact"
              open={openSection === 'contact'}
              complete={completion.contact}
              onToggle={() => toggleSection('contact')}
            >
              <div className="cv-fields">
                {contactKeys.map((key) => (
                  <Field
                    key={key}
                    label={t[key]}
                    value={cv[key]}
                    onChange={(value) => update({ [key]: value })}
                    maxLength={limits[key]}
                    placeholder={t.placeholders[key]}
                    type={
                      key === 'phone'
                        ? 'tel'
                        : key === 'email'
                          ? 'email'
                          : 'text'
                    }
                  />
                ))}
              </div>
              <div
                className="cv-photo-controls"
                data-photo-shape={cv.photoShape}
              >
                {cv.photo && (
                  <Image
                    src={cv.photo}
                    alt=""
                    width={72}
                    height={72}
                    unoptimized
                  />
                )}
                <label className="ds-btn ds-btn--secondary cv-file-button">
                  <ImagePlus aria-hidden="true" />
                  {cv.photo ? t.changePhoto : t.choosePhoto}
                  <input
                    className="sr-only"
                    type="file"
                    accept="image/*"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) setPhotoSource(file);
                      event.target.value = '';
                    }}
                  />
                </label>
                {cv.photo && (
                  <>
                    <button
                      type="button"
                      className="ds-btn ds-btn--secondary"
                      onClick={() => setPhotoSource(cv.photo)}
                    >
                      <Pencil aria-hidden="true" />
                      {t.editPhoto}
                    </button>
                    <button
                      type="button"
                      className="ds-btn ds-btn--ghost"
                      onClick={() => update({ photo: '' })}
                    >
                      <X aria-hidden="true" />
                      {t.removePhoto}
                    </button>
                  </>
                )}
              </div>
              <label className="cv-check" htmlFor="cv-show-photo">
                <Checkbox
                  id="cv-show-photo"
                  checked={cv.showPhoto}
                  disabled={cv.template === 'compact'}
                  onCheckedChange={(checked) => update({ showPhoto: checked })}
                />
                {t.showPhoto}
              </label>
              {cv.template === 'compact' && (
                <p className="cv-note">{t.templates.compact.description}</p>
              )}
            </Section>
            <Section
              title={t.summary}
              id="summary"
              open={openSection === 'summary'}
              complete={completion.summary}
              onToggle={() => toggleSection('summary')}
            >
              <Field
                label={t.summary}
                hint={t.hints.summary}
                value={cv.summary}
                onChange={(summary) => update({ summary })}
                maxLength={1500}
                placeholder={t.placeholders.summary}
                multiline
              />
            </Section>
            <Section
              title={t.experience}
              id="experience"
              open={openSection === 'experience'}
              complete={completion.experience}
              onToggle={() => toggleSection('experience')}
            >
              <p className="cv-note">{t.hints.experience}</p>
              {cv.experience.map((item, index) => {
                const change = (patch: Partial<Cv['experience'][number]>) =>
                  update({
                    experience: cv.experience.map((entry, i) =>
                      i === index ? { ...entry, ...patch } : entry,
                    ),
                  });
                return (
                  <div className="cv-entry" key={item.id}>
                    <div className="cv-fields">
                      {(
                        [
                          'company',
                          'role',
                          'from',
                          'to',
                          'description',
                        ] as const
                      ).map((key) =>
                        key === 'from' || key === 'to' ? (
                          <MonthField
                            key={key}
                            label={t[key]}
                            value={item[key]}
                            onChange={(value) => change({ [key]: value })}
                            disabled={key === 'to' && item.current}
                          />
                        ) : (
                          <Field
                            key={key}
                            label={t[key]}
                            value={item[key]}
                            onChange={(value) => change({ [key]: value })}
                            placeholder={
                              key === 'description'
                                ? ui('თითო მიღწევა ახალ ხაზზე')
                                : t.placeholders[key]
                            }
                            maxLength={key === 'description' ? 2000 : 120}
                            multiline={key === 'description'}
                            wide={key === 'description'}
                          />
                        ),
                      )}
                    </div>
                    <label
                      className="cv-check"
                      htmlFor={`cv-current-${item.id}`}
                    >
                      <Checkbox
                        id={`cv-current-${item.id}`}
                        checked={item.current}
                        onCheckedChange={(checked) =>
                          change({ current: checked })
                        }
                      />
                      {t.currentJob}
                    </label>
                    {entryActions('experience', index)}
                  </div>
                );
              })}
              <button
                type="button"
                className="ds-btn ds-btn--secondary cv-add"
                disabled={cv.experience.length >= 20}
                onClick={() =>
                  update({
                    experience: [
                      ...cv.experience,
                      {
                        id: newId(),
                        company: '',
                        role: '',
                        from: '',
                        to: '',
                        current: false,
                        description: '',
                      },
                    ],
                  })
                }
              >
                <Plus aria-hidden="true" />
                {t.add}
              </button>
            </Section>
            <Section
              title={t.education}
              id="education"
              open={openSection === 'education'}
              complete={completion.education}
              onToggle={() => toggleSection('education')}
            >
              {cv.education.map((item, index) => {
                const change = (patch: Partial<Cv['education'][number]>) =>
                  update({
                    education: cv.education.map((entry, i) =>
                      i === index ? { ...entry, ...patch } : entry,
                    ),
                  });
                return (
                  <div className="cv-entry" key={item.id}>
                    <div className="cv-fields">
                      {(
                        [
                          'school',
                          'degree',
                          'from',
                          'to',
                          'description',
                        ] as const
                      ).map((key) =>
                        key === 'from' || key === 'to' ? (
                          <MonthField
                            key={key}
                            label={t[key]}
                            value={item[key]}
                            onChange={(value) => change({ [key]: value })}
                          />
                        ) : (
                          <Field
                            key={key}
                            label={t[key]}
                            value={item[key]}
                            onChange={(value) => change({ [key]: value })}
                            placeholder={
                              t.placeholders[
                                key === 'description'
                                  ? 'educationDescription'
                                  : key
                              ]
                            }
                            maxLength={key === 'description' ? 1000 : 120}
                            multiline={key === 'description'}
                            wide={key === 'description'}
                          />
                        ),
                      )}
                    </div>
                    {entryActions('education', index)}
                  </div>
                );
              })}
              <button
                type="button"
                className="ds-btn ds-btn--secondary cv-add"
                disabled={cv.education.length >= 20}
                onClick={() =>
                  update({
                    education: [
                      ...cv.education,
                      {
                        id: newId(),
                        school: '',
                        degree: '',
                        from: '',
                        to: '',
                        description: '',
                      },
                    ],
                  })
                }
              >
                <Plus aria-hidden="true" />
                {t.add}
              </button>
            </Section>
            <Section
              title={t.skills}
              id="skills"
              open={openSection === 'skills'}
              complete={completion.skills}
              onToggle={() => toggleSection('skills')}
            >
              <div className="cv-chips">
                {cv.skills.map((item, index) => (
                  <button
                    className="ds-chip cv-chip"
                    type="button"
                    key={`${item}-${index}`}
                    aria-label={`${t.remove}: ${item}`}
                    onClick={() =>
                      update({
                        skills: cv.skills.filter((_, i) => i !== index),
                      })
                    }
                  >
                    {item}
                    <X aria-hidden="true" />
                  </button>
                ))}
              </div>
              <label className="cv-field">
                <span>{t.skills}</span>
                <input
                  value={skill}
                  maxLength={60}
                  disabled={cv.skills.length >= 40}
                  placeholder={t.placeholders.skills}
                  onChange={(event) =>
                    event.target.value.includes(',')
                      ? addSkills(event.target.value)
                      : setSkill(event.target.value)
                  }
                  onKeyDown={(event) => {
                    if (
                      event.key === 'Enter' &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      addSkills(skill);
                    }
                  }}
                />
              </label>
              <button
                type="button"
                className="ds-btn ds-btn--secondary cv-add"
                disabled={!skill.trim() || cv.skills.length >= 40}
                onClick={() => addSkills(skill)}
              >
                <Plus aria-hidden="true" />
                {t.add}
              </button>
            </Section>
            <Section
              title={t.languages}
              id="languages"
              open={openSection === 'languages'}
              complete={completion.languages}
              onToggle={() => toggleSection('languages')}
            >
              {cv.languages.map((item, index) => (
                <div className="cv-entry" key={item.id}>
                  <div className="cv-fields">
                    <Field
                      label={t.name}
                      value={item.name}
                      maxLength={60}
                      placeholder={t.placeholders.name}
                      onChange={(name) =>
                        update({
                          languages: cv.languages.map((entry, i) =>
                            i === index ? { ...entry, name } : entry,
                          ),
                        })
                      }
                    />
                    <div className="cv-field">
                      <span aria-hidden="true">{t.level}</span>
                      <SelectField
                        label={t.level}
                        value={item.level}
                        options={languageLevels.map((level) => ({
                          value: level,
                          label: t.languageLevels[level],
                        }))}
                        onChange={(value) =>
                          update({
                            languages: cv.languages.map((entry, i) =>
                              i === index
                                ? { ...entry, level: value as LanguageLevel }
                                : entry,
                            ),
                          })
                        }
                      />
                    </div>
                  </div>
                  {entryActions('languages', index)}
                </div>
              ))}
              <button
                type="button"
                className="ds-btn ds-btn--secondary cv-add"
                disabled={cv.languages.length >= 10}
                onClick={() =>
                  update({
                    languages: [
                      ...cv.languages,
                      { id: newId(), name: '', level: 'b1' },
                    ],
                  })
                }
              >
                <Plus aria-hidden="true" />
                {t.add}
              </button>
            </Section>
            <button
              type="button"
              className="ds-btn ds-btn--primary cv-to-preview"
              onClick={() => showView('preview')}
            >
              {t.preview}
            </button>
          </form>
        </div>
        <Preview
          cv={printing ? cv : displayCv}
          samplePhoto={!printing}
          view={view}
        />
      </div>
      {photoSource && (
        <PhotoEditor
          source={photoSource}
          shape={cv.photoShape}
          text={t}
          onCancel={() => setPhotoSource(null)}
          onDone={(photo) => {
            update({ photo });
            setPhotoSource(null);
          }}
        />
      )}
    </main>
  );
}
