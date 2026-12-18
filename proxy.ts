import { NextResponse, type NextRequest } from 'next/server';
import { limitPublicRead } from './lib/server/public-read-limit';
import { vacancyGone, vacancyGoneResponse } from './lib/server/vacancy-gone';

// Retired navigation context is kept in browser history, not public URLs.
export async function proxy(request: NextRequest) {
  const limited = await limitPublicRead(request);
  if (limited) return limited;
  if (await vacancyGone(request)) return vacancyGoneResponse(request.method);
  if (
    request.nextUrl.pathname.startsWith('/api/') ||
    !['GET', 'HEAD'].includes(request.method) ||
    !request.nextUrl.searchParams.has('from')
  ) {
    return NextResponse.next();
  }
  const url = request.nextUrl.clone();
  url.searchParams.delete('from');
  return NextResponse.redirect(url, 308);
}

export const config = {
  matcher: [
    '/',
    '/en',
    '/en/business',
    '/en/jobs/:path*',
    '/vacancies/:path*',
    '/companies/:path*',
    '/cv',
    '/post-job',
    // Keep every publicReadPolicy API covered. Other APIs have no proxy work.
    '/api/jobs/:path*',
    '/api/map',
    '/api/catalogue',
    '/api/company-links',
    '/api/landing-facts',
    '/api/popular-searches',
    '/api/posting-options',
    '/api/suggest',
  ],
};
