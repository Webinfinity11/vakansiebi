/**
 * One readable layout for vacancy text copied from many boards. Only spacing, line breaks and
 * bullet signs change; no word is added, translated or removed.
 */
const bulletSigns = '•●▪■◾◆►➤➢✓✔✅§·∙◦\uF0B7\uF0F1\uF0A7\uF0D8\uF0FC';
const leadingBullet = new RegExp(`^(?:[${bulletSigns}]\\uFE0F?\\s*)+(?=\\S)`, 'u');
const inlineBullet = /\s*([•●▪■◾◆►➤➢✓✔✅\uF0B7\uF0F1\uF0A7])\uFE0F?\s*/gu;
const headings =
  '(?:ძირითადი |სამუშაო |საჭირო )?(?:მოვალეობები|ფუნქცია-მოვალეობები|მოთხოვნები|პირობები|კვალიფიკაცია|უნარები)|საჭირო კვალიფიკაცია და მოთხოვნები|საკვალიფიკაციო მოთხოვნები|სამუშაოს აღწერა|სამუშაო გრაფიკი|სამუშაო ადგილი|ანაზღაურება|ჩვენ გთავაზობთ|კომპანია გთავაზობთ|საკონტაქტო ინფორმაცია|რატომ ჩვენთან';
const headingMidLine = new RegExp(`([.;,)!?])\\s*(?=(?:${headings})\\s*:)`, 'gu');
const longLine = 400;
const standaloneHeading = new RegExp(
  `^(?:${headings}|კომპანიის აღწერა|დამატებითი ინფორმაცია|ვაკანსიის აღწერა)$`,
  'u',
);
/** A section name on its own line is a heading even when the source left out the colon. */
export const isSectionHeading = (line: string) =>
  (line.length < 110 && /[:：?]$/.test(line)) || standaloneHeading.test(line);

function splitLongLine(line: string): string[] {
  if (line.length <= longLine || /https?:\/\//.test(line)) return [line];
  return line
    .replace(headingMidLine, '$1\n')
    .split('\n')
    .flatMap((part) => {
      const labelled = part.match(new RegExp(`^(${headings})\\s*:\\s*(.+)$`, 'u'));
      const items = (labelled?.[2] ?? '').split(/;\s*/).map((s) => s.trim()).filter(Boolean);
      // Three or more parts divided by semicolons under a heading are a list written in one line.
      return labelled && items.length >= 3
        ? [labelled[1] + ':', ...items.map((item) => '• ' + item)]
        : [part];
    });
}

export function formatVacancyText(text: string): string {
  return text
    .replace(/[\u200B\u200C\u2060\uFEFF]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\t\u00A0]+/g, ' ')
    .split('\n')
    .flatMap((raw) => {
      const line = raw.trim();
      // Several bullets inside one line are a list that lost its line breaks.
      return (line.match(inlineBullet)?.length ?? 0) >= 3
        ? line.replace(inlineBullet, '\n• ').trim().split('\n')
        : [line];
    })
    .map((line) =>
      line
        .replace(leadingBullet, '• ')
        .replace(/^[-–—*]\s+(?=[\p{L}„"“(])/u, '• ')
        // "დაცვა.მომხმარებლებთან": two sentences run together. Short words stay: "ქ.თბილისი", "სთ.დან".
        .replace(/([ა-ჰ]{4,}[.!?;:])(?=[ა-ჰ]{4,})/gu, '$1 '),
    )
    .flatMap(splitLongLine)
    .filter((line) => !line || /[\p{L}\p{N}]/u.test(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** A sentence whose whole message is "the text is somewhere else". */
const pointsElsewhere =
  /სრული\s+ტექსტ|დეტალური\s+ინფორმაცი|დეტალურად|(?:იხილ|ეწვი|გადადი|მიჰყე|გაეცან|გადახვიდ)\p{L}*|(?:ბმულ|ლინკ)\p{L}*|full\s+(?:text|description)|(?:following|below)\s+link|link\s+below|more\s+(?:information|details)/iu;
const announcement =
  /აცხადებს\s+(?:\p{L}+\s+)?(?:ვაკანსი|კონკურს)|ვაკანსი\p{L}*\s+(?:პოზიცია|თანამდებობა)|(?:is|are)\s+(?:hiring|looking|announc)|announces\s+(?:a\s+)?vacancy/iu;
const formField =
  /^(?:კატეგორია|გამოცდილება|ენები|განათლება|ბენეფიტები|დასაქმების ფორმა|დეპარტამენტი|განყოფილება|პოზიცია|ვადა|განცხადებების მიღების ბოლო ვადა|ბოლო ვადა|ლოკაცია|მისამართი)\s*[:–—-]/u;
const aboutJob =
  /მოვალეობ|მოთხოვნებ|პასუხისმგებლ|გრაფიკ|ანაზღაურ|ხელფას|გამოცდილებ|განაკვეთ|დისტანციურ|ლარი|₾|\d{3}[ -]?\d{2}|ვეძებთ|responsib|salary|experience/iu;
const hasLink = (text: string) => /https?:\/\//i.test(text);
const withoutLinks = (text: string) => text.replace(/https?:\/\/\S+/gi, ' ').trim();

/** Lines that only send the reader to another page; pointless once that page's text is here. */
export function withoutPointers(text: string) {
  const lines = text.split('\n');
  return lines
    .filter((line, i) => {
      const words = withoutLinks(line);
      if (hasLink(line)) return words.length > 200 || (Boolean(words) && !pointsElsewhere.test(words));
      // "… please visit the link:" with the address on its own line below.
      const next = lines.slice(i + 1).find((l) => l.trim());
      return !(pointsElsewhere.test(line) && /:\s*$/.test(line) && next && hasLink(next) && !withoutLinks(next));
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** What the short advert itself adds to the employer's text; form fields are already shown as facts. */
export function ownIntroduction(text: string) {
  const body = withoutPointers(text);
  return body.split('\n').every((line) => !line.trim() || formField.test(line.trim())) ? '' : body;
}

/**
 * True when the advertisement says nothing about the job itself: it announces a title and sends
 * the reader to a link. Short complete adverts ("… call 599 …") carry no pointer and are kept.
 */
export function isTextElsewhere(text: string) {
  if (!hasLink(text)) return false;
  const body = withoutPointers(text);
  if (body === text.trim()) return false;
  const own = body
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !announcement.test(line) && !formField.test(line));
  if (own.some((line) => /^[•*\d]/.test(line))) return false;
  // A paragraph about the company is still not a description of the job.
  const said = own.join(' ');
  return said.length < 200 || (said.length < 400 && !aboutJob.test(said));
}
