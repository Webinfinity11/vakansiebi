import test from 'node:test';
import assert from 'node:assert/strict';
import { blockCandidates, blockValue, senderBlocks } from '../lib/submission-block';

void test('a sender block covers a company domain but never a shared mail service', () => {
  assert.deepEqual(senderBlocks('SMM@Spam-Example.com '), ['smm@spam-example.com', 'spam-example.com']);
  assert.deepEqual(senderBlocks('one.person@gmail.com'), ['one.person@gmail.com']);
  assert.deepEqual(senderBlocks('hr@jobx.ge'), []);
  assert.deepEqual(senderBlocks(''), []);
});
void test('typed values are normalised and shared or malformed domains refused', () => {
  assert.equal(blockValue('@Spam-Example.com'), 'spam-example.com');
  for (const bad of ['gmail.com', 'mail.ru', 'jobx.ge', 'com', 'a b.com', 'x@', 'https://a.com/']) assert.equal(blockValue(bad), null, bad);
});
void test('an incoming address is matched by itself, its domain and parent domains', () => {
  assert.deepEqual(blockCandidates(['A@jobs.spam.com', null, '', 'not-an-address']), ['a@jobs.spam.com', 'jobs.spam.com', 'spam.com']);
});
