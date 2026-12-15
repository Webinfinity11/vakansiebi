import type { EditableArticle } from './blog-manual';
import { latinUrl } from './latin-url';

/* The editor shows an article as one text: "## " starts a subheading, "- " a list item,
   "| a | b |" a table row, and every other line is a paragraph. The stored sections keep
   their shape, so articles written before this format open and save unchanged. */
type Sections = EditableArticle['sections'];
type Section = Sections[number];

const captionMark = 'ცხრილი:';
const noteMark = 'შენიშვნა:';
const listMark = /^(?:[-•*–]|\d{1,2}[.)])\s+/;

export function sectionsToText(sections: Sections) {
  return sections
    .map((section) =>
      [
        section.title && `## ${section.title}`,
        ...section.paragraphs.map((p) => p.text),
        section.table &&
          [
            section.table.caption && `${captionMark} ${section.table.caption}`,
            ...[section.table.columns, ...section.table.rows].map(
              (row) => `| ${row.join(' | ')} |`,
            ),
            section.table.note && `${noteMark} ${section.table.note}`,
          ]
            .filter(Boolean)
            .join('\n'),
        section.checklist.map((item) => `- ${item}`).join('\n'),
      ]
        .filter(Boolean)
        .join('\n\n'),
    )
    .join('\n\n');
}

function slugPart(value: string, max: number) {
  const slug = latinUrl(value)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug.length <= max) return slug;
  return slug.slice(0, max + 1).replace(/-[^-]*$/, '').slice(0, max);
}

/** `previous` keeps the anchors of subheadings that are still there. */
export function textToSections(text: string, previous: Sections = []): Sections {
  const sections: Section[] = [];
  const start = (title: string) => {
    sections.push({ id: '', title, paragraphs: [], checklist: [] });
    return sections.at(-1)!;
  };
  let caption = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const heading = line.match(/^#{1,6}\s*(.*)$/);
    if (heading) {
      if (heading[1]) start(heading[1].replace(/\*\*/g, '').trim());
      continue;
    }
    const section = sections.at(-1) ?? start('');
    if (line.startsWith(captionMark)) {
      caption = line.slice(captionMark.length).trim();
      if (section.table) section.table.caption ||= caption;
    } else if (/^\|.*\|$/.test(line)) {
      const cells = line.slice(1, -1).split('|').map((cell) => cell.trim());
      // The "|---|---|" line that ChatGPT and Markdown put under the header.
      if (cells.every((cell) => /^:?-{2,}:?$/.test(cell))) continue;
      if (section.table) {
        const { columns, rows } = section.table;
        rows.push(columns.map((_, i) => cells[i] ?? ''));
      } else section.table = { caption, columns: cells, rows: [], note: '' };
    } else if (section.table && !section.table.note && line.startsWith(noteMark))
      section.table.note = line.slice(noteMark.length).trim();
    else if (listMark.test(line))
      section.checklist.push(line.replace(listMark, '').replace(/\*\*/g, ''));
    else section.paragraphs.push({ text: line.replace(/\*\*/g, '') });
  }
  if (!sections.length) start('');
  const used = new Set<string>();
  return sections.map((section, index) => {
    const base =
      previous.find((old) => old.title === section.title && !used.has(old.id))
        ?.id ||
      slugPart(section.title, 50).replace(/^(?=\d)/, 'n-') ||
      `section-${index + 1}`;
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return { ...section, id };
  });
}

/** A list or table always closes its subheading; text typed after it moves above. */
export function textMovesAboveList(text: string) {
  let closed = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) closed = false;
    else if (listMark.test(line) || line.startsWith('|')) closed = true;
    else if (closed && !line.startsWith(noteMark) && !line.startsWith(captionMark))
      return true;
  }
  return false;
}

export function articleSlug(title: string, taken: string[]) {
  let base = slugPart(title, 80);
  if (!/^[a-z]/.test(base) || base.length < 8)
    base = `statia-${base}`.replace(/-$/, '-jobx');
  let slug = base;
  for (let n = 2; taken.includes(slug); n++) slug = `${base}-${n}`;
  return slug;
}

/** The opening of the article, for an article saved without its own short description. */
export function articleDescription(sections: Sections) {
  const text = sections.flatMap((s) => s.paragraphs)[0]?.text.trim() ?? '';
  if (text.length <= 200) return text;
  return text.slice(0, 199).replace(/\s+\S*$/, '').replace(/[\s,;:–—-]+$/, '') + '…';
}

/** What still has to be filled in before the article can go public. */
export function articleMissing(article: EditableArticle) {
  const missing: string[] = [];
  if (article.title.trim().length < 8) missing.push('სათაური');
  if (!article.category.trim()) missing.push('თემა');
  if (article.coverKey === 'none') missing.push('ბანერი');
  if (
    (article.description.trim() || articleDescription(article.sections)).length <
      20 ||
    article.sections.some((s) => !s.paragraphs.some((p) => p.text.length >= 20))
  )
    missing.push('ტექსტი ყველა ქვეთავში');
  return missing;
}
