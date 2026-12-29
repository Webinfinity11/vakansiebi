import test from 'node:test';
import assert from 'node:assert/strict';
import { formatVacancyText, isSectionHeading, isTextElsewhere, withoutPointers } from '../lib/vacancy-text-format';
import { UnpublishableVacancy } from '../worker/adapters/module';
import { completeDescription, linkedProvider, parseLinkedPage, requireOwnText, sameLinkedTitle, textLinks } from '../worker/linked-description';
import type { Vacancy } from '../lib/types';

const link = 'https://jobs.smartrecruiters.com/TBCBANK/744000150347840--?trid=eff35560';
const vacancy = (over: Partial<Vacancy>): Vacancy => ({
  title: 'მოლარე', company: 'თიბისი', city: '', category: '', salary: '', salaryMin: null, currency: '',
  salaryPeriod: '', mode: '', description: '', url: 'https://myjobs.ge/ka/vacancy/1', source: 'myjobs.ge',
  deadline: '', datePosted: '', logoUrl: '', employmentType: '', facts: [], applicationLinks: [], warnings: [], ...over,
});

void test('bullets, run-together sentences and one-line lists get one layout without losing a word', () => {
  assert.equal(formatVacancyText('➢ პირველი\n· მეორე\n\uF0B7 მესამე\n- მეოთხე\n•\n** მეხუთე'), '• პირველი\n• მეორე\n• მესამე\n• მეოთხე\n** მეხუთე');
  assert.equal(formatVacancyText('მოვალეობები: ➢ კლიენტთა მომსახურება; ➢ სესხის გაცემა; ➢ სალაროს ოპერაციები'), 'მოვალეობები:\n• კლიენტთა მომსახურება;\n• სესხის გაცემა;\n• სალაროს ოპერაციები');
  assert.equal(formatVacancyText('პირობების დაცვა.მომხმარებლებთან ურთიერთობა'), 'პირობების დაცვა. მომხმარებლებთან ურთიერთობა');
  const untouched = 'მისამართი: ქ.თბილისი, გ.ჟვანიას ქ.N7, 09:00 სთ.დან 18:00 სთ.მდე\nელფოსტა: hr@example.ge\n-5% ფასდაკლება';
  assert.equal(formatVacancyText(untouched), untouched);
  const long = 'სასტუმრო აცხადებს ვაკანსიას მიმტანის პოზიციაზე. ძირითადი მოვალეობები: ' + ['სტუმრის შეკვეთების მიღება და დროულად მიწოდება', 'მენიუს შემადგენლობის ზედმიწევნით ცოდნა', 'სამუშაო სივრცის სისუფთავის დაცვა'].join('; ') + '. სამუშაო პირობები: ' + 'ცვლებში მუშაობა ადგილზე შეთანხმებით და კვება. '.repeat(6);
  const formatted = formatVacancyText(long);
  assert.match(formatted, /\nძირითადი მოვალეობები:\n• სტუმრის შეკვეთების/);
  assert.match(formatted, /\nსამუშაო პირობები: ცვლებში/);
  assert.equal(formatVacancyText(formatted), formatted);
  assert.equal(isSectionHeading('სამუშაოს აღწერა'), true);
  assert.equal(isSectionHeading('სამუშაოს აღწერა იხილეთ ქვემოთ'), false);
  const letters = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, '');
  assert.equal(letters(formatted), letters(long));
});

void test('an advert that only points to a link is told apart from a short complete one', () => {
  for (const text of [
    `დეტალური ინფორმაციისთვის გადადით ბმულზე ${link}\n\nკატეგორია: მომსახურე პერსონალი`,
    'კრედო ბანკი აცხადებს ვაკანსიას პოზიციაზე - მოლარე,\n\nდეტალური ინფორმაციის გასაცნობად გთხოვთ ეწვიოთ მოცემულ ბმულს:\n\nhttps://hel-ai.com/apply/7jRExyld',
  ]) assert.equal(isTextElsewhere(text), true, text);
  for (const text of [
    'ვეძებთ დიასახლისს.\n\nსაკონტაქტო ნომერი: 599 19 48 41',
    'ესაჭიროება ფოტო-ოპერატორი.\n\nმოთხოვნები:\n\n** ფოტოშოპის ცოდნა\n\n** ვებგვერდი: https://example.ge/',
    'ვაკანსიის აღწერა. '.repeat(30) + '\nდეტალური ინფორმაცია იხილეთ ბმულზე: https://example.ge/a',
  ]) assert.equal(isTextElsewhere(text), false, text);
  assert.equal(withoutPointers(`კომპანია ეძებს მოლარეს.\n\nიხილეთ სრული ტექსტი: ${link}`), 'კომპანია ეძებს მოლარეს.');
});

void test('a link printed only in the text is followed; without the employer text the vacancy is refused', async (t) => {
  const description = `დეტალური ინფორმაციისთვის გადადით ბმულზე ${link}\n\nკატეგორია: მომსახურე პერსონალი`;
  assert.deepEqual(textLinks(description), [link]);
  let title = 'მოლარე';
  t.mock.method(globalThis, 'fetch', async (input: URL | string) =>
    new URL(String(input)).pathname === '/robots.txt'
      ? new Response('', { status: 404 })
      : new Response(`<h1 class="job-title">${title}</h1><section class="job-section">${'სრული პირობები და მოთხოვნები. '.repeat(8)}</section>`));
  const full = requireOwnText(await completeDescription(vacancy({ description })));
  assert.match(full.description, /^სრული პირობები/);
  assert.doesNotMatch(full.description, /გადადით ბმულზე/);
  assert.equal(full.applicationLinks?.[0].url, link);
  title = 'დაცვის თანამშრომელი';
  const other = await completeDescription(vacancy({ description }));
  assert.throws(() => requireOwnText(other), UnpublishableVacancy);
});

void test('Georgian Post and HireHive pages without structured data are read from the visible text', () => {
  const text = 'ძირითადი მოვალეობა და მოთხოვნები. '.repeat(6);
  const post = 'https://www.gpost.ge/info/career-application-form?vacancyId=2951';
  assert.equal(linkedProvider(post), 'gpost');
  assert.equal(linkedProvider('https://www.gpost.ge/info/career-application-form'), null);
  assert.equal(parseLinkedPage(`<h1 class="career-detail__head--title">კურიერი</h1><div class="career-detail__body">${text}</div>`, post, 'gpost').title, 'კურიერი');
  const hive = parseLinkedPage(`<h1 class="hh-job-title">ბანკირი</h1><div class="hh-job-description">${text}</div><form>CV</form>`, 'https://jsc-bank-of-georgia.hirehive.com/a', 'jsonld');
  assert.equal(hive.title, 'ბანკირი');
  assert.doesNotMatch(hive.text, /CV/);
});

void test('title comparison accepts spelling and language variants but not another position', () => {
  for (const [a, b] of [['ლოჯისტიკის მენეჯერი', 'ლოგისტიკის მენეჯერი'], ['აენსთეზიოლოგი', 'ანესთეზიოლოგი'], ['სისტემის ანალიტიკოსი', 'System Analyst'], ['განვითარების ასისტენტი', 'განვითარების ასისტენტის პოზიციაზე']])
    assert.equal(sameLinkedTitle(a, b), true, `${a} | ${b}`);
  for (const [a, b] of [['მოლარე-კონსულტანტი', 'ქოლ-ცენტრის ოპერატორი'], ['ქოლცენტრის ოპერატორი', 'ქოლ-ცენტრის მენეჯერი'], ['მაღაზიის მენეჯერი', 'მაღაზიის მენეჯერის ასისტენტი'], ['ბუღალტერი', 'უფროსი ბუღალტერი'], ['ადმინისტრატორი', 'დისტრიბუტორი']])
    assert.equal(sameLinkedTitle(a, b), false, `${a} | ${b}`);
});
