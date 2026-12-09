import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { blogPosts, blogCoversReady, blogViewsLabel, type BlogPost } from '../lib/blog';
import { blogRound202611 } from '../lib/blog-round-2026-11';
import { blogRound202612 } from '../lib/blog-round-2026-12';
import { editablePost, validateEditableArticle } from '../lib/blog-manual';

const words = (post: BlogPost) =>
  [
    post.takeaway,
    ...post.sections.flatMap((section) => [
      section.title,
      ...section.paragraphs.map((p) => p.text),
      ...(section.checklist ?? []),
      ...(section.table
        ? [
            section.table.caption,
            ...section.table.rows.flat(),
            section.table.note,
          ]
        : []),
    ]),
  ]
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;

test('every public post has its cover file and no unfilled placeholder', () => {
  for (const post of blogPosts) {
    if (post.cover)
      assert.ok(
        existsSync(join(process.cwd(), 'public', post.cover.src)),
        `${post.slug}: missing ${post.cover.src}`,
      );
    assert.ok(
      !JSON.stringify(post).includes('{{'),
      `${post.slug}: placeholder`,
    );
  }
});

test('blog links point to public posts only', () => {
  const slugs = new Set(blogPosts.map((post) => post.slug));
  for (const post of blogPosts)
    for (const link of post.links)
      if (link.href.startsWith('/blog/'))
        assert.ok(
          slugs.has(link.href.slice('/blog/'.length)),
          `${post.slug} links to unpublished ${link.href}`,
        );
});

test('November and December 2026 posts fit the editorial rules', () => {
  const rounds = [...blogRound202612, ...blogRound202611];
  const all = [...new Set([...rounds, ...blogPosts])];
  assert.equal(new Set(all.map((p) => p.slug)).size, all.length);
  for (const post of rounds) {
    assert.ok(post.cover, `${post.slug}: cover planned`);
    const count = words(post);
    assert.ok(count >= 900 && count <= 1400, `${post.slug}: ${count} words`);
    const internal = post.links.filter((l) => !l.href.startsWith('/blog/'));
    const related = post.links.filter((l) => l.href.startsWith('/blog/'));
    assert.ok(internal.length >= 2 && internal.length <= 4, post.slug);
    assert.equal(related.length, 1, post.slug);
    const draft = editablePost(post);
    // Same publication checks the admin applies: no URLs, citations or non-Georgian text.
    const others = all.filter((p) => p.slug !== post.slug);
    validateEditableArticle(draft, others, true);
  }
  for (const slug of blogCoversReady)
    assert.ok(
      rounds.some((p) => p.slug === slug),
      slug,
    );
});

void test('read counts appear only from ten reads, grouped for Georgian', () => {
  assert.equal(blogViewsLabel(undefined), null);
  assert.equal(blogViewsLabel(9), null);
  assert.equal(blogViewsLabel(10), '10');
  assert.equal(blogViewsLabel(1240), '1240');
  assert.match(blogViewsLabel(12400) ?? '', /^12\s400$/u);
});
