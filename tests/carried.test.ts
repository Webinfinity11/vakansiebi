import '../worker/adapters';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fingerprint } from '../worker/adapters';
import { sameVacancyLoosely } from '../worker/carried';

const print = (title: string, company: string, city: string) =>
  fingerprint({ title, company, city });

void test('an employer-board vacancy matches the other board record despite a missing city or a longer name', () => {
  const helio = print('მზარეულის დამხმარე', 'რადისონ ბლუ ივერია', 'თბილისი');
  assert.ok(sameVacancyLoosely(helio, print('მზარეულის დამხმარე', 'სასტუმრო რადისონ ბლუ ივერია', '')));
  assert.ok(sameVacancyLoosely(print('მცხობელის დამხმარე-გორი', 'დანკინ`', 'გორი'), print('მცხობელის დამხმარე-გორი', 'დანკინ', 'გორი')));
  // Another employer, another title, or two different towns are different vacancies.
  assert.ok(!sameVacancyLoosely(helio, print('მზარეულის დამხმარე', 'კაზინო აჭარა', 'თბილისი')));
  assert.ok(!sameVacancyLoosely(helio, print('მიმტანი', 'რადისონ ბლუ ივერია', 'თბილისი')));
  assert.ok(!sameVacancyLoosely(helio, print('მზარეულის დამხმარე', 'რადისონ ბლუ ივერია', 'ბათუმი')));
  // No employer name: nothing to match on.
  assert.ok(!sameVacancyLoosely(print('მოლარე', '', 'თბილისი'), print('მოლარე', '', 'თბილისი')));
});
