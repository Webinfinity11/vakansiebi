'use client';
import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Plus, Search } from 'lucide-react';
import type { EditorialArticle } from '@/lib/server/blog-editorial';
import { adminDay } from '@/lib/admin-format';
import { blogCovers } from '@/lib/blog-covers';
import { draftPost } from '@/lib/blog-editorial';
import type { EditableArticle } from '@/lib/blog-manual';
import {
  articleDescription,
  articleMissing,
  articleSlug,
  sectionsToText,
  textMovesAboveList,
  textToSections,
} from '@/lib/blog-text';
import { BlogArticleView } from '../blog/article-view';
import { leaveQuestion, useUnsaved } from './unsaved';
import '../blog/blog.css';
import '../content-page.css';
import './blog-editor.css';

type CoverKey = keyof typeof blogCovers;
type Status = EditorialArticle['status'];
const coverNames: Record<CoverKey, string> = {
  cv: 'რეზიუმე',
  interview: 'გასაუბრება',
  'daily-pay': 'ანაზღაურება',
  'part-time': 'სწავლა და გრაფიკი',
  driver: 'მძღოლი',
  remote: 'დისტანციური სამუშაო',
  'winter-season': 'ზამთრის სეზონი',
  courier: 'კურიერი',
  'fake-vacancy': 'უსაფრთხოება',
  'salary-data': 'ხელფასები',
  internship: 'სტაჟირება',
  'motivation-letter': 'სამოტივაციო წერილი',
  'part-time-students': 'სტუდენტები',
  'salary-expectation': 'ხელფასის მოლოდინი',
  'interview-follow-up': 'გასაუბრების შემდეგ',
  'email-resume': 'რეზიუმეს გაგზავნა',
  'career-break': 'პაუზა კარიერაში',
  'first-day': 'პირველი სამუშაო დღე',
  'no-experience': 'სამუშაო გამოცდილების გარეშე',
  'job-search': 'სამსახურის ძიება',
  'skills-demand': 'მოთხოვნადი უნარები',
};
const statusName: Record<Status, string> = {
  draft: 'მონახაზი',
  published: 'საიტზეა',
  rejected: 'წაშლილი',
};
const tabs: [Status | 'all', string][] = [
  ['all', 'ყველა'],
  ['published', 'საიტზეა'],
  ['draft', 'მონახაზები'],
  ['rejected', 'წაშლილი'],
];
const failure = (error: unknown) =>
  error instanceof Error ? error.message : 'მოქმედება ვერ შესრულდა';
async function request<T>(body?: unknown): Promise<T> {
  const res = await fetch('/api/admin/blog', {
    cache: 'no-store',
    ...(body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error);
  return data;
}
type Listing = {
  articles: EditorialArticle[];
  views: Record<string, number>;
  storageEnabled: boolean;
};

function blank(): EditorialArticle {
  const now = new Date().toISOString();
  return {
    id: 'new',
    slug: '',
    title: '',
    status: 'draft',
    revision: 0,
    created_at: now,
    updated_at: now,
    published_at: null,
    content: {
      slug: '',
      title: '',
      category: '',
      description: '',
      takeaway: '',
      coverKey: 'none',
      sections: [],
    },
    evidence: {
      model: 'manual',
      researchedAt: now,
      notes: '',
      sources: [],
      review: { approved: false, issues: [] },
      usage: [],
    },
  };
}

export function BlogEditor() {
  const [data, setData] = useState<Listing | null>(null);
  const [open, setOpen] = useState<EditorialArticle | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    request<Listing>()
      .then((result) => active && setData(result))
      .catch((e: unknown) => active && setError(failure(e)));
    return () => {
      active = false;
    };
  }, []);
  if (error)
    return (
      <p role="alert" className="blog-editor-error">
        {error}
      </p>
    );
  if (!data) return <p>იტვირთება…</p>;
  return (
    <div className="blog-editor">
      {!data.storageEnabled && (
        <output className="blog-editor-storage">
          ბლოგის შენახვა გამორთულია: სტატიების ნახვა შეგიძლია, შეცვლა — ვერა.
        </output>
      )}
      {open ? (
        <ArticleForm
          article={open}
          articles={data.articles}
          enabled={data.storageEnabled}
          close={() => setOpen(null)}
          saved={(article, previousId) =>
            setData((now) =>
              now && {
                ...now,
                articles: now.articles.some((a) => a.id === previousId)
                  ? now.articles.map((a) => (a.id === previousId ? article : a))
                  : [article, ...now.articles],
              },
            )
          }
        />
      ) : (
        <ArticleList
          data={data}
          choose={setOpen}
          create={() => setOpen(blank())}
        />
      )}
    </div>
  );
}

function ArticleList({
  data,
  choose,
  create,
}: {
  data: Listing;
  choose: (article: EditorialArticle) => void;
  create: () => void;
}) {
  const [tab, setTab] = useState<Status | 'all'>('all');
  const [query, setQuery] = useState('');
  const inTab = (key: Status | 'all') =>
    data.articles.filter((a) =>
      key === 'all' ? a.status !== 'rejected' : a.status === key,
    );
  const date = (a: EditorialArticle) => a.published_at ?? a.updated_at;
  const shown = inTab(tab)
    .filter((a) =>
      `${a.title} ${a.content.category}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    )
    // Unfinished work first, then the newest article.
    .sort(
      (a, b) =>
        Number(b.status === 'draft') - Number(a.status === 'draft') ||
        date(b).localeCompare(date(a)),
    );
  return (
    <>
      <div className="blog-editor-toolbar">
        <label className="blog-editor-search">
          <Search size={16} aria-hidden="true" />
          <input
            className="ds-input"
            aria-label="სტატიის მოძებნა"
            placeholder="მოძებნე სტატია"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="ds-btn ds-btn--primary"
          onClick={create}
          disabled={!data.storageEnabled}
        >
          <Plus size={16} aria-hidden="true" />
          ახალი სტატია
        </button>
      </div>
      <div className="blog-editor-tabs">
        {tabs
          .filter(([key]) => key !== 'rejected' || inTab(key).length || tab === key)
          .map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={tab === key}
              onClick={() => setTab(key)}
            >
              {label} <span>{inTab(key).length}</span>
            </button>
          ))}
      </div>
      {!shown.length && <p>სტატია ვერ მოიძებნა.</p>}
      <ul className="blog-editor-list">
        {shown.map((a) => (
          <li key={a.id}>
            <button type="button" onClick={() => choose(a)}>
              {a.content.coverKey === 'none' ? (
                <span className="blog-editor-nocover" />
              ) : (
                <Image
                  src={blogCovers[a.content.coverKey].src}
                  alt=""
                  width={112}
                  height={56}
                  unoptimized
                />
              )}
              <span className="blog-editor-name">
                <strong>{a.title}</strong>
                <small>
                  {[
                    a.content.category,
                    adminDay(date(a)),
                    a.status === 'published' &&
                      `${data.views[a.slug] ?? 0} ნახვა`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
              <StatusBadge status={a.status} />
            </button>
            {a.status === 'published' && (
              <a
                href={`/blog/${a.slug}`}
                target="_blank"
                rel="noreferrer"
                aria-label={`${a.title} — საიტზე ნახვა`}
                title="საიტზე ნახვა"
              >
                <ArrowUpRight size={18} aria-hidden="true" />
              </a>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function StatusBadge({ status }: { status: Status }) {
  return (
    <span
      className={`ds-badge ${status === 'published' ? 'ds-badge--success' : status === 'draft' ? 'ds-badge--accent' : ''}`}
    >
      {statusName[status]}
    </span>
  );
}

function ArticleForm({
  article,
  articles,
  enabled,
  close,
  saved,
}: {
  article: EditorialArticle;
  articles: EditorialArticle[];
  enabled: boolean;
  close: () => void;
  saved: (article: EditorialArticle, previousId: string) => void;
}) {
  const [current, setCurrent] = useState(article);
  const [form, setForm] = useState(article.content);
  const [text, setText] = useState(() =>
    sectionsToText(article.content.sections),
  );
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const area = useRef<HTMLTextAreaElement>(null);
  const working = useRef(false);

  const isNew = current.id === 'new';
  const live = current.status === 'published';
  // The address is fixed once readers and Google have seen it.
  const slug =
    current.published_at || !form.title.trim()
      ? current.content.slug
      : articleSlug(
          form.title,
          articles.filter((a) => a.id !== current.id).map((a) => a.slug),
        );
  const content: EditableArticle = {
    ...form,
    slug,
    sections: textToSections(text, current.content.sections),
  };
  const dirty =
    text !== sectionsToText(current.content.sections) ||
    (['title', 'category', 'description', 'takeaway', 'coverKey'] as const).some(
      (key) => form[key] !== current.content[key],
    );
  const missing = articleMissing(content);

  useUnsaved(dirty);
  const leave = () => !dirty || window.confirm(leaveQuestion);
  const set = (change: Partial<EditableArticle>) => {
    setForm((now) => ({ ...now, ...change }));
    setNotice('');
  };

  async function run(
    action: 'save' | 'publish' | 'unpublish' | 'reject',
    done: string,
  ) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    let from = current;
    const accept = (next: EditorialArticle) => {
      saved(next, from.id);
      from = next;
      setCurrent(next);
      setForm(next.content);
      setText(sectionsToText(next.content.sections));
    };
    try {
      if (isNew)
        accept(await request<EditorialArticle>({ action: 'create', content }));
      if (!isNew || action !== 'save')
        accept(
          await request<EditorialArticle>({
            id: from.id,
            revision: from.revision,
            action,
            reviewed: action === 'publish',
            content:
              action === 'publish'
                ? {
                    ...content,
                    description:
                      content.description.trim() ||
                      articleDescription(content.sections),
                  }
                : content,
          }),
        );
      setNotice(done);
    } catch (e) {
      setError(failure(e));
    } finally {
      working.current = false;
      setBusy(false);
      // The message stands at the top; the button may be at the very bottom.
      window.scrollTo({ top: 0 });
    }
  }

  /** Puts a ready-made piece on its own line where the cursor is. */
  function insert(piece: string, select: string) {
    const box = area.current;
    if (!box) return;
    const at = box.selectionStart;
    const before = text.slice(0, at).trimEnd();
    const list = piece.startsWith('- ') && /(?:^|\n)- [^\n]*$/.test(before);
    const lead = before ? before + (list ? '\n' : '\n\n') : '';
    const after = text.slice(at).trimStart();
    setText(lead + piece + (after ? '\n\n' + after : ''));
    setNotice('');
    const from = lead.length + piece.indexOf(select);
    requestAnimationFrame(() => {
      box.focus();
      box.setSelectionRange(from, from + select.length);
    });
  }

  return (
    <>
      <div className="blog-editor-bar">
        <button
          type="button"
          className="ds-btn ds-btn--ghost"
          onClick={() => leave() && close()}
          disabled={busy}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          სტატიები
        </button>
        <StatusBadge status={current.status} />
        {dirty && <small>შეუნახავი ცვლილებები</small>}
        {live && (
          <a href={`/blog/${current.slug}`} target="_blank" rel="noreferrer">
            საიტზე ნახვა
            <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        )}
        <span className="blog-editor-space" />
        <button
          type="button"
          className="ds-btn ds-btn--secondary"
          aria-pressed={preview}
          onClick={() => setPreview(!preview)}
        >
          {preview ? 'წერაზე დაბრუნება' : 'წინასწარი ნახვა'}
        </button>
        {!live && (
          <button
            type="button"
            className="ds-btn ds-btn--secondary"
            disabled={busy || !enabled || !dirty || !form.title.trim()}
            onClick={() => void run('save', 'მონახაზი შენახულია.')}
          >
            შენახვა
          </button>
        )}
        <button
          type="button"
          className="ds-btn ds-btn--primary"
          disabled={
            busy ||
            !enabled ||
            !!missing.length ||
            (live && !dirty) ||
            // A deleted article is restored first, by its own button.
            current.status === 'rejected'
          }
          onClick={() => {
            if (
              window.confirm(
                live
                  ? 'განახლდეს სტატია საიტზე?'
                  : 'გამოქვეყნდეს სტატია? ის მაშინვე გამოჩნდება საიტზე.',
              )
            )
              void run(
                'publish',
                live ? 'სტატია განახლდა.' : 'სტატია გამოქვეყნდა.',
              );
          }}
        >
          {busy ? 'ინახება…' : live ? 'განახლება' : 'გამოქვეყნება'}
        </button>
      </div>
      {error && (
        <p role="alert" className="blog-editor-error">
          {error}
        </p>
      )}
      {notice && <output className="blog-editor-notice">{notice}</output>}
      {!!missing.length && (
        <p className="blog-editor-missing">
          გამოქვეყნებამდე დარჩა: {missing.join(', ')}.
        </p>
      )}

      {preview ? (
        <div className="blog-editor-preview">
          <BlogArticleView
            post={draftPost(
              {
                ...content,
                description:
                  content.description || articleDescription(content.sections),
              },
              current.published_at || current.created_at,
            )}
            preview
          />
        </div>
      ) : (
        <fieldset disabled={busy} className="blog-editor-fields">
          <label>
            სათაური
            <textarea
              className="ds-input blog-editor-title"
              rows={1}
              value={form.title}
              maxLength={150}
              placeholder="მაგ. როგორ მოვემზადო გასაუბრებისთვის"
              onChange={(e) => set({ title: e.target.value.replace(/\s*\n\s*/g, ' ') })}
            />
            {slug && <small>jobx.ge/blog/{slug}</small>}
          </label>
          <div className="blog-editor-field">
            <label htmlFor="blog-text">ტექსტი</label>
            <div className="blog-editor-tools">
              <button
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--sm"
                onClick={() => insert('## ქვეთავის სათაური', 'ქვეთავის სათაური')}
              >
                ქვეთავი
              </button>
              <button
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--sm"
                onClick={() => insert('- სიის პუნქტი', 'სიის პუნქტი')}
              >
                სია
              </button>
              <button
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--sm"
                onClick={() =>
                  insert(
                    'ცხრილი: ცხრილის სათაური\n| სვეტი 1 | სვეტი 2 |\n| უჯრა | უჯრა |',
                    'ცხრილის სათაური',
                  )
                }
              >
                ცხრილი
              </button>
            </div>
            <textarea
              id="blog-text"
              ref={area}
              className="ds-input blog-editor-text"
              value={text}
              placeholder={
                'დაწერე ან ჩასვი ტექსტი. ყოველი ახალი ხაზი ახალი აბზაცია.\n\n## ასე იწყება ქვეთავი\n\n- ასე იწერება სიის პუნქტი'
              }
              onChange={(e) => {
                setText(e.target.value);
                setNotice('');
              }}
            />
            {textMovesAboveList(text) && (
              <small>
                სია და ცხრილი ქვეთავის ბოლოს ჩანს, ამიტომ მათ შემდეგ დაწერილი
                ტექსტი ზემოთ აიწევს. თუ ეს არ გინდა, მის წინ ახალი ქვეთავი დაამატე.
              </small>
            )}
          </div>
          <label className="blog-editor-topic">
            თემა
            <input
              className="ds-input"
              list="blog-topics"
              value={form.category}
              maxLength={90}
              placeholder="აირჩიე ან ჩაწერე"
              onChange={(e) => set({ category: e.target.value })}
            />
            <datalist id="blog-topics">
              {[...new Set(articles.map((a) => a.content.category))]
                .filter(Boolean)
                .map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
            </datalist>
          </label>
          <div className="blog-editor-field">
            <span id="blog-cover-label">ბანერი</span>
            <div
              className="blog-editor-covers"
              role="radiogroup"
              aria-labelledby="blog-cover-label"
            >
              {(Object.keys(blogCovers) as CoverKey[]).map((key) => (
                <label key={key}>
                  <input
                    type="radio"
                    name="blog-cover"
                    aria-label={coverNames[key]}
                    checked={form.coverKey === key}
                    onChange={() => set({ coverKey: key })}
                  />
                  <Image
                    src={blogCovers[key].src}
                    alt=""
                    width={160}
                    height={80}
                    unoptimized
                  />
                  <span>{coverNames[key]}</span>
                </label>
              ))}
            </div>
          </div>
          <details open={!!form.description || !!form.takeaway}>
            <summary>მოკლე აღწერა და მთავარი რჩევა (არასავალდებულო)</summary>
            <label>
              მოკლე აღწერა
              <textarea
                className="ds-input"
                rows={2}
                maxLength={220}
                value={form.description}
                placeholder={
                  articleDescription(content.sections) ||
                  'თუ არ შეავსებ, ტექსტის დასაწყისი გამოჩნდება'
                }
                onChange={(e) => set({ description: e.target.value })}
              />
              <small>ჩანს სათაურის ქვეშ, სტატიების სიასა და Google-ში.</small>
            </label>
            <label>
              მთავარი რჩევა
              <textarea
                className="ds-input"
                rows={2}
                maxLength={500}
                value={form.takeaway}
                onChange={(e) => set({ takeaway: e.target.value })}
              />
              <small>ტექსტის თავში გამოყოფილ ჩარჩოში ჩანს.</small>
            </label>
          </details>
          {!!current.evidence.sources.length && (
            <details>
              <summary>კვლევის წყაროები (საიტზე არ ჩანს)</summary>
              <ul>
                {current.evidence.review.issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
                {current.evidence.sources.map((source) => (
                  <li key={source.url}>
                    <a href={source.url} target="_blank" rel="noreferrer">
                      {source.title}
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {!isNew && enabled && (
            <div className="blog-editor-danger">
              {current.status !== 'draft' && (
                <button
                  type="button"
                  className="ds-btn ds-btn--secondary"
                  onClick={() =>
                    leave() &&
                    (!live || window.confirm('მოიხსნას სტატია საიტიდან? ის მონახაზებში დარჩება.')) &&
                    void run(
                      'unpublish',
                      live
                        ? 'სტატია საიტიდან მოიხსნა და მონახაზებშია.'
                        : 'სტატია აღდგა მონახაზად.',
                    )
                  }
                >
                  {live ? 'საიტიდან მოხსნა' : 'აღდგენა'}
                </button>
              )}
              {current.status !== 'rejected' && (
                <button
                  type="button"
                  className="ds-btn ds-btn--danger"
                  onClick={() =>
                    window.confirm(
                      'წაიშალოს სტატია? მისი აღდგენა „წაშლილი“ სიიდან შეგეძლება.',
                    ) && void run('reject', 'სტატია წაშლილია.')
                  }
                >
                  წაშლა
                </button>
              )}
            </div>
          )}
        </fieldset>
      )}
    </>
  );
}
