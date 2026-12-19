import assert from 'node:assert/strict';
import test from 'node:test';
import {
  sitemapCacheControl,
  sitemapIndexResponse,
  sitemapLeaves,
} from '../lib/sitemap';

void test('sitemap index caches at the CDN without X-Robots-Tag noindex', () => {
  const response = sitemapIndexResponse(sitemapLeaves('https://jobx.ge'));
  assert.equal(response.headers.get('X-Robots-Tag'), null);
  assert.match(response.headers.get('Content-Type')!, /^text\/xml/);
  for (const header of [
    'Cache-Control',
    'CDN-Cache-Control',
    'Vercel-CDN-Cache-Control',
  ]) {
    assert.equal(response.headers.get(header), sitemapCacheControl);
  }
});
