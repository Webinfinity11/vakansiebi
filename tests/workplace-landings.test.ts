import test from 'node:test';
import assert from 'node:assert/strict';
import {
  landingVocabulary,
  roleVocabulary,
  workplaceVocabulary,
  isWorkplaceTerm,
} from '../lib/search-language';
import { landingFor, landingHeading } from '../lib/seo-landing';
import { searchPlan } from '../lib/server/search-plan';
import { searchUrlValue } from '../lib/search-url';
import { salaryRoles } from '../lib/salary-pages';
import { englishLandingHeading } from '../lib/ui-landings';

void test('workplaces have their own pages with natural Georgian headings', () => {
  const heading = (q: string, city?: string) =>
    landingHeading(
      landingFor(
        new URLSearchParams({
          q: searchUrlValue('q', q),
          ...(city ? { city } : {}),
        }),
      )!,
    );
  assert.equal(heading('რესტორანი'), 'რესტორნის ვაკანსიები საქართველოში');
  assert.equal(heading('სასტუმრო', 'batumi'), 'სასტუმროს ვაკანსიები ბათუმში');
  assert.equal(heading('მაღაზია'), 'მაღაზიის ვაკანსიები საქართველოში');
  assert.equal(heading('კლინიკა'), 'კლინიკის ვაკანსიები საქართველოში');
  assert.equal(heading('საწარმო'), 'საწარმოს ვაკანსიები საქართველოში');
  assert.equal(heading('საცხობი'), 'საცხობის ვაკანსიები საქართველოში');
  assert.equal(
    heading('სილამაზის სალონი'),
    'სილამაზის სალონის ვაკანსიები საქართველოში',
  );
  assert.equal(
    englishLandingHeading(landingFor(new URLSearchParams({ q: 'restorani' }))!),
    'Restaurant and cafe jobs in Georgia',
  );
});

void test('workplaces stay out of the occupation lists', () => {
  const workplaces = workplaceVocabulary.map(({ label }) => label);
  assert.equal(workplaces.length, 7);
  for (const label of workplaces) {
    assert.ok(!roleVocabulary.some((role) => role.label === label), label);
    assert.ok(
      landingVocabulary.some((role) => role.label === label),
      label,
    );
    assert.ok(!salaryRoles.some((role) => role.label === label), label);
  }
});

void test('a workplace is looked for in the title and the employer', () => {
  assert.ok(isWorkplaceTerm('სასტუმრო'));
  assert.ok(isWorkplaceTerm('რესტორნის'));
  assert.ok(!isWorkplaceTerm('მზარეული'));
  const scope = (q: string) =>
    JSON.parse(String(searchPlan(new URLSearchParams({ q })).args[0])).g[0].s;
  // An occupation reads titles only; a workplace also reads the employer.
  assert.equal(scope('სასტუმრო'), 'head');
  assert.equal(scope('მზარეული'), 'title');
});

void test('the restaurant page never reaches tiles ("კაფელი")', () => {
  const terms = JSON.parse(
    String(searchPlan(new URLSearchParams({ q: 'რესტორანი' })).args[0]),
  ).g[0].a.map((term: { t: string }) => term.t);
  assert.ok(terms.includes('კაფეში'));
  assert.ok(!terms.includes('კაფე'));
});
