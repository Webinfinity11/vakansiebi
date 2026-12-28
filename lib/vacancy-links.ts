import type { Vacancy } from './types';
import { safeExternalUrl } from './vacancy-media';
import { applicationDestination } from './vacancy-details';
/* Job boards we import from. The public page does not link back to them (owner,
   2026-12-21); employers' own sites and application forms stay. */
const jobBoards = [
  'jobs.ge', 'hr.ge', 'hr.gov.ge', 'myjobs.ge', 'ss.ge', 'samushao.ge',
  'gancxadebebi.ge', 'joob.ge', 'unijobs.ge', 'mushebi.ge', 'infobatumi.ge',
  'awork.ge', 'worknet.moh.gov.ge', 'job.tl', 'dk.ge', 'cv.ge',
  'jobify.ge', 'teacherjobs.ge', 'bemor.io', 'hrgeorgia.ge', 'findjobs.ge',
];
export function isJobBoardUrl(url: string | undefined) {
  if (!url) return false;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return jobBoards.some((board) => host === board || host.endsWith('.' + board));
  } catch {
    return false;
  }
}

export function vacancyLinks(job: Pick<Vacancy, 'applicationLinks'>) {
  const application = applicationDestination(job);
  return [
    ...new Map(
      (job.applicationLinks || [])
        .filter((link) => safeExternalUrl(link.url))
        .filter(
          (link) =>
            link.url === application?.url || !isJobBoardUrl(link.url),
        )
        .map((link) => [link.url, link]),
    ).values(),
  ].map((link) => ({
    ...link,
    application: link.url === application?.url,
    label:
      link.url === application?.url
        ? 'განაცხადის შევსება'
        : /^https?:\/\/|^[\w.-]+\.[a-z]{2,}$/i.test(link.label)
          ? 'დამსაქმებლის გვერდის ნახვა'
          : link.label,
    host: new URL(link.url).hostname,
  }));
}
export function descriptionWithoutRepeatedLinks(
  text: string,
  links: { url: string }[],
) {
  const urls = new Set(links.map((link) => link.url));
  return text
    .replace(/https:\/\/[^\s<>"']+/g, (value) =>
      urls.has(value.replace(/[.,;]+$/, '')) ? '' : value,
    )
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
