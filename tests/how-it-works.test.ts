import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { adminSections } from '../lib/admin-navigation';
import { flows, problems } from '../lib/how-it-works';

// The map goes stale silently; a moved file or a renamed admin section must fail here.
void test('the site map points only at existing files and admin sections', () => {
  const sections = new Set<string>(adminSections.map((item) => item.id));
  for (const flow of flows) {
    for (const path of flow.code) assert.ok(existsSync(path), `${flow.id}: ${path}`);
    for (const id of flow.where) assert.ok(sections.has(id), `${flow.id}: ${id}`);
  }
  for (const [what, , where] of problems)
    for (const id of where) assert.ok(sections.has(id), `${what}: ${id}`);
  assert.equal(new Set(flows.map((flow) => flow.id)).size, flows.length);
});
