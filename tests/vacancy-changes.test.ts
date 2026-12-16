import test from 'node:test';
import assert from 'node:assert/strict';
import { changedLines, vacancyChanges } from '../lib/vacancy-changes';
import type { Vacancy } from '../lib/types';

const live = {
  title: 'მძღოლი', company: 'ალფა', category: 'ლოგისტიკა', city: 'თბილისი', salary: '1200 ₾',
  deadline: '2027-01-05', description: 'პირველი\nმეორე\nმესამე', facts: [], url: '', source: '',
} as unknown as Vacancy;

void test('only what differs is listed, and an empty field equals a missing one', () => {
  assert.deepEqual(vacancyChanges(live, { ...live, logoUrl: '', mode: '' } as Vacancy), []);
  assert.deepEqual(
    vacancyChanges(live, { ...live, city: 'ბათუმი', salary: '' } as Vacancy).map((c) => c.label),
    ['ქალაქი', 'ანაზღაურება'],
  );
});
void test('a long text shows its changed lines; a new order is still a change', () => {
  const [change] = vacancyChanges(live, { ...live, description: 'პირველი\nმეორე\nახალი' } as Vacancy);
  assert.deepEqual(changedLines(change), { removed: ['მესამე'], added: ['ახალი'] });
  const [moved] = vacancyChanges(live, { ...live, description: 'მეორე\nპირველი\nმესამე' } as Vacancy);
  assert.equal(changedLines(moved).added.length, 3);
});
