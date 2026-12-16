import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

/* "Manage your vacancy" in an application letter. The link is signed for one vacancy
   and the address the letter went to, so only that mailbox can open an account for it. */
const validDays = 180;
const schema = z.object({ job: z.uuid(), email: z.email(), expires: z.number().int() });
const secret = () => process.env.SESSION_SECRET || '';
const sign = (encoded: string) =>
  createHmac('sha256', secret()).update(`vacancy-claim:${encoded}`).digest();

export function vacancyClaimLink(job: string, email: string, origin: string, now = Date.now()) {
  if (secret().length < 32 || process.env.COMPANY_PORTAL_ENABLED !== 'true') return null;
  const claim = schema.parse({
    job,
    email: email.toLowerCase(),
    expires: Math.floor(now / 1000) + validDays * 86400,
  });
  const encoded = Buffer.from(JSON.stringify(claim)).toString('base64url');
  return new URL(`/company/claim?token=${encoded}.${sign(encoded).toString('base64url')}`, origin).href;
}
export function readVacancyClaim(token: string, now = Date.now()) {
  if (secret().length < 32 || token.length > 2000) return null;
  const [encoded, signature, extra] = token.split('.');
  if (!encoded || !signature || extra !== undefined) return null;
  const expected = sign(encoded), given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const claim = schema.parse(JSON.parse(Buffer.from(encoded, 'base64url').toString()));
    return claim.expires >= now / 1000 ? claim : null;
  } catch {
    return null;
  }
}
