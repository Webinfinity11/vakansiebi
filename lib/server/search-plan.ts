import { subcategories, subcategoryFor } from '../subcategories';
import { z } from 'zod';
import { genericCompanyKeys } from '../company-logo-identity';
import { readSearch } from '../search-state';
import {
  isWorkplaceTerm,
  roleFor,
  searchMatchGroups,
} from '../search-language';
import {
  escapeRegex,
  searchTerms,
  termPattern,
  termScope,
  isPlaceForm,
} from '../job-intelligence';
import { negatedRequirement, requiredExperiencePattern } from '../experience';
import {
  describedPartTimePattern,
  describedInternshipPattern,
  unavailablePartTimePattern,
} from '../employment';
import { cities, cityNamePattern, otherCity } from '../cities';
import { tbilisiDistricts } from '../street-address';
import { legalFormSql } from '../employer-identity';
import { db } from './db';
import { ApiError } from './auth';
import { createHash } from 'node:crypto';

// Bound server work without changing pooled sessions used by the importer/admin.
// SET LOCAL is restored on both success and cancellation; a broken connection
// is discarded if rollback cannot restore it.
/* A pooled connection can die while the function sleeps between requests: the
   pooler reports "server conn crashed?", the socket ends, or connecting times
   out. A read-only statement is safe to send again once on a fresh connection;
   a statement timeout (57014) is not retried, since the database is busy. */
export function brokenConnection(error: unknown) {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String(error.code) : '';
  if (code.startsWith('08') || /^57P0[123]$/.test(code) || code === '25P03')
    return true;
  const message = error instanceof Error ? error.message : '';
  return /Connection terminated|server conn crashed|ECONNRESET|EPIPE|ETIMEDOUT|ECONNREFUSED|ENOTFOUND|ENETUNREACH|timeout exceeded when trying to connect|terminating connection|Client has encountered a connection error/i.test(
    message,
  );
}

export async function publicRead(statement: string, args: unknown[] = []) {
  try {
    return await publicReadOnce(statement, args);
  } catch (error) {
    if (!brokenConnection(error)) throw error;
    console.warn('Public read retried after a broken connection');
    return publicReadOnce(statement, args);
  }
}

async function publicReadOnce(statement: string, args: unknown[]) {
  const started = performance.now();
  const client = await db().connect();
  let discard: Error | undefined;
  try {
    // The searchable CTE sorted on disk at the default 4MB (≈250MB of temp files per
    // call on 2026-09-21); 32MB keeps that sort in memory on the few pooled sessions.
    // A function frozen after its response can leave this transaction open; the
    // database then held it for its default five minutes. Fifteen seconds ends it.
    await client.query(
      "BEGIN READ ONLY; SET LOCAL statement_timeout='12s'; SET LOCAL work_mem='32MB'; SET LOCAL idle_in_transaction_session_timeout='15s'",
    );
    const result = await client.query(statement, args);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    if (brokenConnection(error))
      discard = error instanceof Error ? error : new Error('Broken connection');
    else
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        discard =
          rollbackError instanceof Error
            ? rollbackError
            : new Error('Public read rollback failed');
      }
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === '57014'
    ) {
      console.error(
        JSON.stringify({
          event: 'public_query_timeout',
          query: createHash('sha256')
            .update(statement)
            .digest('hex')
            .slice(0, 12),
          durationMs: Math.round(performance.now() - started),
        }),
      );
      throw new ApiError('მოთხოვნა დაგვიანდა. სცადე ხელახლა.', 503, 'timeout');
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

export const filterLabels = {
  query: 'საძიებო სიტყვა',
  city: 'ქალაქი',
  category: 'მიმართულება',
  subcategory: 'ქვემიმართულება',
  source: 'პირველწყარო',
  paid: 'ხელფასი მითითებულია',
  remote: 'დისტანციური',
  salary: 'ხელფასის დიაპაზონი',
  employment: 'განაკვეთი',
  entryLevel: 'გამოცდილების გარეშე',
  postedWithin: 'გამოქვეყნების თარიღი',
};
export type FilterKey = keyof typeof filterLabels;
/** A correction of the typed word, or the same search with one word taken off. */
export type SearchSuggestion = {
  query: string;
  count: number;
  kind: 'spelling' | 'fewer-words';
};
export type SearchMeta = {
  categories: { name: string; count: number }[];
  categoryTotal: number;
  subcategories: { id: string; count: number }[];
  relaxations: { key: FilterKey; label: string; count: number }[];
  suggestion: SearchSuggestion | null;
  /** How many the same words would find if the descriptions were searched too. */
  wider?: number;
  /** Set when nothing was found without the descriptions, so they were searched. */
  widened?: boolean;
  /** Set when the typed word found nothing and its correction was searched instead. */
  corrected?: { from: string; to: string };
};
export type SearchPlanOptions = {
  /**
   * Count only postings placed in the chosen city, leaving out those open in
   * every city ("საქართველოს მასშტაბით", "რეგიონები"). The landing census uses it:
   * about forty nationwide postings made every small town's page look full.
   */
  localCity?: boolean;
  /** Mix employers within a posting day on the public newest list only. */
  interleaveEmployers?: boolean;
  /**
   * Public listing mode: one row per identical posting (normalized title,
   * employer and city) survives, with paid placement first, and the
   * others fold their source links into it. Employer-less classifieds are
   * never grouped. The sitemap uses the canonical (newest) representative.
   * Direct lookups by id keep every row reachable.
   */
  grouped?: boolean | 'canonical';
  /**
   * Compute the comparable salary columns even when the query does not filter
   * or sort by pay. They are skipped by default because each one detoasts the
   * snapshot again; a caller that reads them itself, such as the category pay
   * spread, has to ask for them or it sees NULL in every row.
   */
  pricing?: boolean;
  /** Only these vacancies: one employer's page, where the ids come from its identity. */
  jobIds?: readonly string[];
};
const normalized = (sql: string) =>
  `lower(CASE WHEN COALESCE(${sql},'') IS NFKC NORMALIZED THEN COALESCE(${sql},'') ELSE normalize(COALESCE(${sql},''),NFKC) END)`;
const today = "to_char(now() AT TIME ZONE 'Asia/Tbilisi','YYYY-MM-DD')";
/* A posting with no deadline counts as open for this many days after its own
   posting date. Boards without a removal sweep (gancxadebebi, joob, dk) never
   say when an ad is gone, and on 2026-11-27 ads first posted in 2020 were still
   listed. No such ad older than 30 days was still on its own board. */
export const undatedVacancyDays = 30;
const undatedSince = `to_char((now() AT TIME ZONE 'Asia/Tbilisi')::date-${undatedVacancyDays},'YYYY-MM-DD')`;
// A city may be declined, but its stem is not a free prefix: გორგია and
// გორგასალი do not name გორი, just as სამგორი does not.
const cityPattern = (name: string) => {
  const normalizedName = name.normalize('NFKC').trim().toLowerCase();
  return (
    '(^|[^[:alnum:]ა-ჰ])' +
    cityNamePattern(normalizedName) +
    '($|[^[:alnum:]ა-ჰ])' +
    // "რუსთავის გზატკეცილი" and "ბათუმის ქუჩა" are Tbilisi addresses, not other cities.
    '(?!(გზატკეცილ|ქუჩ|გამზირ|ხეივან|შესახვევ|ჩიხ|მოედან|ტრასა|დასახლებ|მთიანეთ))'
  );
};
type MatchGroup = {
  /** Where the group may match: a very short word names a role, so it stays out of descriptions,
      and a reviewed occupation is read from the title alone. */
  s: 'title' | 'head' | 'document';
  /** Its alternatives: the text a document must contain, the regex that confirms
      a non-Georgian one, and whether the reader typed this form themselves. */
  a: { t: string; p: string | null; o?: 1 }[];
};
/* An occupation names the job, not the employer: "ფარმაცევტი" found twelve medical
   representatives of a "ფარმაცევტული კომპანია", "კონდიტერი" a driver at a საკონდიტრო,
   "hr" the recruitment agencies and the hr@ mailboxes some sources give as the employer.
   Any other word — a bank, a hotel, a shop — still finds the employer that carries it. */
const roleAbbreviations = new Set([
  'hr',
  'it',
  'qa',
  'pr',
  'smm',
  'seo',
  'ux',
  'ui',
  'cfo',
]);
function headScope(group: { own: string[] }): MatchGroup['s'] {
  // A vacancy names its district in the description, almost never in the title.
  if (group.own.some(isPlaceForm)) return 'document';
  return group.own.some(
    (term) =>
      (roleFor(term) && !isWorkplaceTerm(term)) || roleAbbreviations.has(term),
  )
    ? 'title'
    : 'head';
}
function matchGroups(query: string, deep = false): MatchGroup[] {
  return searchMatchGroups(query).map((group) => ({
    s: deep ? termScope(group.all[0]) : headScope(group),
    a: group.all.map((term) => ({
      t: term,
      p: termPattern(term),
      ...(group.own.includes(term) ? { o: 1 as const } : {}),
    })),
  }));
}
/* The maintained column as the index knows it. Wrapping it in COALESCE would
   describe a different expression and quietly cost a sequential scan, so the
   candidate search reads it bare — a row without a snapshot simply matches
   nothing — and only the filters that need a false rather than an unknown take
   the guarded form. */
const documentText = (alias: string, preview: boolean, guarded = true) =>
  preview
    ? normalized(
        `concat_ws(' ',${alias}.draft->>'title',${alias}.draft->>'company',${alias}.draft->>'city',${alias}.draft->>'description')`,
      )
    : guarded
      ? `COALESCE(${alias}.search_document,'')`
      : `${alias}.search_document`;
/* Maintained by migration 029 and read bare, for the same reason as the document:
   COALESCE would hide it from its index. A draft preview builds it live. */
/* The title as the headline normalizes it. It is read only beside a headline LIKE, which
   keeps the trigram index in charge of finding the candidates. */
const titleText = (alias: string, preview: boolean) =>
  normalized(preview ? `${alias}.draft->>'title'` : `${alias}.search_title`);
const headlineText = (alias: string, preview: boolean, guarded = true) =>
  preview
    ? normalized(
        `concat_ws(' ',${alias}.draft->>'title',${alias}.draft->>'company',${alias}.draft->>'city')`,
      )
    : guarded
      ? `COALESCE(${alias}.search_headline,'')`
      : `${alias}.search_headline`;
const likeText = (term: string) =>
  '%' + term.replace(/[\\%_]/g, (character) => '\\' + character) + '%';
/* The vacancies a query can match at all. Each alternative becomes a LIKE over
   the maintained document, which is what the trigram index of migration 028
   answers — three milliseconds instead of reading every description in the
   catalogue. LIKE with an escaped pattern is the same test as strpos, and the
   bounded regex still confirms a non-Georgian alternative. A group that reads
   the title and employer only has no index to use, and needs none: those columns
   are small enough to scan. */
const candidatePredicate = (
  groups: MatchGroup[],
  alias: string,
  preview: boolean,
  bind: (value: unknown) => string,
) =>
  groups
    .map((group) => {
      const text =
        group.s === 'document'
          ? documentText(alias, preview, false)
          : headlineText(alias, preview, false);
      const title = group.s === 'title' ? titleText(alias, preview) : null;
      return `(${group.a
        .map(({ t, p }) => {
          const like = bind(likeText(t));
          const pattern = p ? bind(p) : null;
          return `(${text} LIKE ${like}${pattern ? ` AND ${text} ~ ${pattern}` : ''}${title ? ` AND ${title} LIKE ${like}${pattern ? ` AND ${title} ~ ${pattern}` : ''}` : ''})`;
        })
        .join(' OR ')})`;
    })
    .join(' AND ');
/* A word with several spellings is an OR of LIKEs, and the planner prices that
   OR of trigram scans above reading the table — then spends 0.7–0.9s matching
   every description ("ბუღალტერი" has seven alternatives; "პროექტ", alone, used
   the index in 76ms). Each alternative on its own is an index scan, so the
   candidates come from their union (18ms) and the full predicate confirms them. */
const hitsCte = (
  name: string,
  groups: MatchGroup[],
  preview: boolean,
  bind: (value: unknown) => string,
) => {
  const visible = `${preview ? "j.status IN ('pending','published')" : "j.status='published'"} AND j.${preview ? 'draft' : 'published'} IS NOT NULL`;
  // A word with a single spelling is already an index scan and stays in charge.
  const indexed = groups.filter((group) => group.s === 'document');
  const spelled =
    preview || indexed.some((group) => group.a.length === 1)
      ? undefined
      : indexed[0];
  const candidates = spelled
    ? ` AND j.id IN (${spelled.a.map((term) => `SELECT j.id FROM jobs j WHERE ${visible} AND ${candidatePredicate([{ ...spelled, a: [term] }], 'j', preview, bind)}`).join(' UNION ')})`
    : '';
  return `${name} AS MATERIALIZED (SELECT j.id FROM jobs j WHERE ${visible} AND ${candidatePredicate(groups, 'j', preview, bind)}${candidates})`;
};
export function searchPlan(
  params: URLSearchParams,
  preview = false,
  options: SearchPlanOptions = {},
) {
  const filters = readSearch(params);
  const interleave =
    options.interleaveEmployers &&
    !preview &&
    !params.has('ids') &&
    ['', 'new'].includes(params.get('sort') || '');
  const snapshot = preview ? 'j.draft' : 'j.published';
  const args: unknown[] = [];
  const bind = (value: unknown) => {
    args.push(value);
    return `$${args.length}`;
  };
  /* One group per typed word, each holding the alternatives that satisfy it: the
     Georgian stem first — the word the reader actually typed — then the reviewed
     equivalents. Every alternative carries the literal text a document must
     contain (cheap strpos prefilter) and, unless it is a Georgian stem, the
     bounded regex that confirms the match. "s" is where the group may match:
     a very short word names a role rather than describing one, so it is kept out
     of the descriptions. Parameters stay bound; user text never enters the SQL. */
  /* What a vacancy calls itself — its title, employer and city — is where a
     query word is looked for. Measured on the catalogue, a description match is
     noise far more often than not: of 1,966 vacancies whose text contains
     "დაცვა", 33 are security jobs and the rest observe rules, keep hygiene or
     protect data; "excel" reaches 992 and names 2. The descriptions stay one
     click away, and a search that finds nothing without them widens itself. */
  const groups = matchGroups(filters.query, filters.deep);
  // The same words against the descriptions, to count what that click would add.
  const deeper =
    !filters.deep && groups.some((group) => group.s !== 'document')
      ? matchGroups(filters.query, true)
      : null;
  /* Widened to the descriptions, the list still leads with what the reader
     asked for: 32 project managers by title were buried under 200 vacancies
     that only mention a project somewhere in their text, newest first. */
  const narrow = filters.deep ? matchGroups(filters.query, false) : [];
  const titled = narrow.some((group) => group.s !== 'document') ? narrow : null;
  const queryTerms = groups.map((group) => group.a[0].t);
  const searching = groups.length > 0;
  /* What relevance needs from the reader travels as one bound value: the groups
     and the adjacency pattern. It is bound the first time it is mentioned and no
     sooner — the same plan also builds statements that only count, and a driver
     rejects a parameter the statement never names. */
  const adjacent =
    groups.length > 1 && groups.length <= 4
      ? queryTerms
          .map((term) => escapeRegex(term))
          .join('[^[:space:]]*[[:space:]]+')
      : null;
  const payload = searching
    ? `${bind(JSON.stringify({ g: groups, j: adjacent }))}::jsonb`
    : `'{}'::jsonb`;
  const posted = preview
    ? 'j.created_at'
    : 'COALESCE(j.published_at,j.created_at)';
  // One alternative against one text, and any alternative of a group against it.
  const oneTerm = (text: string, term: string) =>
    `strpos(${text},${term}->>'t')>0 AND (${term}->>'p' IS NULL OR ${text} ~ (${term}->>'p'))`;
  // Any alternative of a group, or only the ones the reader actually typed.
  const anyTerm = (text: string, group: string, own = false) =>
    `EXISTS(SELECT 1 FROM jsonb_array_elements(${group}->'a') term WHERE ${own ? "term->>'o'='1' AND " : ''}${oneTerm(text, 'term')})`;
  const opensWith = (text: string, group: string) =>
    `EXISTS(SELECT 1 FROM jsonb_array_elements(${group}->'a') term WHERE term->>'o'='1' AND strpos(${text},term->>'t')=1)`;
  const grouped = Boolean(options.grouped) && !params.has('ids');
  const folding = grouped || params.has('ids');
  const pricing =
    options.pricing === true ||
    filters.salaryFrom !== null ||
    filters.salaryTo !== null ||
    filters.salaryPeriod === 'day' ||
    params.get('sort') === 'salary';
  // Published scalars are maintained by migrations 020 and 027 when the snapshot
  // changes. Draft preview unpacks its live snapshot once with a lateral record.
  // Separate ->> expressions each detoast the same large JSON again, even behind
  // OFFSET 0, which is why no text is rebuilt per request here.
  const extracted = [
    'title',
    'company',
    'city',
    'category',
    'datePosted',
    'deadline',
    ...(filters.remote ? ['mode'] : []),
    ...(pricing ? ['salaryPeriod', 'currency'] : []),
    ...(pricing || filters.paid ? ['salary'] : []),
  ];
  const promotionRank = (alias: string) =>
    `CASE WHEN ${alias}.placement_expires_at>now() THEN CASE ${alias}.placement_tier WHEN 'premium' THEN 3 WHEN 'vip' THEN 2 WHEN 'basic' THEN 1 ELSE 0 END ELSE 0 END`;
  const scalar = (alias: string, key: string) =>
    preview
      ? `scalars."${key}"`
      : `${alias}.search_${key.replace(/[A-Z]/g, (letter) => '_' + letter.toLowerCase())}`;
  /* Texts only the row itself can supply, so they are read inside the extraction
     scan and leave it as a yes/no answer. Carrying a description through the
     materialized CTE is what used to spill tens of megabytes to disk per search. */
  const document = (alias: string) => documentText(alias, preview);
  const factsText = (alias: string) =>
    preview
      ? normalized(`${alias}.draft->>'facts'`)
      : `COALESCE(${alias}.search_facts,'')`;
  const experienceText = (alias: string) =>
    `(${document(alias)} || ' ' || ${factsText(alias)})`;
  const employmentText = (alias: string) =>
    normalized(
      `concat_ws(' ',${preview ? `${alias}.draft->>'employmentType'` : `${alias}.search_employment_type`},${scalar(alias, 'title')})`,
    );
  const cityStemPattern =
    filters.city !== 'ყველა' && filters.city !== otherCity
      ? bind(cityPattern(filters.city))
      : null;
  // Pattern changes require a new stored-flags migration; parity is checked by search-filter-flags-integration.
  const employmentPattern =
    !preview || filters.employment === 'all'
      ? null
      : bind(
          filters.employment === 'daily'
            ? // Do not join "ხელფასი: დღიური" to the next line's "სამუშაო",
              // or mistake "დღიური სამუშაოს ხანგრძლივობა" for one-day work.
              '(^|[^ა-ჰa-z])(დღიური|ერთდღიანი|ერთჯერადი)[[:blank:]-]+(სამუშაო|სამსახური|დასაქმება|მუშა|მშრომელ)([^ა-ჰa-z]|$)|one[ -]day[[:blank:]]+(job|work)\\M|day[ -]labou?r\\M'
            : filters.employment === 'part-time'
              ? '(ნახევარი?|არასრული?|ნაწილობრივი?|½|1/2)[[:space:]]*განაკვეთ|part[ -]?time'
              : 'სტაჟიორ|სტაჟირებ|\\mintern(ship)?\\M',
        );
  const entryLevelPattern =
    preview && filters.entryLevel
      ? bind(
          'გამოცდილების[[:space:]]+გარეშე|გამოცდილებას[[:space:]]+(არ[[:space:]]+აქვს[[:space:]]+მნიშვნელობა|მნიშვნელობა[[:space:]]+არ[[:space:]]+აქვს)|გამოცდილება[[:space:]:–-]+(არ[[:space:]]+(არის[[:space:]]+)?(სავალდებულო|აუცილებელი|საჭირო)|არ[[:space:]]+მოითხოვება)|no[[:space:]]+(previous[[:space:]]+|prior[[:space:]]+)?experience[[:space:]]+(is[[:space:]]+)?(required|needed|necessary)|experience[[:space:]]+(is[[:space:]]+)?not[[:space:]]+(required|needed|necessary)',
        )
      : null;
  const describedPartTime =
    preview && filters.employment === 'part-time'
      ? bind(describedPartTimePattern)
      : null;
  const unavailablePartTime = describedPartTime
    ? bind(unavailablePartTimePattern)
    : null;
  const describedInternship =
    preview && filters.employment === 'internship'
      ? bind(describedInternshipPattern)
      : null;
  /* "Beginner" and "graduate" say entry level only in the experience field itself; in a
     description they as often address graduates of a programme that still wants years. */
  const entryLevelFacts = '(^|[^ა-ჰ])(დამწყებ|კურსდამთავრებულ)';
  const requiredExperience =
    preview && filters.entryLevel ? bind(requiredExperiencePattern) : null;
  /* Answers the extraction scan gives once per row, so the filters, the facet
     counts and the relaxed counts can all read a boolean instead of a document.
     Each one appears only while its filter is switched on. */
  const answers = (alias: string) =>
    [
      searching ? `(${alias}.id IN (SELECT id FROM hits)) AS q_match` : '',
      searching && deeper
        ? `(${alias}.id IN (SELECT id FROM deeper)) AS q_deep`
        : '',
      searching && titled
        ? `(${alias}.id IN (SELECT id FROM titled)) AS q_title`
        : '',
      // A posting without a city field often names the city in its own text.
      cityStemPattern
        ? `(CASE WHEN ${normalized(scalar(alias, 'city'))} IN ('','საქართველო','საქართველო.') THEN ${document(alias)} ~ ${cityStemPattern} ELSE false END) AS city_text`
        : '',
      !preview && filters.entryLevel
        ? `COALESCE(${alias}.search_entry_level,false) AS entry_level`
        : entryLevelPattern
          ? `((${experienceText(alias)} ~ ${entryLevelPattern} OR ${factsText(alias)} ~ ${bind(entryLevelFacts)}) AND NOT (regexp_replace(${experienceText(alias)}, ${bind(negatedRequirement)}, '', 'g') ~ ${requiredExperience})) AS entry_level`
          : '',
      !preview && filters.employment !== 'all'
        ? `COALESCE(${alias}.${{ 'part-time': 'search_part_time', internship: 'search_internship', daily: 'search_daily' }[filters.employment]},false) AS employment_match`
        : employmentPattern
          ? `(${filters.employment === 'daily' ? `(${employmentText(alias)} || ' ' || ${document(alias)})` : employmentText(alias)} ~ ${employmentPattern}${describedPartTime ? ` OR (${document(alias)} ~ ${describedPartTime} AND ${document(alias)} !~ ${unavailablePartTime})` : ''}${describedInternship ? ` OR ${document(alias)} ~ ${describedInternship}` : ''}) AS employment_match`
          : '',
    ]
      .filter(Boolean)
      .map((column) => ',' + column)
      .join('');
  const extraction = (alias: string, matching = true) =>
    `SELECT ${alias}.id,${alias}.created_at,${alias}.published_at,${alias}.needs_review,${alias}.fingerprint,${preview ? 'NULL::text' : `${alias}.search_duplicate_key`} AS p_duplicate,${alias}.placement_tier,${alias}.placement_expires_at,${extracted.map((key) => `${scalar(alias, key)} AS p_${key}`).join(',')}${pricing ? `,${scalar(alias, 'salaryMin')} AS p_salaryMin` : ''}${matching ? answers(alias) : ''}`;
  const scalarRecord = (alias: string) =>
    preview
      ? `CROSS JOIN LATERAL jsonb_to_record(${alias}.${snapshot.slice(2)}) AS scalars(${extracted.map((key) => `"${key}" text`).join(',')}${pricing ? ',"salaryMin" jsonb' : ''})`
      : '';
  const p = (key: string) => `j.p_${key}`;
  /* A vacancy is grouped with another only when its employer name identifies someone. A blank
     name never did; neither does a placeholder or a kind of business. Two cooks in Tbilisi under
     the employer "კომპანია" — a Vake restaurant on jobs.ge and a four-star hotel in Avlabari on
     ss.ge — were folded into one, and the hotel's vacancy vanished from the list. A single letter
     is not a name either, but two letters can be a brand ("S.G"), so those keep grouping. */
  // "შპს X" and "X" are one employer: the legal form is not part of the name.
  const employer = `regexp_replace(${normalized(p('company'))},'${legalFormSql}','\\1 ','g')`;
  const employerKey = `regexp_replace(${employer},'[^a-z0-9ა-ჰ]','','g')`;
  const genericEmployers = [...genericCompanyKeys]
    .map((key) => `'${key.replace(/'/g, "''")}'`)
    .join(',');
  // Without a usable employer only identical text groups: the same ad reposted under a
  // new id (migration 096). Preview has no published key and keeps every row apart.
  // C locales classify Georgian letters as non-alphanumeric. Keep them explicitly
  // or unrelated Georgian titles/employers/cities all collapse into the key "||".
  const groupKey = `CASE WHEN btrim(COALESCE(${p('company')},''))='' OR length(${employerKey}) < 2 OR ${employerKey} IN (${genericEmployers}) THEN COALESCE('same:'||j.p_duplicate,j.id::text) ELSE regexp_replace(concat_ws('|',${normalized(p('title'))},${employer},${normalized(p('city'))}),'[^[:alnum:]ა-ჰ|]','','g') END`;
  const numericSalary = `jsonb_typeof(${p('salaryMin')})='number'`;
  const monthlyFloor = 100;
  const monthlyCeiling = 50000;
  const dailyCeiling = 500;
  const salaryAmount = `(${p('salaryMin')}#>>'{}')::numeric`;
  const unless = (needed: boolean, sql: string, empty = "''::text") =>
    needed ? sql : empty;
  // Promotion changes what the board shows, never the URL the detail page indexes.
  const groupPriority =
    options.grouped === 'canonical' ? '' : `${promotionRank('j')} DESC,`;
  const groupPosition = `row_number() OVER (PARTITION BY ${groupKey} ORDER BY ${groupPriority}${posted} DESC NULLS LAST,j.id)`;
  /* Relevance, read off the title and the employer only, and only for the rows a
     search returns. The word the reader typed outranks a reviewed equivalent, a
     title that opens with it outranks one that mentions it later, and — for a
     search of two to four words — a title carrying them in the typed order
     outranks one that merely contains them all, which is what separates
     "ოფისის მენეჯერი" from a manager at a head office. */
  const titleNorm = normalized(p('title'));
  const companyNorm = normalized(p('company'));
  const relevance = `((SELECT COALESCE(sum(
      CASE WHEN ${anyTerm(titleNorm, 'grp.value', true)} THEN 5 WHEN ${anyTerm(titleNorm, 'grp.value')} THEN 3 ELSE 0 END
      + CASE WHEN ${opensWith(titleNorm, 'grp.value')} THEN 2 ELSE 0 END
      + CASE WHEN ${anyTerm(companyNorm, 'grp.value')} THEN 2 ELSE 0 END),0)
    FROM jsonb_array_elements(${payload}->'g') grp)${adjacent ? ` + CASE WHEN ${titleNorm} ~ (${payload}->>'j') THEN 6 ELSE 0 END` : ''})`;
  const columns = [
    ...(interleave ? [`${employerKey} AS employer_key`] : []),
    `${promotionRank('j')} AS promotion_rank`,
    `${unless(searching || filters.remote, titleNorm)} AS title_norm`,
    `${searching ? `CASE WHEN j.q_match THEN ${relevance} ELSE 0 END` : '0'} AS relevance`,
    `${unless(searching, companyNorm)} AS company_norm`,
    `${unless(filters.city !== 'ყველა', normalized(p('city')))} AS city_norm`,
    // A source date is trusted only when it is a real calendar date; ss.ge
    // sends 0001-01-01 and hr.gov.ge nothing, both fall back to our publication day.
    `COALESCE(CASE WHEN ${p('datePosted')} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND ${p('datePosted')}>='2000-01-01' THEN ${p('datePosted')} END,to_char(${posted} AT TIME ZONE 'Asia/Tbilisi','YYYY-MM-DD')) AS posted_on`,
    // Most sources omit the period for an ordinary monthly figure; an empty
    // period is monthly unless the text itself says daily, hourly or weekly.
    /* A monthly figure is compared only when it is plausible as a month's pay. Measured on the
       public catalogue: the 99th percentile is 4,000 GEL and nothing lies between 15,000 and a
       placeholder 111,111; below 100 GEL, every record sampled was a day or shift rate a source
       form had labelled "month", or a placeholder like 1. The card still shows the source's text;
       only sorting, the pay filter and the pay spread stop ranking such a number as a wage. A
       rate per square metre, piece, kilogram or tonne is not a month's pay whatever its size. */
    `${unless(pricing, `CASE WHEN ${p('currency')}='GEL' AND ${numericSalary} AND ${salaryAmount} BETWEEN ${monthlyFloor} AND ${monthlyCeiling} AND (${p('salaryPeriod')}='თვე' OR (COALESCE(${p('salaryPeriod')},'')='' AND lower(COALESCE(${p('salary')},'')) !~ '(დღ|საათ|კვირ|hour|dail|day|week|მ²|მ2|კვ\\.?\\s*მ|ცალ|კგ|ტონ)')) THEN ${salaryAmount} END`, 'NULL::numeric')} AS salary_month`,
    /* The daily figure gets a ceiling and no floor. The top of the catalogue was a waiter at
       1,600, a bartender at 1,300 and a cleaner at 1,000 GEL "a day" — monthly wages a source form
       labelled daily — and no record lies between 300 and 999; the highest plausible one is 250.
       At the bottom, 20 or 30 GEL for a promo shift or a day of cleaning is a real day's pay, so
       nothing there is dropped. */
    `${unless(pricing, `CASE WHEN ${p('currency')}='GEL' AND ${numericSalary} AND ${salaryAmount} <= ${dailyCeiling} AND ${p('salaryPeriod')}='დღე' THEN ${salaryAmount} END`, 'NULL::numeric')} AS salary_day`,
    `${unless(folding, groupKey, 'j.id::text')} AS group_key`,
  ];
  const salary =
    filters.salaryPeriod === 'day' ? 'j.salary_day' : 'j.salary_month';
  /* A Tbilisi district with no town beside it ("გლდანი, შეშელიძის #7") is Tbilisi, and a
     posting for the whole country ("საქართველოს მასშტაბით", "რეგიონები") is open in every
     city. Neither is an "other" city. */
  const districtPattern =
    '(^|[^[:alnum:]ა-ჰ])(' +
    tbilisiDistricts
      .map((d) =>
        d === 'ისანი'
          ? 'ის(ან|ნ)'
          : escapeRegex(d.endsWith('ი') ? d.slice(0, -1) : d),
      )
      .join('|') +
    ')';
  // A bare "საქართველო" is a classified with no town given, read from its text instead.
  const nationwidePattern = '(მასშტაბ|მაშტაბ|(^|[^[:alnum:]ა-ჰ])რეგიონებ)';
  const cityCondition = () => {
    if (filters.city === 'ყველა') return 'true';
    if (filters.city === otherCity)
      return `j.city_norm NOT IN ('','საქართველო','საქართველო.') AND NOT EXISTS(SELECT 1 FROM unnest(${bind(cities.map(cityPattern))}::text[]) known WHERE j.city_norm ~ known) AND j.city_norm !~ ${bind(districtPattern)} AND j.city_norm !~ ${bind(nationwidePattern)}`;
    // Stored cities, text fallback and "other" share the same city boundaries.
    const tbilisi =
      filters.city === 'თბილისი'
        ? ` WHEN j.city_norm ~ ${bind(districtPattern)} AND NOT EXISTS(SELECT 1 FROM unnest(${bind(cities.filter((c) => c !== 'თბილისი').map(cityPattern))}::text[]) other WHERE j.city_norm ~ other) THEN true`
        : '';
    const nationwide = options.localCity
      ? ''
      : ` WHEN j.city_norm ~ ${bind(nationwidePattern)} THEN true`;
    return `CASE WHEN j.city_norm ~ ${cityStemPattern} THEN true${tbilisi}${nationwide} WHEN j.city_norm IN ('','საქართველო','საქართველო.') THEN j.city_text ELSE false END`;
  };
  const conditions: Record<FilterKey, string> = {
    query: searching ? 'j.q_match' : 'true',
    city: cityCondition(),
    category:
      filters.category === 'ყველა'
        ? 'true'
        : `${p('category')}=${bind(filters.category)}`,
    subcategory: filters.subcategory
      ? `${normalized(p('title'))} ~ ${bind(subcategoryFor(filters.category, filters.subcategory)!.pattern)}`
      : 'true',
    source:
      filters.source === 'ყველა'
        ? 'true'
        : `j.group_key IN (SELECT m.group_key FROM members m JOIN source_items si ON si.job_id=m.id JOIN sources s ON s.id=si.source_id WHERE NOT s.retired AND s.name=${bind(filters.source)})`,
    // "Pay is stated" needs an actual figure; "by agreement" or "depends on experience" is not one.
    paid: filters.paid ? `COALESCE(${p('salary')},'') ~ '[0-9]'` : 'true',
    // A remote title counts unless the source states the work is on site.
    remote: filters.remote
      ? `(${p('mode')} IN ('დისტანციური','სამუშაო სახლიდან') OR (COALESCE(${p('mode')},'')<>'ადგილზე' AND j.title_norm ~ '(დისტანციურ|\\mremote)'))`
      : 'true',
    salary: [
      filters.salaryPeriod === 'day' ? `${salary} IS NOT NULL` : 'true',
      filters.salaryFrom !== null
        ? `${salary}>=${bind(filters.salaryFrom)}`
        : 'true',
      filters.salaryTo !== null
        ? `${salary}<=${bind(filters.salaryTo)}`
        : 'true',
    ].join(' AND '),
    employment: filters.employment !== 'all' ? 'j.employment_match' : 'true',
    entryLevel: filters.entryLevel ? 'j.entry_level' : 'true',
    postedWithin: filters.postedWithin
      ? `j.posted_on BETWEEN to_char((now() AT TIME ZONE 'Asia/Tbilisi')::date-(${bind(filters.postedWithin)}::int-1),'YYYY-MM-DD') AND ${today}`
      : 'true',
  };
  // The predicate every public surface shares: published snapshot with at
  // least one active source (checked on the row), then a live deadline and no
  // procurement tenders and explicit job-seeker ads (checked on the extracted scalars).
  let base = `${preview ? "j.status IN ('pending','published')" : "j.status='published'"} AND ${snapshot} IS NOT NULL AND EXISTS(SELECT 1 FROM source_items si JOIN sources s ON s.id=si.source_id WHERE si.job_id=j.id AND NOT s.retired)`;
  const visible = base;
  const current = `(CASE WHEN COALESCE(${p('deadline')},'')='' THEN COALESCE(NULLIF(${p('datePosted')},''),to_char(j.created_at AT TIME ZONE 'Asia/Tbilisi','YYYY-MM-DD'))>=${undatedSince} ELSE ${p('deadline')}>=${today} END) AND NOT (lower(${p('title')}) ~ '^(ტენდერი([[:space:]]|$)|tender[[:space:]]+for[[:space:]]|(?:სამსახურის[[:space:]]+მაძიებელი|ვეძებ[[:space:]]+სამსახურს)(?:[[:space:]!.,]|$))')`;
  if (params.has('ids'))
    base += ` AND j.id=ANY(${bind(
      (params.get('ids') || '')
        .split(',')
        .filter((id) => z.uuid().safeParse(id).success)
        .slice(0, 100),
    )}::uuid[])`;
  if (options.jobIds)
    base += ` AND j.id=ANY(${bind([...options.jobIds])}::uuid[])`;
  if (params.has('exclude'))
    base += ` AND NOT (j.id=ANY(${bind(
      (params.get('exclude') || '')
        .split(',')
        .filter((id) => z.uuid().safeParse(id).success)
        .slice(0, 100),
    )}::uuid[]))`;
  // Quick choice only shows vacancies a CV can be mailed to; the deck still
  // reads the address itself and skips one that is not an application inbox.
  if (params.get('withEmail') === '1')
    base += ` AND ${snapshot}::text ~* '[a-z0-9._%+-]+@[a-z0-9-]+(\\.[a-z0-9-]+)*\\.[a-z]{2,}'`;
  const groupRank = grouped
    ? `,${groupPosition} AS group_rank`
    : ',1::bigint AS group_rank';
  // Members of every group present in the result. A lookup by id must also see
  // duplicates outside its restricted set; the indexed import fingerprint (the
  // same three fields, taken from the draft) narrows that scan to candidates.
  // Membership needs no filter answers, only the key. Two indexed lookups joined by
  // UNION: an OR between them made the planner scan jobs and source_items (37 ms
  // instead of 0.6 ms per vacancy page on production, 2026-11-27).
  // The duplicate-key branch repeats status='published' so the partial index applies.
  const members = params.has('ids')
    ? `SELECT j.id,${groupKey} AS group_key,j.p_title,${posted} AS posted_at FROM (${extraction('j', false)} FROM jobs j ${scalarRecord('j')} WHERE ${visible} AND j.id IN (SELECT f.id FROM jobs f WHERE f.fingerprint IN (SELECT fingerprint FROM searchable) UNION SELECT d.id FROM jobs d WHERE d.status='published' AND d.search_duplicate_key IN (SELECT p_duplicate FROM searchable)) OFFSET 0) j WHERE ${current} AND ${groupKey} IN (SELECT group_key FROM searchable)`
    : `SELECT j.id,j.group_key,j.p_title,${posted} AS posted_at FROM searchable j`;
  /* Candidates first, so the rest of the plan only asks whether a row is in that
     set. The visibility a candidate needs is its own — retired sources, deadlines
     and grouping are decided on the page, where they are decided for every row. */
  const hits = searching
    ? `${hitsCte('hits', groups, preview, bind)}, ${deeper ? `${hitsCte('deeper', deeper, preview, bind)}, ` : ''}${titled ? `${hitsCte('titled', titled, preview, bind)}, ` : ''}`
    : '';
  const cte = `WITH ${hits}searchable AS MATERIALIZED (SELECT j.*,${columns.join(',')}${groupRank} FROM (${extraction('j')} FROM jobs j ${scalarRecord('j')} WHERE ${base} OFFSET 0) j WHERE ${current}), members AS MATERIALIZED (${members})`;
  const kept = grouped ? 'j.group_rank=1' : 'true';
  const keys = Object.keys(conditions) as FilterKey[];
  // searchable already satisfies the base predicate; only the grouping and the
  // filters are evaluated again on the page.
  const where = [kept, ...keys.map((key) => `(${conditions[key]})`)].join(
    ' AND ',
  );
  const all = (except?: FilterKey) =>
    keys
      .filter(
        (key) =>
          key !== except && !(except === 'category' && key === 'subcategory'),
      )
      .map((key) => `"${key}"`)
      .join(' AND ');
  const widened =
    searching && deeper
      ? `,(SELECT count(*)::int FROM matches WHERE q_deep AND ${all('query')}) deep_total`
      : '';
  const children = subcategories.filter(
    (item) => item.category === filters.category,
  );
  // These literals come only from the static role catalogue, never URL input.
  // Keep metric-only values out of args: callers also execute cte/where alone.
  const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;
  const childFacets = children.length
    ? `(SELECT jsonb_agg(facet) FROM (SELECT child.id,count(m.title) FILTER (WHERE m.title ~ child.pattern)::int count FROM (VALUES ${children.map((item) => `(${literal(item.id)},${literal(item.pattern)})`).join(',')}) child(id,pattern) LEFT JOIN (SELECT title FROM matches WHERE ${all('subcategory')}) m ON true GROUP BY child.id) facet)`
    : "'[]'::jsonb";
  const metrics = `${cte}, matches AS MATERIALIZED (SELECT ${p('category')} AS category_name,${children.length ? `${normalized(p('title'))} AS title,` : ''}${searching && deeper ? 'j.q_deep,' : ''}${keys.map((key) => `COALESCE((${conditions[key]}),false) AS "${key}"`).join(',')} FROM searchable j WHERE ${kept})
    SELECT (SELECT count(*)::int FROM matches WHERE ${all()}) total,
    (SELECT count(*)::int FROM matches WHERE ${all('category')}) category_total,
    COALESCE((SELECT jsonb_agg(c) FROM (SELECT category_name name,count(*)::int count FROM matches WHERE ${all('category')} GROUP BY category_name) c),'[]'::jsonb) categories,
    ${childFacets} subcategories,
    jsonb_build_object(${keys.map((key) => `'${key}',(SELECT count(*)::int FROM matches WHERE ${all(key)})`).join(',')}) relaxed${widened}`;
  // Canonical and explicit sorts retain their chronological tie-breakers.
  const newest = `j.posted_on DESC,${posted} DESC`;
  // Rank only surviving, filtered vacancies, before pagination. Unknown employers
  // each get their own turn; prefixes keep ids distinct from real employer names.
  const listingRows = interleave
    ? `(SELECT j.*,row_number() OVER (PARTITION BY j.posted_on,CASE WHEN length(j.employer_key)<2 OR j.employer_key IN (${genericEmployers}) THEN 'id:'||j.id::text ELSE 'company:'||j.employer_key END ORDER BY ${posted} DESC,j.id) AS employer_rank FROM searchable j WHERE ${where}) j`
    : `searchable j WHERE ${where}`;
  let ordering = interleave
    ? `j.posted_on DESC,j.employer_rank ASC,${posted} DESC`
    : newest;
  if (params.get('sort') === 'salary')
    ordering = `${salary} DESC NULLS LAST,${newest}`;
  if (params.get('sort') === 'deadline')
    ordering = `NULLIF(${p('deadline')},'') ASC NULLS LAST,${newest}`;
  // Relevance is now a choice rather than the unstated default: an address
  // without a sort is the newest list, typed search or not.
  if (searching && params.get('sort') === 'relevance')
    ordering = `j.relevance DESC,${newest}`;
  if (searching && titled && ['', 'new'].includes(params.get('sort') || ''))
    ordering = `j.q_title DESC,${ordering}`;
  return {
    where,
    args,
    ordering,
    listingRows,
    metrics,
    filters,
    cte,
    grouped,
    queryTerms,
  };
}
/* What the same search would find with one of its words taken off. Asked only
   when nothing was found at all, so the ordinary search never pays for it: each
   candidate set is one more index lookup, and the visible rows are already
   gathered by the plan the other filters describe. */
export function shorterSearches(params: URLSearchParams, preview = false) {
  const query = readSearch(params).query;
  const groups = matchGroups(query);
  if (groups.length < 2) return null;
  // Offered back in the reader's own words, not in the stems the search uses.
  const typed = searchTerms(query);
  const withoutQuery = new URLSearchParams(params);
  withoutQuery.delete('q');
  const plan = searchPlan(withoutQuery, preview, { grouped: true });
  const args = [...plan.args];
  const bind = (value: unknown) => {
    args.push(value);
    return `$${args.length}`;
  };
  /* Each word dropped in turn, and — when the query names an occupation — that occupation
     alone: "მტვირთავი ღამის ცვლა" should fall back to the loaders, not to "ღამის ცვლა". */
  const role = groups.map((group) => group.s === 'title');
  const options = groups.map((_, index) => ({
    positions: groups.map((_g, i) => i).filter((i) => i !== index),
  }));
  const roleOnly = groups.map((_g, i) => i).filter((i) => role[i]);
  if (roleOnly.length && roleOnly.length < groups.length - 1)
    options.push({ positions: roleOnly });
  const statement =
    'WITH ' +
    options
      .map((option, index) =>
        hitsCte(
          `kept${index}`,
          option.positions.map((i) => groups[i]),
          preview,
          bind,
        ),
      )
      .join(',') +
    ',' +
    plan.cte.slice('WITH '.length) +
    ` SELECT jsonb_build_object(${options
      .map(
        (_option, index) =>
          `'${index}',(SELECT count(*)::int FROM searchable j WHERE ${plan.where} AND j.id IN (SELECT id FROM kept${index}))`,
      )
      .join(',')}) dropped`;
  return {
    statement,
    args,
    options: options.map((option) => ({
      words: option.positions.map((i) => typed[i]).filter(Boolean),
      keepsRole: option.positions.some((i) => role[i]),
    })),
    namesRole: role.some(Boolean),
  };
}
