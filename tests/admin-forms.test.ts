import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { invalidFormMessage } from '../lib/server/auth';
import { companySchema } from '../lib/server/companies';
import { vacancySchema } from '../lib/vacancy-schema';

const company = (website: string) => ({
  name: 'შპს ტესტი',
  logoUrl: '',
  website,
  description: '',
  version: 0,
});
const failure = (schema: z.ZodType, value: unknown) =>
  schema.safeParse(value).error as Error;

void test('a company site is accepted with or without the final slash', () => {
  for (const typed of ['https://example.com', ' https://example.com/ '])
    assert.equal(
      companySchema.parse(company(typed)).website,
      'https://example.com/',
    );
  assert.equal(companySchema.parse(company('')).website, '');
  for (const bad of ['http://example.com', 'example.com', 'javascript:alert(1)'])
    assert.equal(companySchema.safeParse(company(bad)).success, false);
});

void test('a rejected form names the field', () => {
  assert.equal(
    invalidFormMessage(
      failure(z.object({ draft: vacancySchema }), { draft: { title: '' } }),
    ),
    'შეამოწმე ველი „პოზიცია“: ცარიელია ან არასწორად არის შევსებული.',
  );
  assert.match(
    invalidFormMessage(failure(companySchema, company('example.com'))),
    /ვებსაიტის ბმული/,
  );
  // A field the form does not show keeps the general sentence.
  assert.equal(
    invalidFormMessage(failure(z.object({ id: z.uuid() }), { id: 'x' })),
    'ფორმაში შეყვანილი მონაცემები არასწორია.',
  );
});
