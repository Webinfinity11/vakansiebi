import { safeEmail } from './application-contact';

// Shared mail services: one address there says nothing about the next person using it.
const sharedDomains = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'hotmail.com', 'outlook.com',
  'live.com', 'msn.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'gmx.com', 'gmx.net',
  'proton.me', 'protonmail.com', 'pm.me', 'zoho.com', 'mail.com', 'mail.ru', 'bk.ru',
  'list.ru', 'inbox.ru', 'internet.ru', 'yandex.ru', 'yandex.com', 'ya.ru', 'rambler.ru',
  'ukr.net', 'tutanota.com', 'jobx.ge',
]);
const domainPattern = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}$/;

/** What the admin typed, as it is stored: an address, or a domain that belongs to one sender. */
export function blockValue(input: string): string | null {
  const value = input.trim().toLowerCase().replace(/^@/, '');
  if (value.includes('@')) return safeEmail(value)?.endsWith('@jobx.ge') ? null : safeEmail(value);
  return domainPattern.test(value) && !sharedDomains.has(value) ? value : null;
}

/** Blocking a sender covers their address and, unless it is a shared mail service, the domain. */
export function senderBlocks(email: string): string[] {
  const address = blockValue(email);
  if (!address?.includes('@')) return [];
  const domain = blockValue(address.slice(address.lastIndexOf('@') + 1));
  return domain ? [address, domain] : [address];
}

/** Every stored value that would stop one of these addresses, subdomains included. */
export function blockCandidates(emails: (string | null | undefined)[]): string[] {
  return [
    ...new Set(
      emails.flatMap((raw) => {
        const email = safeEmail(raw ?? '')?.toLowerCase();
        if (!email) return [];
        const labels = email.slice(email.lastIndexOf('@') + 1).split('.');
        return [email, ...labels.slice(0, -1).map((_, i) => labels.slice(i).join('.'))];
      }),
    ),
  ];
}
