import { employerKey } from './employer-identity';
import { genericCompanyKeys } from './company-logo-identity';
import { telephoneNumber } from './vacancy-details';

export function removalCompanyNames(text: string) {
  return text
    .split(/\r?\n/)
    .map((name) => name.trim())
    .filter(Boolean);
}

export function removalCompanyKeys(names: string[]) {
  const baseKeys = [...new Set(names.map(employerKey))].filter(
    (key) => key.length >= 3 && !genericCompanyKeys.has(key),
  );
  const legalForms = [
    'შპს',
    'სს',
    'სსიპ',
    'ააიპ',
    'იმ',
    'llc',
    'ltd',
    'jsc',
    'inc',
  ];
  return [
    ...new Set(
      baseKeys.flatMap((key) => [
        key,
        ...legalForms.flatMap((form) => [
          (form + key).slice(0, 300),
          (key + form).slice(0, 300),
        ]),
      ]),
    ),
  ];
}

export type RemovalPreview = {
  allowedSourceHosts: string[];
  companies: { name: string; published: number; total: number }[];
  published: number;
  total: number;
};

export type RemovalTerms = {
  names: string[];
  emails: string[];
  phones: string[];
  urls: string[];
};
/** One search box: every comma- or line-separated part is recognised by its own shape. */
export function removalTerms(query: string): RemovalTerms {
  const terms: RemovalTerms = { names: [], emails: [], phones: [], urls: [] };
  for (const part of query.slice(0, 2000).split(/[,;\n]+/).slice(0, 20)) {
    const value = part.trim();
    if (value.length < 2) continue;
    const phone = telephoneNumber(value);
    const [kind, term] = /^https?:\/\//i.test(value)
      ? (['urls', value] as const)
      : /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(value)
        ? (['emails', value.toLowerCase()] as const)
        : phone
          ? (['phones', phone] as const)
          : (['names', value] as const);
    if (!terms[kind].includes(term)) terms[kind].push(term);
  }
  return terms;
}

export type RemovalMatch = {
  id: string;
  title: string;
  company: string;
  source: string;
  url: string;
  published: boolean;
  /** Why it was found; a mere mention never puts the publisher's own name on the block. */
  match: 'company' | 'contact' | 'link' | 'mention';
};
export type RemovalCriteria = {
  companyNames: string[];
  email?: string;
  phones: string[];
  sourceUrls: string[];
};
/**
 * What a block on the ticked vacancies has to contain. Only vacancies found by the
 * employer's own name contribute that name: an agency that mentions the employer
 * keeps its other vacancies, and only the ticked link is blocked.
 */
export function removalCriteria(
  picked: RemovalMatch[],
  terms: RemovalTerms,
  scope: 'company' | 'selected',
): RemovalCriteria {
  const links = (rows: RemovalMatch[]) => [
    ...new Set(rows.map((row) => row.url).filter(Boolean)),
  ];
  if (scope === 'selected')
    return { companyNames: [], phones: [], sourceUrls: links(picked) };
  const contact = picked.some((row) => row.match === 'contact');
  return {
    companyNames: [
      ...new Set(
        picked
          .filter((row) => row.match === 'company')
          .map((row) => row.company),
      ),
    ],
    ...(contact && terms.emails[0] ? { email: terms.emails[0] } : {}),
    phones: contact ? terms.phones : [],
    sourceUrls: links(
      picked.filter((row) => row.match === 'mention' || row.match === 'link'),
    ),
  };
}

export const removalMailSubject = 'JOBX — თქვენი ვაკანსიები ამოღებულია';
export const removalMailText =
  'გამარჯობა,\n\nთქვენი მოთხოვნა შესრულებულია: თქვენი კომპანიის ვაკანსიები JOBX-დან ამოღებულია. ისინი აღარ გამოჩნდება ძიებაში და მათზე განაცხადების გაგზავნა შეჩერებულია.\n\nთქვენი კომპანიის ახალი ვაკანსიებიც აღარ განთავსდება ჩვენს პლატფორმაზე. ბლოკირებას მხოლოდ თქვენი თანხმობის შემდეგ მოვხსნით.\n\nპატივისცემით,\nJOBX-ის გუნდი';
