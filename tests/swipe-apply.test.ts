import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cvAttachmentName,
  swipeApplicationEmail,
} from '../lib/swipe-apply-email';
import {
  domainMissing,
  reachableEmail,
  readSwipeForm,
  resendSink,
  swipeRecipient,
} from '../lib/server/swipe-apply';
import { emptyCv, sampleCv } from '../lib/cv';

const job = {
  id: '00000000-0000-4000-8000-000000000002',
  title: 'მოლარე <b>',
  company: 'ფიქსტურა & Co',
};
const pdf = Buffer.from('%PDF-1.4 test');

void test('the swipe letter leaves hr@jobx.ge with the reader as Reply-To and the CV attached', () => {
  const mail = swipeApplicationEmail(
    job,
    {
      name: 'ნინო ბერიძე',
      email: 'nino@example.com',
      phone: '+995 555 12 34 56',
    },
    'jobs@company.ge',
    pdf,
    'https://jobx.ge',
  );
  assert.equal(mail.from, 'JOBX <hr@jobx.ge>');
  assert.deepEqual(mail.to, ['jobs@company.ge']);
  assert.equal(mail.reply_to, 'nino@example.com');
  assert.equal(mail.subject, 'განაცხადი: მოლარე <b> — ნინო ბერიძე');
  assert.match(mail.html, /მოლარე &lt;b&gt;/);
  assert.doesNotMatch(mail.html, /<b>/);
  assert.match(mail.html, /ფიქსტურა &amp; Co/);
  assert.match(mail.text, /\+995 555 12 34 56/);
  assert.match(
    mail.text,
    /https:\/\/jobx\.ge\/vacancies\/[^\s]*00000000-0000-4000-8000-000000000002/,
  );
  assert.deepEqual(mail.attachments, [
    { filename: 'CV-ნინო-ბერიძე.pdf', content: pdf.toString('base64') },
  ]);
});

void test('a bad reader address or recipient is refused before anything is sent', () => {
  assert.throws(() =>
    swipeApplicationEmail(
      job,
      { name: 'a', email: 'nope', phone: '' },
      'jobs@company.ge',
      pdf,
      'https://jobx.ge',
    ),
  );
  assert.throws(() =>
    swipeApplicationEmail(
      job,
      { name: 'a', email: 'a@b.ge', phone: '' },
      'not an address',
      pdf,
      'https://jobx.ge',
    ),
  );
  assert.equal(cvAttachmentName('  '), 'CV-JOBX.pdf');
  assert.equal(cvAttachmentName('Nino / Beridze'), 'CV-Nino-Beridze.pdf');
});

void test('outside production every letter goes to the delivery sink unless an address is set', () => {
  const previous = {
    to: process.env.SWIPE_APPLY_TO,
    env: process.env.NODE_ENV,
  };
  try {
    delete process.env.SWIPE_APPLY_TO;
    assert.equal(swipeRecipient('jobs@company.ge'), resendSink);
    process.env.SWIPE_APPLY_TO = 'me@example.com';
    assert.equal(swipeRecipient('jobs@company.ge'), 'me@example.com');
    process.env.SWIPE_APPLY_TO = 'not an address';
    assert.equal(swipeRecipient('jobs@company.ge'), resendSink);
  } finally {
    if (previous.to === undefined) delete process.env.SWIPE_APPLY_TO;
    else process.env.SWIPE_APPLY_TO = previous.to;
  }
});

void test('an empty JOBX resume is refused before it reaches the employer', async () => {
  const request = (cv: unknown) => {
    const body = new FormData();
    body.set('job', job.id);
    body.set('name', 'თამარ ბერიძე');
    body.set('email', 'tamar@example.com');
    body.set('cv', JSON.stringify(cv));
    return new Request('http://localhost/api/swipe/apply', { method: 'POST', body });
  };
  const now = new Date().toISOString();
  await assert.rejects(readSwipeForm(request({ ...emptyCv('ka'), updatedAt: now })), (e: Error & { status?: number }) => {
    assert.equal(e.status, 400);
    assert.match(e.message, /რეზიუმე ჯერ შევსებული არ არის/);
    assert.match(e.message, /სახელი და გვარი/);
    return true;
  });
  const form = await readSwipeForm(request({ ...sampleCv('ka'), updatedAt: now }));
  assert.equal(form.cv.kind, 'jobx');
});

void test('an uploaded PDF holding only contacts is refused before it reaches the employer', async () => {
  const { renderCvPdf } = await import('../lib/server/cv-pdf');
  const updatedAt = new Date().toISOString();
  const send = async (cv: Parameters<typeof renderCvPdf>[0]) => {
    const body = new FormData();
    body.set('job', job.id);
    body.set('name', 'ნინო ტესტიძე');
    body.set('email', 'nino@example.com');
    body.set('file', new File([new Uint8Array(await renderCvPdf(cv))], 'cv.pdf', { type: 'application/pdf' }));
    return readSwipeForm(new Request('http://localhost/api/swipe/apply', { method: 'POST', body }));
  };
  await assert.rejects(
    send({ ...emptyCv('ka'), fullName: 'ნინო ტესტიძე', email: 'nino@example.com', phone: '555123456', updatedAt }),
    /მხოლოდ საკონტაქტო მონაცემები/,
  );
  assert.equal((await send({ ...sampleCv('ka'), updatedAt })).cv.kind, 'upload');
});

void test('the letter offers managing the vacancy, names the CV and never offers to remove JOBX itself', () => {
  const previous = { secret: process.env.SESSION_SECRET, portal: process.env.COMPANY_PORTAL_ENABLED };
  process.env.SESSION_SECRET = 'x'.repeat(40);
  process.env.COMPANY_PORTAL_ENABLED = 'true';
  try {
    const person = { name: 'ნინო ბერიძე', email: 'nino@example.com', phone: '' };
    const mail = swipeApplicationEmail(job, person, 'jobs@company.ge', pdf, 'https://jobx.ge');
    assert.match(mail.html, /მართეთ თქვენი ვაკანსია/);
    assert.match(mail.text, /https:\/\/jobx\.ge\/company\/claim\?token=/);
    assert.match(mail.html, /CV-ნინო-ბერიძე\.pdf/);
    assert.match(mail.html, /max-width:760px/);
    assert.doesNotMatch(mail.html + mail.text, /დანართშია|Reply/);
    assert.match(mail.text, /employer-removal/);
    const own = swipeApplicationEmail({ ...job, companyOwned: true }, person, 'hr@jobx.ge', pdf, 'https://jobx.ge');
    assert.doesNotMatch(own.html + own.text, /employer-removal|company\/claim/);
    assert.equal(own.headers, undefined);
  } finally {
    for (const [key, value] of [['SESSION_SECRET', previous.secret], ['COMPANY_PORTAL_ENABLED', previous.portal]] as const)
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});

void test('a CV goes only to a domain that exists, and a resolver failure never blocks it', async () => {
  const fails = (code: string) => () =>
    Promise.reject(Object.assign(new Error(code), { code }));
  const gone = fails('ENOTFOUND');
  assert.equal(await domainMissing('a@typo.ge', [gone, gone]), true);
  assert.equal(await domainMissing('a@ok.ge', [fails('ENODATA'), gone]), false);
  assert.equal(await domainMissing('a@slow.ge', [fails('ETIMEOUT')]), false);
  const missing = (email: string) => Promise.resolve(email.endsWith('typo.ge'));
  assert.equal(
    await reachableEmail(['a@typo.ge', 'a@ok.ge'], missing),
    'a@ok.ge',
  );
  assert.equal(await reachableEmail(['a@typo.ge'], missing), null);
});
