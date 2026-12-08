import assert from 'node:assert/strict';
import test from 'node:test';
import { sitemapIndexResponse, sitemapLeaves } from '../lib/sitemap';

void test('sitemaps are read by crawlers but kept out of results', () => {
  const response = sitemapIndexResponse(sitemapLeaves('https://jobx.ge'));
  assert.equal(response.headers.get('X-Robots-Tag'), 'noindex');
  assert.match(response.headers.get('Content-Type')!, /^text\/xml/);
});
