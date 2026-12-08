import assert from 'node:assert/strict';
import test from 'node:test';
import { siteBadgeCode } from '../app/company/site-badge';

void test('the site badge links to the company page with absolute, followed URLs', () => {
  const code = siteBadgeCode('/companies/example', false);
  assert.match(code, /href="https:\/\/jobx\.ge\/companies\/example"/);
  assert.match(code, /src="https:\/\/jobx\.ge\/badge\/jobx-badge\.png"/);
  assert.doesNotMatch(code, /nofollow/);
  assert.match(siteBadgeCode('/companies/example', true), /jobx-badge-dark\.png/);
});
