import { load } from 'cheerio';
import { sourceNames, type Vacancy } from '../../lib/types';
import { safeLogoUrl } from '../../lib/vacancy-media';
import { cleanText, georgianDate } from './index';
import { UnpublishableVacancy, type ListedLink, type SourceModule } from './module';

const origin = 'https://vacancy.psp.ge';
const compact = (value: string) => value.replace(/\s+/g, ' ').trim();
function identity(url: URL): string | null {
  if (url.origin !== origin || url.username || url.password || url.search || url.hash)
    return null;
  return url.pathname.match(/^\/clientside\/application\/([a-f0-9]{16})$/)?.[1] || null;
}
function listings(html: string): ListedLink[] {
  const $ = load(html);
  const table = $('table.table_custom');
  if (table.length !== 1 || !table.find('tbody').length)
    throw Error('PSP vacancy listing missing');
  const links = new Map<string, ListedLink>();
  table.find('tr.vacancy-row').each((_, el) => {
    const row = $(el);
    // A permanent talent-pool invitation is not a vacancy.
    if (compact(row.attr('data-category') || '').toLowerCase() === 'join us') return;
    const url = new URL(row.find('a[href]').attr('href') || '/', origin);
    const id = identity(url);
    if (!id || !compact(row.find('.font-15').text()))
      throw Error('PSP listing identity missing');
    links.set(id, { externalId: id, url: url.href, hints: { city: compact(row.attr('data-city') || '') } });
  });
  // Do not silently declare a redesigned or paginated board complete.
  if (table.find('tr').length && !table.find('tr.vacancy-row').length)
    throw Error('PSP listing rows changed');
  if ($('a[rel="next"], .pagination a').length)
    throw Error('PSP pagination requires review');
  return [...links.values()];
}
export const psp: SourceModule = {
  config: { origin, list: origin + '/', sitemap: null, hosts: ['vacancy.psp.ge'] },
  externalId: identity,
  publicUrl: (id) => `${origin}/clientside/application/${id}`,
  detailRequestUrl(url) {
    if (!identity(new URL(url))) throw Error('Invalid PSP vacancy URL');
    return url;
  },
  listingUrl: () => origin + '/',
  listingInfo(html) {
    const count = listings(html).length;
    return { reportedTotal: count, pageSize: count, totalPages: 1 };
  },
  listLinks: listings,
  parseDetail(html, url): Vacancy {
    const $ = load(html);
    const id = identity(new URL(url));
    const canonical = $('link[rel="canonical"]').attr('href') || origin;
    if (!id || identity(new URL(canonical, origin)) !== id)
      throw Error('PSP vacancy identity missing or mismatched');
    const root = $('.section-body .list-group');
    if (root.length !== 1) throw Error('PSP vacancy content missing');
    const title = compact(root.find('.media-body h5').text());
    const company = compact(root.find('.media-body p').text());
    if (/^შემოუერთდი PSP-ს გუნდს$/i.test(title))
      throw new UnpublishableVacancy('PSP general talent pool, not a vacancy');
    const field = (label: string) => compact(root.find('li').filter((_, e) =>
      compact($(e).children('small').text()) === label,
    ).children('p').text());
    const datePosted = georgianDate(field('გამოქვეყნდა:'), 0);
    const deadline = georgianDate(field('ბოლო ვადა:'), 0);
    const body = root.children('li').last();
    const description = cleanText(body.html() || '');
    if (!title || !company || !datePosted || !deadline || body.find('small').length || description.length < 40)
      throw Error('PSP vacancy fields missing');
    return {
      title, company, city: field('ლოკაცია:'), category: '',
      salary: '', salaryMin: null, currency: '', salaryPeriod: '', mode: '',
      description, datePosted, deadline, url, source: sourceNames.psp,
      logoUrl: safeLogoUrl(root.find('.media img').attr('src'), origin),
      applicationLinks: [{ label: 'განაცხადის გაგზავნა', url }],
    };
  },
};
