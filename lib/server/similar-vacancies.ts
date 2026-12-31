import { keepCacheReadAlive } from './cache-read';
import { unstable_cache } from 'next/cache';
import { publicRead, searchPlan } from './search-plan';
import { publicJobs } from './jobs';
import {
  roleTerms,
  similarity,
  type SimilarVacancy,
} from '../similar-vacancies';
import type { PublicJob } from '../types';

export async function similarVacancies(
  job: PublicJob,
  excluded = '',
): Promise<SimilarVacancy[]> {
  // Reuse publication, expiry and retired-source guards; hidden jobs affect every candidate.
  const plan = searchPlan(new URLSearchParams({ exclude: excluded }));
  const args = [...plan.args];
  const bind = (value: unknown) => {
    args.push(value);
    return `$${args.length}`;
  };
  const terms = bind(roleTerms(job.title));
  const city = bind(job.city);
  const category = bind(job.category);
  const id = bind(job.id);
  const overlap = `(SELECT count(*) FROM unnest(${terms}::text[]) term WHERE strpos(lower(normalize(COALESCE(j.p_title,''),NFKC)),term)>0)`;
  const sameCity = `lower(COALESCE(j.p_city,''))=lower(${city}) AND ${city} NOT IN ('','სხვა','საქართველო')`;
  const sameCategory = `j.p_category=${category} AND ${category} NOT IN ('','სხვა')`;
  const rows = (
    await publicRead(
      `${plan.cte} SELECT j.id,record.published FROM searchable j JOIN jobs record ON record.id=j.id WHERE ${plan.where} AND j.id<>${id}::uuid AND (${overlap}>0 OR (${sameCity} AND ${sameCategory})) ORDER BY ${overlap} DESC,(${sameCity}) DESC,j.published_at DESC,j.id LIMIT 40`,
      args,
    )
  ).rows;
  const ranked = rows
    .map((row) => ({
      id: row.id as string,
      match: similarity(job, { ...row.published, id: row.id } as PublicJob),
    }))
    .filter((item) => item.match !== null)
    .sort((a, b) => b.match!.score - a.match!.score)
    .slice(0, 6);
  if (!ranked.length) return [];
  const result = await publicJobs(
    new URLSearchParams({
      ids: ranked.map((item) => item.id).join(','),
      summary: '1',
    }),
    false,
    { skipSavedAvailability: true },
  );
  return ranked.flatMap((item) => {
    const candidate = result.jobs.find((j) => j.id === item.id);
    return candidate ? [{ job: candidate, reasons: item.match!.reasons }] : [];
  });
}

/** Cache public, unfiltered recommendations; reader-specific exclusions stay in the API. */
export async function cachedSimilarVacancies(
  job: PublicJob,
): Promise<SimilarVacancy[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const cached = unstable_cache(
      () => keepCacheReadAlive(similarVacancies(job)),
      ['similar-vacancies-v2', job.id],
      { revalidate: 3600, tags: ['company-branding'] },
    );
    return await Promise.race([
      cached(),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), 4000);
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
