import test from 'node:test';
import assert from 'node:assert/strict';
import {
  vacancyLinks,
  isJobBoardUrl,
  descriptionWithoutRepeatedLinks,
} from '../lib/vacancy-links';
void test('application links receive a clear action and repeated raw URLs are removed without changing other text', () => {
  const url = 'https://hel-ai.com/apply/test';
  const links = vacancyLinks({ applicationLinks: [{ label: url, url }] });
  assert.equal(links[0].label, 'განაცხადის შევსება');
  assert.equal(
    descriptionWithoutRepeatedLinks(
      `Company seeks a cashier.\nApply here:\n${url}`,
      links,
    ),
    'Company seeks a cashier.\nApply here:',
  );
  assert.equal(
    descriptionWithoutRepeatedLinks(
      'Unrelated https://example.com/other.',
      links,
    ),
    'Unrelated https://example.com/other.',
  );
  assert.deepEqual(
    vacancyLinks({
      applicationLinks: [{ label: 'Apply', url: 'javascript:alert(1)' }],
    }),
    [],
  );
});

void test('the vacancy page does not link back to the boards it imports from', () => {
  const links = vacancyLinks({
    applicationLinks: [
      { label: 'ინგლისურ ენაზე', url: 'https://jobs.ge/en/ads/?view=jobs&id=1' },
      { label: 'example.ge', url: 'https://www.example.ge/careers' },
    ],
  } as Parameters<typeof vacancyLinks>[0]);
  assert.deepEqual(links.map((l) => l.host), ['www.example.ge']);
  assert.equal(isJobBoardUrl('https://www.hr.ge/announcement/1'), true);
  assert.equal(isJobBoardUrl('https://www.libertybank.ge/ka/careers'), false);
  assert.equal(isJobBoardUrl(undefined), false);
});
