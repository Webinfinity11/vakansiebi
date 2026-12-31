import { cache } from 'react';
import { z } from 'zod';
import { publicJobs } from './jobs';
import type { PublicJob } from '../types';
export type VacancyPageJob = PublicJob & {
  companyOwned?: boolean;
};
// Normalize before React compares arguments so the layout, metadata and
// page share one lookup. Draft reads keep their own request-local key.
export function getVacancyPage(id: string, preview = false) {
  return readVacancy(id, preview, false);
}

// Only HTML and public sharing images opt in. Application checks, saved
// lists and previews keep their original uncached database reads.
export function getDisplayVacancy(id: string, preview = false) {
  return readVacancy(id, preview, !preview);
}
const readVacancy = cache(
  async (id: string, preview: boolean, cacheDetail: boolean): Promise<VacancyPageJob | null> => {
    if (!z.uuid().safeParse(id).success) return null;
    const result = await publicJobs(new URLSearchParams({ ids: id }), preview, {
      skipSavedAvailability: true,
      includeOwnership: true,
      cacheDetail,
    });
    return result.jobs[0] ?? null;
  },
);
