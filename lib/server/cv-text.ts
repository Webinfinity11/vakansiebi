import { inflateRawSync } from 'node:zlib';

import { maxCvBytes } from '../cv-upload';
import { legacyGeorgian, legacyGeorgianText } from '../cv-legacy-georgian';
export { maxCvBytes } from '../cv-upload';
const maxText = 60000;
/* Below this much text, with no image and almost no drawing, a CV is an empty page. */
const blankTextChars = 25;
const blankPaths = 40;
/* Only a short text can be contacts alone, so only then is the drawing measured. */
const sparseTextChars = 400;
/* A CV whose contacts are text may still carry its body as a scan or as outlines. */
const drawnBodyPaths = 150;
const drawnBodyShare = 0.15;
const minContentChars = 30;
const maxXml = 8 * 1024 * 1024;
export const xmlText = (xml: string, preserveListMarkers = false) =>
  (preserveListMarkers ? xml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g, paragraph => /<w:numPr\b/.test(paragraph) ? '• ' + paragraph : paragraph) : xml)
    .replace(/<w:tab\b[^>]*\/>/g, '\t')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<w:br\b[^>]*\/>/g, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, n: string) => {
      const code = n[0] === 'x' ? parseInt(n.slice(1), 16) : Number(n);
      return code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

// Read only selected text XML parts with a combined inflation cap. Embedded files,
// macros and external relationships are ignored.
function docx(bytes: Buffer, odt = false, preserveListMarkers = false) {
  const parts: {name: string; text: string}[] = [];
  let total = 0;
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--)
    if (bytes.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) return '';
  let pos = bytes.readUInt32LE(eocd + 16);
  const count = bytes.readUInt16LE(eocd + 10);
  for (let i = 0; i < count && pos + 46 <= bytes.length; i++) {
    if (bytes.readUInt32LE(pos) !== 0x02014b50) break;
    const method = bytes.readUInt16LE(pos + 10),
      size = bytes.readUInt32LE(pos + 20),
      expanded = bytes.readUInt32LE(pos + 24);
    const nameLen = bytes.readUInt16LE(pos + 28),
      extra = bytes.readUInt16LE(pos + 30),
      comment = bytes.readUInt16LE(pos + 32);
    const name = bytes.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    if (odt ? name === 'content.xml' : /^word\/(?:document|header\d*|footer\d*)\.xml$/.test(name)) {
      if (expanded > maxXml || size > maxCvBytes) return '';
      const local = bytes.readUInt32LE(pos + 42);
      if (local + 30 > bytes.length || bytes.readUInt32LE(local) !== 0x04034b50)
        return '';
      const start =
        local +
        30 +
        bytes.readUInt16LE(local + 26) +
        bytes.readUInt16LE(local + 28);
      if (start + size > bytes.length) return '';
      const data = bytes.subarray(start, start + size);
      const xml =
        method === 8
          ? inflateRawSync(data, { maxOutputLength: maxXml })
          : method === 0
            ? data
            : Buffer.alloc(0);
      total += xml.length;
      if (total > maxXml) return '';
      let source = xml.toString('utf8');
      // Choice and Fallback represent the same textbox. Keep Choice once.
      source = source.replace(/<mc:Fallback\b[^>]*>[\s\S]*?<\/mc:Fallback>/g, '');
      source = source.replace(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g, run => {
        const font = /<w:rFonts\b[^>]*>/.exec(run)?.[0] ?? '';
        return run.replace(/(<w:t\b[^>]*>)([\s\S]*?)(<\/w:t>)/g,
          (_, a, text: string, b) => a + text.split(/(&[^;]+;)/).map(part => part.startsWith('&') ? part : legacyGeorgian(part, font)).join('') + b);
      });
      source = source.replace(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g, row =>
        [...row.matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g)]
          .map(cell => xmlText(cell[1], preserveListMarkers).trim().replace(/\n/g, ' ')).join('\t') + '\n');
      source = source.replace(/<\/text:[ph]>/g, '\n').replace(/<text:tab\b[^>]*\/>/g, '\t');
      parts.push({name, text: xmlText(source, preserveListMarkers)});
    }
    pos += 46 + nameLen + extra + comment;
  }
  return parts.sort((a,b) => (a.name.includes('header') ? 0 : a.name.includes('footer') ? 2 : 1) - (b.name.includes('header') ? 0 : b.name.includes('footer') ? 2 : 1)).map(p => p.text).join('\n').slice(0, maxText);
}

async function readCvText(
  input: Uint8Array,
  filename: string,
  state: { reason: CvExtractionReason; drawn?: boolean },
  preserveListMarkers = false,
): Promise<string> {
  if (input.byteLength > maxCvBytes) return '';
  const bytes = Buffer.from(input);
  const ext = filename.split('.').pop()?.toLowerCase();
  try {
    if (ext === 'docx' || ext === 'odt') {
      const text = docx(bytes, ext === 'odt', preserveListMarkers);
      // Media parts are named in the zip directory, which is never compressed.
      if (text.replace(/\s/g, '').length < blankTextChars && !/word\/media\/|Pictures\//.test(bytes.toString('latin1')))
        state.reason = 'blank';
      return text;
    }
    if (ext === 'txt') return legacyGeorgianText(new TextDecoder().decode(bytes).slice(0, maxText));
    if (ext === 'rtf') return rtf(bytes).slice(0, maxText);
    if (ext === 'doc') {
      // Legacy binary Word is best effort: the piece table may mix encodings and order.
      const chunks = [
        bytes.toString('utf16le'),
        bytes.toString('latin1'),
      ].flatMap((s) => s.match(/[\p{L}\p{N}][\p{L}\p{N}\p{P}\t ]{3,}/gu) ?? []);
      return chunks.join('\n').slice(0, maxText);
    }
    if (ext !== 'pdf') return '';
    // pdf.js builds a DOMMatrix while loading, for drawing only. Where its canvas package is
    // missing from a server bundle that throws and no PDF is read at all; text needs no drawing.
    const g = globalThis as { DOMMatrix?: unknown };
    g.DOMMatrix ??= class DOMMatrix {};
    const { getDocument, PDFWorker, OPS } =
      await import('pdfjs-dist/legacy/build/pdf.mjs');
    // Explicitly load the in-process worker handler so server bundlers do not resolve
    // pdf.js's relative dynamic worker import against a generated Next chunk.
    // @ts-expect-error pdf.js ships no declarations for its in-process worker entry.
    const worker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
    (globalThis as typeof globalThis & { pdfjsWorker?: unknown }).pdfjsWorker =
      worker;
    // Pin the in-process handler, including after a failed relative import cached by hot reload.
    Object.defineProperty(PDFWorker, '_setupFakeWorkerGlobal', {
      value: Promise.resolve(worker.WorkerMessageHandler),
      configurable: true,
    });
    const task = getDocument({
      data: new Uint8Array(bytes),
      useSystemFonts: true,
      fontExtraProperties: true,
      useWorkerFetch: false,
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      const pdf = await task.promise;
      let result = '';
      const footers = new Map<string, Set<number>>();
      try {
        for (
          let p = 1;
          p <= Math.min(pdf.numPages, 50) && result.length < maxText;
          p++
        ) {
          const page = await pdf.getPage(p);
          const content = await page.getTextContent();
          // Text extraction alone does not populate commonObjs with FontFaceObject.
          // Load the operator list (without rendering) to expose original font names.
          // Already-Unicode Georgian needs no legacy-font recovery.
          if (!content.items.some(i => 'str' in i && /\p{Script=Georgian}/u.test(i.str)))
            await page.getOperatorList();
          const items = content.items.filter(
            (
              i,
            ): i is Extract<typeof i, { str: string }> => 'str' in i,
          );
          const viewport = page.getViewport({ scale: 1 });
          const width = viewport.width;
          for (const item of items.filter(i => i.transform[5] < viewport.height * .08)) {
            const key = item.str.trim();
            if (key) { const pages = footers.get(key) ?? new Set<number>(); pages.add(p); footers.set(key, pages); }
          }
          // Search all plausible gutters. Sparse full-width headings may cross a
          // gutter; a long single-column paragraph must not create a second column.
          let gutter = 0, best = -Infinity;
          for (let x = width * .2; x < width * .8; x += 3) {
            const left = items.filter(i => i.str.trim() && i.transform[4] + i.width < x - 5);
            const right = items.filter(i => i.str.trim() && i.transform[4] > x + 5);
            const crossing = items.filter(i => i.str.trim() && i.transform[4] <= x + 5 && i.transform[4] + i.width >= x - 5);
            if (left.length < 3 || right.length < 3 || crossing.length > 2) continue;
            const gap = Math.min(...right.map(i => i.transform[4])) - Math.max(...left.map(i => i.transform[4] + i.width));
            // Prefer a clear gutter over one cutting through column text. A
            // small fixed penalty lets a false gutter win by excluding a long
            // education line from the left edge calculation, inflating its gap.
            const score = gap - crossing.length * width;
            if (gap >= 15 && score > best) { gutter = x; best = score; }
          }
          const groups: (typeof items)[] = [];
          if (!gutter) groups.push(items);
          else {
            const crossing = items.filter(i => i.transform[4] < gutter && i.transform[4] + i.width >= gutter)
              .sort((a,b) => b.transform[5] - a.transform[5]);
            let top = Infinity;
            for (const boundary of [...crossing, null]) {
              const bottom = boundary?.transform[5] ?? -Infinity;
              const band = items.filter(i => !crossing.includes(i) && i.transform[5] <= top && i.transform[5] > bottom);
              groups.push(band.filter(i => i.transform[4] < gutter), band.filter(i => i.transform[4] >= gutter));
              if (boundary) groups.push([boundary]);
              top = bottom;
            }
          }
          for (const item of items) {
            let font = content.styles[item.fontName]?.fontFamily ?? '';
            if (page.commonObjs.has(item.fontName)) {
              const loaded = page.commonObjs.get(item.fontName) as {name?: string; loadedName?: string};
              font += ' ' + (loaded.name ?? '') + ' ' + (loaded.loadedName ?? '');
            }
            item.str = legacyGeorgian(item.str, font);
            if (/^(?:page\s*)?\d+(?:\s*(?:of|\/)\s*\d+)?$/i.test(item.str.trim())) item.str = '';
          }
          for (const group of groups) {
            const lines: { y: number; items: typeof items }[] = [];
            for (const item of [...group].sort(
              (a, b) =>
                b.transform[5] - a.transform[5] ||
                a.transform[4] - b.transform[4],
            )) {
              let line = lines.find(
                (l) => Math.abs(l.y - item.transform[5]) < 3,
              );
              if (!line) {
                line = { y: item.transform[5], items: [] };
                lines.push(line);
              }
              line.items.push(item);
            }
            result +=
              lines
                .map((l) =>
                  l.items
                    .sort((a, b) => a.transform[4] - b.transform[4])
                    .map((i) => i.str)
                    .join(' '),
                )
                .join('\n') + '\n\f\n';
          }
          page.cleanup();
        }
        const chars = result.replace(/\s/g, '').length;
        if (pdf.numPages > 0 && chars < sparseTextChars) {
          // Little or no text: a scan or a CV drawn as outlines still paints images
          // or many shapes; a blank page (or one saying only "CV") paints neither.
          let images = 0, paths = 0, share = 0;
          const groupedOps = new Set([
            OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObjectRepeat,
            OPS.paintInlineImageXObjectGroup, OPS.paintImageMaskXObjectGroup,
          ]);
          const singleOps = new Set([
            OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject,
          ]);
          for (let p = 1; p <= Math.min(pdf.numPages, 5); p++) {
            const page = await pdf.getPage(p);
            const { width, height } = page.getViewport({ scale: 1 });
            const ops = await page.getOperatorList();
            // An image fills the unit square, so the scale's determinant is its area.
            let area = 1;
            const saved: number[] = [];
            const scale = (m: unknown) => {
              const t = m as ArrayLike<number> | null;
              if (t && t.length >= 4) area *= Math.abs(t[0] * t[3] - t[1] * t[2]);
            };
            ops.fnArray.forEach((fn, i) => {
              if (fn === OPS.save) saved.push(area);
              else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd) area = saved.pop() ?? 1;
              else if (fn === OPS.transform) scale(ops.argsArray[i]);
              else if (fn === OPS.paintFormXObjectBegin) { saved.push(area); scale(ops.argsArray[i]?.[0]); }
              else if (singleOps.has(fn)) { images++; share = Math.max(share, area / (width * height)); }
              else if (groupedOps.has(fn)) { images++; share = 1; }
              else if (fn === OPS.constructPath) paths++;
            });
          }
          state.drawn = share >= drawnBodyShare || paths >= drawnBodyPaths;
          if (chars < blankTextChars) {
            if (!images && paths < blankPaths) { state.reason = 'blank'; return ''; }
            if (chars < 10) { state.reason = 'scanned'; return ''; }
          }
        }
        const repeated = new Set([...footers].filter(([,pages]) => pages.size > 1).map(([text]) => text));
        return result.split('\n').filter(line => !repeated.has(line.trim())).join('\n').slice(0, maxText).trim();
      } finally {
        await task.destroy();
      }
    };
    return await Promise.race([
      read(),
      new Promise<string>((resolve) => {
        timer = setTimeout(() => {
          state.reason = 'timeout';
          void task.destroy();
          resolve('');
        }, 5000);
      }),
    ]).finally(() => clearTimeout(timer));
  } catch (e) {
    // A reader failure is not an empty CV: say so, and leave a trace in the server log.
    state.reason = 'unsupported';
    console.error('[cv-text] could not read', ext, e instanceof Error ? e.stack?.slice(0, 600) : e);
    return '';
  }
}

export type CvExtractionReason = null | 'blank' | 'scanned' | 'unsupported' | 'empty' | 'too_large' | 'timeout';
export type CvExtraction = { text: string; reason: CvExtractionReason };
export async function extractCv(input: Uint8Array, filename: string, options: { preserveListMarkers?: boolean } = {}): Promise<CvExtraction> {
  if (input.byteLength > maxCvBytes) return { text: '', reason: 'too_large' };
  if (!/\.(pdf|docx|doc|odt|rtf|txt)$/i.test(filename)) return { text: '', reason: 'unsupported' };
  const state: { reason: CvExtractionReason } = { reason: null };
  const text = await readCvText(input, filename, state, options.preserveListMarkers);
  return { text, reason: state.reason ?? (text.trim() ? null : 'empty') };
}
/* True only when the file is certainly empty; unreadable or slow files are not. */
export async function isBlankCv(input: Uint8Array, filename: string): Promise<boolean> {
  return (await extractCv(input, filename)).reason === 'blank';
}
const cvLabels = /(?<!\p{L})(?:curriculum|vitae|resume|résumé|cv|name|surname|full|phone|mobile|tel|telephone|e-?mail|mail|address|city|contacts?|information|personal|about|me|profile|summary|work|experience|education|skills?|languages?|რეზიუმე|სივი|სახელი|გვარი|და|ტელეფონი?|ტელ|მობილური|ნომერი|ელ|ფოსტა|ელფოსტა|მეილი|იმეილი|მისამართი|ქალაქი|თბილისი|საკონტაქტო|კონტაქტი|ინფორმაცია|პირადი|მონაცემები|ჩემ|ჩემს|შესახებ|სამუშაო|გამოცდილება|განათლება|უნარები|ენები|დაბადების|თარიღი)(?!\p{L})/giu;
/** Text left once the person's name, contacts and section headings are taken away. */
export function cvContentChars(text: string, name = ''): number {
  const words = name.split(/[^\p{L}]+/u).filter((w) => w.length > 1);
  let rest = text
    .replace(/[^\s@]+@[^\s@]+/g, ' ')
    .replace(/(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:ge|com|net|org)\b\S*/gi, ' ');
  for (const word of words)
    rest = rest.replace(new RegExp(`(?<!\\p{L})${word}(?!\\p{L})`, 'giu'), ' ');
  // Private-use glyphs count: a font without a Unicode map is unreadable, not empty.
  return rest.replace(cvLabels, ' ').replace(/[\s\d\p{P}\p{S}]/gu, '').length;
}
/* True only when the file was read and says nothing beyond who the person is. */
export async function isContactsOnlyCv(input: Uint8Array, filename: string, name = ''): Promise<boolean> {
  const state: { reason: CvExtractionReason; drawn?: boolean } = { reason: null };
  const text = await readCvText(input, filename, state);
  return !state.reason && !state.drawn && !!text.trim() && cvContentChars(text, name) < minContentChars;
}
export const contactsOnlyCvMessage =
  'რეზიუმეში მხოლოდ საკონტაქტო მონაცემები ჩანს. დაამატე გამოცდილება, განათლება ან მოკლე აღწერა და ხელახლა ატვირთე.';
export const blankCvMessage = (formal = false) =>
  `ფაილი ცარიელია: მასში არც ტექსტი ჩანს და არც სურათი. ${formal ? 'ატვირთეთ' : 'ატვირთე'} შევსებული რეზიუმე.`;
export async function extractCvText(input: Uint8Array, filename: string): Promise<string> {
  return (await extractCv(input, filename)).text;
}

/** RTF groups carry scoped Unicode fallback counts and ignored destinations. */
function rtf(bytes: Buffer): string {
  const source = bytes.toString('latin1');
  const cp = /\\ansicpg(\d+)/.exec(source)?.[1] ?? '1252';
  const decoder = new TextDecoder(cp === '1251' ? 'windows-1251' : 'windows-1252');
  let state = { skip: false, uc: 1 }, fallback = 0, output = '';
  const stack: typeof state[] = [];
  const tokens = source.match(/\\'[0-9a-f]{2}|\\[a-z]+-?\d* ?|\\[^a-z]|[{}]|[^\\{}]/gi) ?? [];
  for (const token of tokens) {
    if (token === '{') { stack.push({...state}); continue; }
    if (token === '}') { state = stack.pop() ?? state; continue; }
    if (/^\\(?:fonttbl|colortbl|stylesheet|info|pict|object|header|footer)\b|^\\\*/.test(token)) { state.skip = true; continue; }
    if (state.skip) continue;
    const u = /^\\u(-?\d+) ?$/.exec(token);
    const uc = /^\\uc(\d+)/.exec(token);
    if (uc) { state.uc = Number(uc[1]); continue; }
    if (u) { output += String.fromCharCode(Number(u[1]) & 65535); fallback = state.uc; continue; }
    if (/^\\(?:par|line)\b/.test(token)) { output += '\n'; continue; }
    if (/^\\tab\b/.test(token)) { output += '\t'; continue; }
    if (/^\\[a-z]/i.test(token)) continue;
    if (fallback) { fallback--; continue; }
    if (/^\\'/.test(token)) output += decoder.decode(Uint8Array.of(parseInt(token.slice(2),16)));
    else if (/^\\[{}\\]/.test(token)) output += token.slice(1);
    else if (token !== '\n' && token !== '\r') output += token;
  }
  return output;
}
