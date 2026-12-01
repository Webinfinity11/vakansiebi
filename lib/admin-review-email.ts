import { safeEmail } from './application-contact';
import { invoiceContact } from './billing';
import { emailButton, emailLayout, emailOrigin, escapeEmailHtml } from './email-layout';
import type { InvoiceEmail } from './invoice-email';
import { placementLabels, type PlacementTier } from './placement';

export type AdminReviewSummary = { jobs: string[]; companies: string[]; autoPublished: string[] };
export function adminReviewEmail(summary: AdminReviewSummary, recipient: string, appUrl: string): InvoiceEmail {
  const email = safeEmail(recipient);
  if (!email) throw new Error('Invalid admin notification email');
  const origin = emailOrigin(appUrl);
  const url = `${origin}/admin`;
  const heading = 'ახალი ვაკანსიები და კომპანიები';
  const counts = [
    summary.jobs.length && `შემოწმებას ელოდება ${summary.jobs.length} ახალი ვაკანსია.`,
    // Companies are approved at registration; the summary only tells who joined.
    summary.companies.length && `დარეგისტრირდა ${summary.companies.length} ახალი კომპანია.`,
    summary.autoPublished.length && `გადასახედია ${summary.autoPublished.length} ავტომატურად გამოქვეყნებული ვაკანსია.`,
  ].filter(Boolean).join(' ');
  const groups = [
    { title: 'შემოწმებას ელოდება', names: summary.jobs },
    { title: 'ახალი კომპანიები', names: summary.companies },
    { title: 'ავტომატურად გამოქვეყნდა — გადახედეთ', names: summary.autoPublished },
  ].filter(group => group.names.length);
  const groupText = groups.map(({ title, names }) => `${title}\n${names.slice(0, 5).join('\n')}${names.length > 5 ? `\nდა კიდევ ${names.length - 5}` : ''}`).join('\n\n');
  const groupHtml = groups.map(({ title, names }) => `<h2 style="font-size:18px;line-height:1.7">${title}</h2><ul>${names.slice(0, 5).map(name => `<li style="line-height:1.7">${escapeEmailHtml(name)}</li>`).join('')}</ul>${names.length > 5 ? `<p style="line-height:1.7">და კიდევ ${names.length - 5}</p>` : ''}`).join('');
  return {
    from: `JOBX <${invoiceContact.email}>`, to: [email], reply_to: invoiceContact.email,
    subject: `JOBX — ${heading}`,
    text: `${counts}\n\n${groupText}\n\nადმინის პანელის გახსნა: ${url}`,
    html: emailLayout(origin, heading, counts,
      `<p style="line-height:1.7">${escapeEmailHtml(counts)}</p>${groupHtml}${emailButton(url, 'ადმინის პანელის გახსნა')}`,
      'შეკითხვებისთვის მოგვწერეთ:'),
  };
}

export type AdminSubmission = {
  title: string; company: string; city: string; placement: PlacementTier; fromAccount: boolean;
};
/* One message per new vacancy, sent the moment it is submitted (the owner asked for
   every new submission, not a periodic summary). */
export function adminSubmissionEmail(job: AdminSubmission, recipient: string, appUrl: string): InvoiceEmail {
  const email = safeEmail(recipient);
  if (!email) throw new Error('Invalid admin notification email');
  const origin = emailOrigin(appUrl);
  const url = `${origin}/admin`;
  const title = job.title.trim() || 'უსათაურო ვაკანსია';
  const heading = 'ახალი ვაკანსია შემოვიდა';
  const rows: [string, string][] = [
    ['ვაკანსია', title],
    ['კომპანია', job.company.trim() || '—'],
    ['ქალაქი', job.city.trim() || '—'],
    ['განთავსება', job.placement === 'standard' ? 'სტანდარტული (უფასო)' : placementLabels[job.placement]],
    ['საიდან', job.fromAccount ? 'კომპანიის კაბინეტიდან' : 'ფორმიდან, რეგისტრაციის გარეშე'],
  ];
  const lead = 'ვაკანსია შემოწმებას ელოდება.';
  return {
    from: `JOBX <${invoiceContact.email}>`, to: [email], reply_to: invoiceContact.email,
    subject: `JOBX — ახალი ვაკანსია: ${title}`.slice(0, 200),
    text: `${lead}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nადმინის პანელის გახსნა: ${url}`,
    html: emailLayout(origin, heading, lead,
      `<p style="line-height:1.7">${escapeEmailHtml(lead)}</p><table role="presentation" cellpadding="0" cellspacing="0" style="line-height:1.7">${rows.map(([k, v]) => `<tr><td style="padding:2px 16px 2px 0;color:#5b6475">${escapeEmailHtml(k)}</td><td style="padding:2px 0"><strong>${escapeEmailHtml(v)}</strong></td></tr>`).join('')}</table>${emailButton(url, 'ადმინის პანელის გახსნა')}`,
      'შეკითხვებისთვის მოგვწერეთ:'),
  };
}
