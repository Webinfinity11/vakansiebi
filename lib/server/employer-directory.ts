import { employerIdentity, employerKey } from '../employer-identity';
import {
  extractContactsFromJob,
  isPublicSectorEmployer,
  isTestEmployer,
  type RawJobLeadFact,
} from '../sales-leads';
import type { CallLeadVacancy } from '../call-center';
import { db, transaction } from './db';

/* The call center read employers only from existing vacancies, so a company disappeared with
   its last deleted one, phone number and all (1,334 of 2,643 hr.ge employers by 2026-12-17).
   The source snapshots outlive the vacancies; this keeps one small row per named employer
   from them. Private persons are left out, and a blocked employer is filtered on reading,
   where the current block list is known. */
export const EMAIL_PG_RE =
  "[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)+";
export const PHONE_PG_RE = String.raw`(?:\+?995[\s.-]?)?(?:\(?5[0-9]{2}\)?[\s.-]?[0-9]{2}[\s.-]?[0-9]{2}[\s.-]?[0-9]{2}|\(?5[0-9]{2}\)?[\s.-]?[0-9]{3}[\s.-]?[0-9]{3}|\(?0?32\)?[\s.-]?2[0-9]{2}[\s.-]?[0-9]{2}[\s.-]?[0-9]{2})`;

const maxContacts = 8;
const maxVacancies = 5;
const readBatch = 4000;

export type DirectoryEmployer = {
  employer_key: string;
  company: string;
  names: string[];
  name_keys: string[];
  emails: string[];
  phones: string[];
  cities: string[];
  sources: string[];
  vacancies: CallLeadVacancy[];
  last_posted: string;
};
export type SnapshotRow = {
  id: string;
  source_id: string;
  url: string;
  seen: Date;
  company: string;
  title: string | null;
  city: string | null;
  source: string | null;
  deadline: string | null;
  posted: string | null;
  has_logo: boolean;
  desc_emails: string[] | null;
  desc_phones: string[] | null;
  contact_facts: RawJobLeadFact[] | null;
  contact_links: string[] | null;
};

const union = (a: readonly string[], b: readonly string[], limit = 12) =>
  [...new Set([...a, ...b])].filter(Boolean).slice(0, limit);

/** Two records of one employer; the more recently posted one comes first. */
export function mergeDirectory(
  a: DirectoryEmployer,
  b: DirectoryEmployer,
): DirectoryEmployer {
  const [first, second] = b.last_posted > a.last_posted ? [b, a] : [a, b];
  const vacancies = new Map(
    [...second.vacancies, ...first.vacancies].map((v) => [v.id, v]),
  );
  return {
    employer_key: a.employer_key,
    company: first.company,
    names: union(first.names, second.names),
    name_keys: union(first.name_keys, second.name_keys),
    emails: union(first.emails, second.emails, maxContacts),
    phones: union(first.phones, second.phones, maxContacts),
    cities: union(first.cities, second.cities),
    sources: union(first.sources, second.sources, 20),
    vacancies: [...vacancies.values()]
      .sort(
        (x, y) =>
          y.datePosted.localeCompare(x.datePosted) || x.id.localeCompare(y.id),
      )
      .slice(0, maxVacancies),
    last_posted: first.last_posted,
  };
}

/** The employer an advertisement names, or null when it names none or a private person. */
export function directoryEmployer(row: SnapshotRow): DirectoryEmployer | null {
  const company = row.company.trim();
  const key =
    company && employerIdentity(company, [row.source_id], row.has_logo);
  if (
    !key ||
    isTestEmployer(company) ||
    isPublicSectorEmployer(company, [row.source_id])
  )
    return null;
  const contacts = extractContactsFromJob({
    description: [...(row.desc_emails ?? []), ...(row.desc_phones ?? [])].join(
      ' ',
    ),
    facts: row.contact_facts,
    applicationLinks: (row.contact_links ?? []).map((href) => ({ href })),
  });
  if (!contacts.emails.length && !contacts.phones.length) return null;
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const posted = day.test(row.posted ?? '')
    ? row.posted!
    : row.seen.toISOString().slice(0, 10);
  return {
    employer_key: key,
    company,
    names: [company],
    name_keys: [employerKey(company)].filter(Boolean),
    emails: contacts.emails.slice(0, maxContacts),
    phones: contacts.phones.slice(0, maxContacts),
    cities: row.city?.trim() ? [row.city.trim()] : [],
    sources: [row.source_id],
    vacancies: [
      {
        id: row.id,
        title: row.title ?? '',
        city: row.city ?? '',
        source: row.source ?? '',
        deadline: row.deadline ?? '',
        datePosted: posted,
        publishedAt: row.seen.toISOString(),
        url: row.url,
        active: false,
      },
    ],
    last_posted: posted,
  };
}

async function store(employers: Map<string, DirectoryEmployer>) {
  const all = [...employers.values()].sort((a, b) =>
    a.employer_key < b.employer_key ? -1 : 1,
  );
  for (let n = 0; n < all.length; n += 500) {
    const chunk = all.slice(n, n + 500);
    await transaction(async (c) => {
      // Parallel scraper jobs refresh at once; a merge must read what the other one wrote.
      await c.query('SELECT pg_advisory_xact_lock(917420)');
      const old = new Map(
        (
          await c.query<DirectoryEmployer>(
            'SELECT * FROM employer_directory WHERE employer_key=ANY($1::text[])',
            [chunk.map((e) => e.employer_key)],
          )
        ).rows.map((row) => [row.employer_key, row]),
      );
      const rows = chunk.map((e) => {
        const before = old.get(e.employer_key);
        return before ? mergeDirectory(before, e) : e;
      });
      await c.query(
        `INSERT INTO employer_directory(employer_key,company,names,name_keys,emails,phones,cities,sources,vacancies,last_posted)
         SELECT employer_key,company,names,name_keys,emails,phones,cities,sources,vacancies,last_posted
         FROM jsonb_to_recordset($1::jsonb) AS r(employer_key text,company text,names text[],name_keys text[],
           emails text[],phones text[],cities text[],sources text[],vacancies jsonb,last_posted text)
         ON CONFLICT(employer_key) DO UPDATE SET company=excluded.company,names=excluded.names,
           name_keys=excluded.name_keys,emails=excluded.emails,phones=excluded.phones,cities=excluded.cities,
           sources=excluded.sources,vacancies=excluded.vacancies,last_posted=excluded.last_posted,updated_at=now()`,
        [JSON.stringify(rows)],
      );
    });
  }
  return all.length;
}

/** Reads the snapshots collected since the last refresh — all of them the first time. */
export async function refreshEmployerDirectory({
  full = false,
}: { full?: boolean } = {}) {
  // A day of overlap: merging the same snapshot twice changes nothing.
  const since: Date | null = full
    ? null
    : (
        await db().query(
          "SELECT max(updated_at)-interval '1 day' since FROM employer_directory",
        )
      ).rows[0].since;
  const employers = new Map<string, DirectoryEmployer>();
  let read = 0;
  let after = '00000000-0000-0000-0000-000000000000';
  for (;;) {
    const { rows } = await db().query<SnapshotRow>(
      `SELECT i.id,i.source_id,i.url,i.discovered_at AS seen,COALESCE(p.company,'') AS company,p.title,p.city,p.source,
         p.deadline,p."datePosted" AS posted,btrim(COALESCE(p."logoUrl",''))<>'' AS has_logo,
         CASE WHEN strpos(p.description,'@')>0
           THEN ARRAY(SELECT m[1] FROM regexp_matches(p.description,$1,'gi') m) END AS desc_emails,
         CASE WHEN p.description ~ '[25][0-9]{2}'
           THEN ARRAY(SELECT m[1] FROM regexp_matches(p.description,$2,'g') m) END AS desc_phones,
         CASE WHEN jsonb_typeof(p.facts)='array' THEN (SELECT jsonb_agg(f) FROM jsonb_array_elements(p.facts) f
           WHERE lower(COALESCE(f->>'label','')) ~ '(ელფოსტ|email|მეილ|ტელეფონ|phone|ნომერ)') END AS contact_facts,
         CASE WHEN jsonb_typeof(p."applicationLinks")='array'
           THEN (SELECT array_agg(l->>'href') FROM jsonb_array_elements(p."applicationLinks") l
             WHERE lower(COALESCE(l->>'href','')) ~ '^(mailto:|tel:)') END AS contact_links
       FROM (SELECT * FROM source_items WHERE raw IS NOT NULL AND error IS DISTINCT FROM 'Employer opt-out' AND id>$3
         AND ($4::timestamptz IS NULL OR discovered_at>$4 OR last_checked_at>$4 OR last_verified_at>$4)
         ORDER BY id LIMIT $5) i
       CROSS JOIN LATERAL jsonb_to_record(i.raw) AS p(company text,title text,city text,source text,"logoUrl" text,
         deadline text,"datePosted" text,description text,facts jsonb,"applicationLinks" jsonb)
       ORDER BY i.id`,
      [EMAIL_PG_RE, PHONE_PG_RE, after, since, readBatch],
    );
    for (const row of rows) {
      const employer = directoryEmployer(row);
      if (!employer) continue;
      const before = employers.get(employer.employer_key);
      employers.set(
        employer.employer_key,
        before ? mergeDirectory(before, employer) : employer,
      );
    }
    read += rows.length;
    if (rows.length < readBatch) break;
    after = rows.at(-1)!.id;
  }
  return { read, employers: await store(employers) };
}

/** Rows for known keys; none before the migration has run. */
export async function directoryRows(keys: string[]) {
  if (!keys.length) return new Map<string, DirectoryEmployer>();
  try {
    const { rows } = await db().query<DirectoryEmployer>(
      'SELECT * FROM employer_directory WHERE employer_key=ANY($1::text[])',
      [keys],
    );
    return new Map(rows.map((row) => [row.employer_key, row]));
  } catch (error) {
    if ((error as { code?: string }).code !== '42P01') throw error;
    return new Map<string, DirectoryEmployer>();
  }
}
