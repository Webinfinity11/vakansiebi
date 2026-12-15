import test from 'node:test';
import assert from 'node:assert/strict';
import { blogPosts } from '../lib/blog';
import { editablePost, validateEditableArticle } from '../lib/blog-manual';
import {
  articleDescription,
  articleMissing,
  articleSlug,
  sectionsToText,
  textMovesAboveList,
  textToSections,
} from '../lib/blog-text';

void test('every published article opens as text and saves back unchanged', () => {
  for (const post of blogPosts) {
    const { sections } = editablePost(post);
    const text = sectionsToText(sections);
    assert.deepEqual(textToSections(text, sections), sections, post.slug);
    assert.equal(textMovesAboveList(text), false, post.slug);
  }
});

void test('pasted text with Markdown marks becomes sections, lists and tables', () => {
  const sections = textToSections(
    'შესავალი.\n\n## პირველი **ნაწილი**\nაბზაცი ერთი.\nაბზაცი ორი.\n1. პუნქტი\n• მეორე\n\n### პირველი ნაწილი\n| ა | ბ |\n|---|---|\n| 1 |\nშენიშვნა: ბოლო',
  );
  assert.deepEqual(
    sections.map((s) => [s.id, s.title, s.paragraphs.length, s.checklist]),
    [
      ['section-1', '', 1, []],
      ['pirveli-natsili', 'პირველი ნაწილი', 2, ['პუნქტი', 'მეორე']],
      ['pirveli-natsili-2', 'პირველი ნაწილი', 0, []],
    ],
  );
  assert.deepEqual(sections[2].table, {
    caption: '', columns: ['ა', 'ბ'], rows: [['1', '']], note: 'ბოლო',
  });
  assert.equal(textMovesAboveList('## ა\n- ბ\nტექსტი'), true);
});

void test('addresses come from the title and never collide', () => {
  assert.equal(articleSlug('როგორ დავწეროთ რეზიუმე?', []), 'rogor-davtserot-reziume');
  assert.equal(articleSlug('როგორ დავწეროთ რეზიუმე?', ['rogor-davtserot-reziume']), 'rogor-davtserot-reziume-2');
  for (const title of ['ა', '2026 წლის ხელფასები', '???', 'სიტყვა '.repeat(30)])
    assert.match(articleSlug(title, []), /^(?=.{8,100}$)[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);
});

void test('a title, topic, banner and plain text are enough to publish', () => {
  const article = {
    slug: 'martivi-statia', title: 'მარტივი სტატია', category: 'გასაუბრება',
    description: '', takeaway: '', coverKey: 'interview' as const,
    sections: textToSections('ეს არის სტატიის პირველი აბზაცი ქვეთავის გარეშე.'),
  };
  assert.deepEqual(articleMissing(article), []);
  const ready = { ...article, description: articleDescription(article.sections) };
  assert.ok(validateEditableArticle(ready, [], true));
  assert.deepEqual(articleMissing({ ...article, title: '', coverKey: 'none', sections: textToSections('') }), [
    'სათაური', 'ბანერი', 'ტექსტი ყველა ქვეთავში',
  ]);
});
