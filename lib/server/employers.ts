import { companyBrandingRevision } from './company-job-branding';
import { z } from 'zod';
import { db, transaction } from './db';
import { publicRead, searchPlan } from './search-plan';
import { employerJobCount } from '../employer-job-count';
import { ApiError } from './auth';
import {
  candidatePairs,
  employerIdentity,
  employerSlug,
  legacyEmployerSlug,
  employerUrlSlugs,
  mergedIdentities,
} from '../employer-identity';
import { companyKey } from '../company-key';
import { logoCompanyKey } from '../company-logo-identity';
import { safeLogoUrl } from '../vacancy-media';
import { resolveCompanyLogos } from './company-logos';
import { companyLocationNames } from '../company-locations';
import { gunzipSync, gzipSync } from 'node:zlib';
import { employerPagesTag, expireSharedCache, sharedCache } from './shared-cache';

export type EmployerName = { name: string; count: number };
export type EmployerCandidate = {
  a: string;
  b: string;
  left: EmployerName[];
  right: EmployerName[];
};

/* Every published employer under its identity, with a person's merges applied. Persons on ss.ge
   and placeholder names have no identity and are left out. */
export async function employerDirectory() {
  const [{ rows }, decisions] = await Promise.all([
    db().query(
      `SELECT btrim(j.published->>'company') AS name,
              COALESCE(j.published->>'logoUrl','')<>'' AS logo,
              count(DISTINCT j.id)::int AS n,
              array_agg(DISTINCT si.source_id) AS sources
         FROM jobs j JOIN source_items si ON si.job_id=j.id
        WHERE j.status='published' AND COALESCE(j.published->>'company','')<>''
        GROUP BY 1,2`,
    ),
    db().query('SELECT a,b,decision FROM employer_decisions'),
  ]);
  const root = mergedIdentities(
    decisions.rows
      .filter((d) => d.decision === 'merge')
      .map((d) => [d.a, d.b] as const),
  );
  const own = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const id = employerIdentity(r.name, r.sources, r.logo);
    if (!id) continue;
    const names = own.get(id) || new Map<string, number>();
    names.set(r.name, (names.get(r.name) || 0) + r.n);
    own.set(id, names);
  }
  return { own, root, decisions: decisions.rows as { a: string; b: string }[] };
}

const list = (names?: Map<string, number>) =>
  [...(names || [])]
    .map(([name, count]) => ({ name, count }))
    .sort((x, y) => y.count - x.count);

/* Near spellings nobody has answered yet, largest first, without pairs already joined. */
export async function employerCandidates(limit = 60) {
  const { own, root, decisions } = await employerDirectory();
  const answered = new Set(decisions.map((d) => `${d.a}\n${d.b}`));
  const total = (id: string) =>
    [...(own.get(id)?.values() || [])].reduce((s, n) => s + n, 0);
  return candidatePairs([...own.keys()])
    .filter(([a, b]) => !answered.has(`${a}\n${b}`) && root(a) !== root(b))
    .sort((x, y) => total(y[0]) + total(y[1]) - total(x[0]) - total(x[1]))
    .slice(0, limit)
    .map(([a, b]) => ({
      a,
      b,
      left: list(own.get(a)),
      right: list(own.get(b)),
    }));
}

const decisionSchema = z.object({
  a: z.string().min(1).max(300),
  b: z.string().min(1).max(300),
  decision: z.enum(['merge', 'separate']),
});
export async function decideEmployers(input: unknown) {
  const data = decisionSchema.parse(input);
  if (data.a === data.b) throw new ApiError('ორივე მხარე ერთი სახელია');
  const [a, b] = data.a < data.b ? [data.a, data.b] : [data.b, data.a];
  await transaction(async (c) => {
    const before = (
      await c.query(
        'SELECT * FROM employer_decisions WHERE a=$1 AND b=$2 FOR UPDATE',
        [a, b],
      )
    ).rows[0];
    await c.query(
      `INSERT INTO employer_decisions(a,b,decision) VALUES($1,$2,$3)
       ON CONFLICT (a,b) DO UPDATE SET decision=excluded.decision, decided_at=now(),automatic=false,evidence=NULL`,
      [a, b, data.decision],
    );
    await c.query(
      'INSERT INTO audit_log(action,actor,before_data,after_data) VALUES($1,$2,$3,$4)',
      [
        'employer.decide',
        'admin',
        before || null,
        { a, b, decision: data.decision },
      ],
    );
  });
  clearEmployerPagesCache();
  return { a, b, decision: data.decision };
}

export function clearEmployerPagesCache() {
  pages = null;
  directory = null;
  expireSharedCache(employerPagesTag);
}

/* One published vacancy establishes a company page, even after that vacancy ends. */
export const employerPageMinimum = 1;
export type EmployerPage = {
  slug: string;
  name: string;
  logoUrl: string;
  names: string[];
  jobIds: string[];
  example: { title: string; category: string; city: string };
  cities: { name: string; count: number }[];
};

// Stored scalars mirror the published snapshot on every write and avoid repeatedly
// decompressing it across the catalogue. Only logoUrl still needs the snapshot.
// Aggregate repeated employer attributes in PostgreSQL; only job IDs repeat on the wire.
export const employerRowsSql = `WITH evidence AS (
  SELECT j.id, CASE WHEN j.status='published' THEN jsonb_build_object(
           'company',j.search_company,'city',j.search_city,'title',j.search_title,
           'category',j.search_category,'logoUrl',j.published->>'logoUrl',
           'source',j.published->>'source','url',j.published->>'url')
         ELSE coalesce(j.published,j.draft) END AS snapshot,
         array_agg(DISTINCT si.source_id ORDER BY si.source_id) AS sources
    FROM jobs j JOIN source_items si ON si.job_id=j.id
   WHERE (j.status='published' OR (j.status='archived' AND j.published_at IS NOT NULL))
     AND j.employer_suppression_id IS NULL
     AND (j.status='published' OR NOT EXISTS (SELECT 1 FROM employer_page_history h WHERE h.job_id=j.id))
   GROUP BY j.id
  UNION ALL
  SELECT h.job_id,h.snapshot,h.sources FROM employer_page_history h
   WHERE NOT EXISTS (SELECT 1 FROM jobs j WHERE j.id=h.job_id AND j.status='published')
), visible AS (
  SELECT id::text, btrim(snapshot->>'company') AS name,
         coalesce(snapshot->>'logoUrl','') AS logo,
         btrim(coalesce(snapshot->>'city','')) AS city,
         coalesce(snapshot->>'title','') AS title,
         coalesce(snapshot->>'category','') AS category,sources
    FROM evidence WHERE coalesce(snapshot->>'company','')<>''
      AND employer_suppression_for(snapshot) IS NULL
)
SELECT name,logo,city,sources,min(title) AS title,min(category) AS category,array_agg(id ORDER BY id) AS ids
  FROM visible GROUP BY name,logo,city,sources ORDER BY min(id)`;

/** Checked outside the identity cache: a removal must hide an already cached page too. */
export async function employerPageSuppressed(employer: EmployerPage) {
  const { rows } = await publicRead(
    `SELECT EXISTS (
       SELECT 1 FROM employer_suppressions s WHERE s.active AND (
         EXISTS (SELECT 1 FROM unnest($1::text[]) n WHERE employer_removal_key(n)=ANY(s.company_keys))
         OR EXISTS (SELECT 1 FROM removed_vacancies r WHERE r.suppression_id=s.id AND r.job_id=ANY($2::uuid[]))
         OR EXISTS (SELECT 1 FROM employer_page_history h WHERE h.job_id=ANY($2::uuid[])
           AND employer_suppression_for(h.snapshot)=s.id)
       ) AND NOT EXISTS (
         SELECT 1 FROM jobs j WHERE j.id=ANY($2::uuid[]) AND j.employer_suppression_id IS NULL
           AND (j.status='published' OR (j.status='archived' AND j.published_at IS NOT NULL))
           AND employer_source_allowed(coalesce(j.published,j.draft),s.allowed_source_hosts)
         UNION ALL
         SELECT 1 FROM employer_page_history h WHERE h.job_id=ANY($2::uuid[])
           AND employer_source_allowed(h.snapshot,s.allowed_source_hosts)
       )
     ) AS suppressed`,
    [employer.names, employer.jobIds],
  );
  return Boolean(rows[0].suppressed);
}

type EmployerRow = {
  name: string;
  logo: string;
  city: string;
  sources: string[];
  title: string;
  category: string;
  ids: string[];
};
type EmployerDecision = { a: string; b: string; decision: string };

/* The rows are the costliest read on the site (about four seconds). They are kept once for
   every server instance, gzipped: as JSON they pass the 2 MB a shared entry may hold. */
async function employerRows() {
  const packed = await sharedCache(
    ['employer-rows-v1'],
    [employerPagesTag],
    employerPagesTtl / 1000,
    async () => {
      const [{ rows }, { rows: decisions }] = await Promise.all([
        publicRead(employerRowsSql),
        publicRead('SELECT a,b,decision FROM employer_decisions'),
      ]);
      return gzipSync(JSON.stringify({ rows, decisions })).toString('base64');
    },
  );
  return JSON.parse(gunzipSync(Buffer.from(packed, 'base64')).toString()) as {
    rows: EmployerRow[];
    decisions: EmployerDecision[];
  };
}

async function buildEmployerPages() {
  const { rows, decisions: decisionRows } = await employerRows();
  const decisions = { rows: decisionRows };
  const root = mergedIdentities(
    decisions.rows
      .filter((d) => d.decision === 'merge')
      .map((d) => [d.a, d.b] as const),
  );
  const answered = new Set(
    decisions.rows.map((d: { a: string; b: string }) => `${d.a}\n${d.b}`),
  );
  type Group = {
    ids: string[];
    names: Map<string, number>;
    cities: Map<string, number>;
    logo: string;
    example: EmployerPage['example'];
  };
  const groups = new Map<string, Group>();
  for (const r of rows) {
    const identity = employerIdentity(r.name, r.sources, Boolean(r.logo));
    if (!identity) continue;
    const key = root(identity);
    const g: Group = groups.get(key) || {
      ids: [],
      names: new Map(),
      cities: new Map(),
      logo: '',
      example: { title: r.title, category: r.category, city: r.city },
    };
    g.ids.push(...r.ids);
    g.names.set(r.name, (g.names.get(r.name) || 0) + r.ids.length);
    for (const city of companyLocationNames(String(r.city)))
      g.cities.set(city, (g.cities.get(city) || 0) + r.ids.length);
    g.logo ||= r.logo;
    groups.set(key, g);
  }
  const ranked = (m: Map<string, number>) =>
    [...m]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const bySlug = new Map<string, EmployerPage>();
  const byJob = new Map<string, string>();
  /* Two employers whose spellings cannot be told apart get no page at all until a person says
     whether they are one. A page under a name that may belong to someone else is worse than none;
     their vacancies stay in the catalogue either way. */
  const unresolved = new Set(
    candidatePairs([...groups.keys()])
      .filter(([a, b]) => !answered.has(`${a}\n${b}`) && root(a) !== root(b))
      .flat(),
  );
  const ordered = [...groups]
    .filter(
      ([identity, g]) =>
        g.ids.length >= employerPageMinimum && !unresolved.has(identity),
    )
    .sort(
      (a, b) => b[1].ids.length - a[1].ids.length || a[0].localeCompare(b[0]),
    );
  const { slugs, aliases } = employerUrlSlugs(
    ordered.map(([identity, g]) => ({
      identity,
      name: ranked(g.names)[0].name,
    })),
  );
  for (const [identity, g] of ordered) {
    const names = ranked(g.names);
    const slug = slugs.get(identity)!;
    bySlug.set(slug, {
      slug,
      name: names[0].name,
      logoUrl: g.logo,
      names: names.map((x) => x.name),
      jobIds: g.ids,
      example: g.example,
      // Filters need every location; each display chooses its own short list.
      cities: ranked(g.cities),
    });
    for (const id of g.ids) byJob.set(id, slug);
  }
  // Keep every known spelling reachable when a different spelling becomes most common.
  for (const page of bySlug.values()) {
    for (const name of page.names) {
      for (const old of [employerSlug(name), legacyEmployerSlug(name)]) {
        if (old !== page.slug && !bySlug.has(old) && !aliases.has(old))
          aliases.set(old, page.slug);
      }
    }
  }
  return { bySlug, byJob, aliases };
}

let pages: { at: number; value: ReturnType<typeof buildEmployerPages> } | null =
  null;
/* Rebuilt at most every thirty minutes per server instance: sources are collected every three
   hours, and the build was the costliest query on 2026-09-21 (a sequential scan of jobs). A
   failed build is forgotten at once so the next request tries again. */
const employerPagesTtl = 1_800_000;
export function employerPages() {
  if (!pages || Date.now() - pages.at > employerPagesTtl) {
    const value = buildEmployerPages().catch((error) => {
      pages = null;
      throw error;
    });
    pages = { at: Date.now(), value };
  }
  return pages.value;
}

/* For a page that only links to an employer: never waits for a cold directory. The first caller
   starts the build and renders without the link; later ones get it. */
export async function employerPagesIfReady() {
  const fresh =
    pages && Date.now() - pages.at <= employerPagesTtl ? pages.value : null;
  if (!fresh) {
    employerPages().catch(() => {});
    return null;
  }
  const settled = await Promise.race([
    fresh.then((v) => v).catch(() => null),
    new Promise<undefined>((r) => setTimeout(r, 0)),
  ]);
  return settled || null;
}

export type DirectoryEmployer = {
  slug: string;
  name: string;
  logoUrl: string;
  jobs: number;
  cities: string[];
};

/* The companies page: every employer page whose company has a logo. A letter in a circle is
   fine beside one vacancy; a wall of them is not a directory anyone wants to browse. The logo
   is found the way the company page finds it — an admin's own, then one a source embedded on a
   current vacancy, then one shared from another spelling of the same employer. */
async function buildEmployerDirectory(
  pages: Awaited<ReturnType<typeof buildEmployerPages>>,
): Promise<DirectoryEmployer[]> {
  const list = [...pages.bySlug.values()];
  // One catalogue scan for all companies, with the public list's visibility
  // and grouping keys. Raw job IDs include duplicates and hidden postings.
  const plan = searchPlan(new URLSearchParams(), false, { grouped: true });
  const visible = await publicRead(
    // Keep every member so an employer's subset can count its own distinct
    // groups even if the catalogue-wide representative is another spelling.
    `${plan.cte} SELECT j.id::text AS id,j.group_key FROM searchable j`,
    plan.args,
  );
  const visibleGroups = new Map<string, string>(
    visible.rows.map((row) => [row.id, row.group_key]),
  );
  const owned = await publicRead(
    `SELECT o.job_id::text, p.logo_url FROM company_job_ownership o
     JOIN company_profiles p USING(company_key) WHERE o.job_id=ANY($1::uuid[]) AND p.approval_status='approved'`,
    [list.flatMap((p) => p.jobIds)],
  );
  const ownedLogos = new Map<string, string>(owned.rows.map((row) => [row.job_id, row.logo_url]));
  const profiles = new Map<string, string>(
    (
      await publicRead(
        `SELECT company_key, logo_url FROM company_profiles
          WHERE logo_url<>'' AND approval_status='approved' AND profile_verified AND company_key=ANY($1::text[])`,
        [list.flatMap((p) => p.names.map(companyKey))],
      )
    ).rows.map((r) => [r.company_key, r.logo_url]),
  );
  const own = (p: EmployerPage) =>
    p.jobIds.map((id) => ownedLogos.get(id)).find(Boolean) ||
    p.names.map((n) => profiles.get(companyKey(n))).find(Boolean) ||
    safeLogoUrl(p.logoUrl) ||
    '';
  const shared = await resolveCompanyLogos(
    list.filter((p) => !own(p)).flatMap((p) => p.names),
  );
  return list
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      logoUrl:
        own(p) ||
        p.names
          .map((n) => shared.get(logoCompanyKey(n))?.logoUrl)
          .find(Boolean) ||
        '',
      jobs: employerJobCount(p.jobIds, visibleGroups),
      cities: p.cities.slice(0, 2).map((c) => c.name),
    }))
    .filter((e) => e.logoUrl && e.jobs > 0)
    .sort((a, b) => b.jobs - a.jobs || a.name.localeCompare(b.name, 'ka'));
}

let directory: {
  revision: string;
  at: number;
  from: ReturnType<typeof buildEmployerPages>;
  value: Promise<DirectoryEmployer[]>;
} | null = null;
/** Refresh live counts each minute even while employer identities are cached. */
export async function companiesDirectory() {
  const revision = await companyBrandingRevision();
  const from = employerPages();
  if (directory?.revision !== revision || directory?.from !== from || Date.now() - directory.at >= 60_000) {
    const value = from.then(buildEmployerDirectory).catch((error) => {
      directory = null;
      throw error;
    });
    directory = { revision, at: Date.now(), from, value };
  }
  return directory.value;
}
