import { unstable_cache } from 'next/cache';
import { publicRead, searchPlan } from './search-plan';
import { companySalary } from '../company-salary';

/* The stated pay across every active vacancy of one employer, not only the page
   on screen. Held for an hour, like the salary pages it mirrors. */
export const companySalaryFor = unstable_cache(
  async (slug: string, jobIds: readonly string[]) => {
    const plan = searchPlan(new URLSearchParams(), false, {
      grouped: true,
      pricing: true,
      jobIds,
    });
    const { rows } = await publicRead(
      `${plan.cte} SELECT j.p_title AS title, j.salary_month AS month, j.salary_day AS day FROM searchable j WHERE ${plan.where}`,
      plan.args,
    );
    return companySalary(rows);
  },
  ['company-salary-v1'],
  { revalidate: 3600 },
);
