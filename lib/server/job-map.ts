import { db } from './db';
import { jobCompanyProfiles } from './company-job-branding';
import { workplaceDistricts } from '../map-address';

export type MapVacancy = {
  id: string;
  title: string;
  company: string;
  salary: string;
  salaryPeriod: string;
  logoUrl: string;
  category: string;
  city: string;
  premium: boolean;
  datePosted: string;
  /** One or more precise workplaces: [lat, lon, label]. */
  places: [number, number, string][];
  /** Districts explicitly supplied alongside a workplace, keyed by its address. */
  placeDistricts?: Record<string, string>;
};

/* Every published vacancy with at least one precisely placed workplace. Small enough to send
   whole — a few thousand rows — so the map clusters and filters in the browser without a
   request per pan. Merged duplicates are left out: the canonical record carries the pin. */
export async function mapVacancies(): Promise<MapVacancy[]> {
  const { rows } = await db().query<MapVacancy & { addressText: string }>(
    `SELECT j.id::text AS id,
       j.published->>'title' AS title,
       coalesce(j.published->>'company', '') AS company,
       coalesce(j.published->>'salary', '') AS salary,
       coalesce(j.published->>'salaryPeriod', '') AS "salaryPeriod",
       coalesce(j.published->>'logoUrl', '') AS "logoUrl",
       coalesce(j.published->>'category', '') AS category,
       coalesce(j.published->>'city', '') AS city,
       coalesce((SELECT c.source FROM job_place_checks c WHERE c.job_id=j.id), '') AS "addressText",
       (j.placement_tier IN ('vip','premium') AND j.placement_expires_at > now()) AS premium,
       coalesce(NULLIF(j.published->>'datePosted', ''), to_char(j.published_at AT TIME ZONE 'Asia/Tbilisi', 'YYYY-MM-DD'), '') AS "datePosted",
       json_agg(json_build_array(p.lat, p.lon, p.label) ORDER BY p.query) AS places
     FROM job_places p JOIN jobs j ON j.id = p.job_id
     WHERE j.status = 'published'
       -- The board's own visibility: active source, live deadline (or undated within 30 days), no tenders or seeker ads.
       AND EXISTS (SELECT 1 FROM source_items si JOIN sources s ON s.id = si.source_id
                    WHERE si.job_id = j.id AND NOT s.retired)
       AND (
         CASE
           WHEN coalesce(j.published->>'deadline', '') = '' THEN
             coalesce(NULLIF(j.published->>'datePosted', ''), to_char(j.created_at AT TIME ZONE 'Asia/Tbilisi', 'YYYY-MM-DD'))
               >= to_char((now() AT TIME ZONE 'Asia/Tbilisi') - interval '30 days', 'YYYY-MM-DD')
           ELSE
             j.published->>'deadline' >= to_char(now() AT TIME ZONE 'Asia/Tbilisi', 'YYYY-MM-DD')
         END
       )
       AND NOT (lower(j.published->>'title') ~ '^(ტენდერი([[:space:]]|$)|tender[[:space:]]+for[[:space:]]|(?:სამსახურის[[:space:]]+მაძიებელი|ვეძებ[[:space:]]+სამსახურს)(?:[[:space:]!.,]|$))')
     GROUP BY j.id
     ORDER BY premium DESC, j.published_at DESC NULLS LAST
     LIMIT 5000`,
  );
  const profiles = await jobCompanyProfiles(rows);
  return rows.map(({ addressText, ...vacancy }) => ({
    ...vacancy,
    logoUrl: profiles.get(vacancy.id)?.logo_url || vacancy.logoUrl,
    placeDistricts: workplaceDistricts(addressText, vacancy.city),
  }));
}
