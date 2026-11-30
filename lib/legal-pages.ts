import type { Metadata } from 'next';
import { siteName } from './site-brand';
import { siteUrl, shareImage } from './seo';
import {
  premiumDays,
  premiumPriceGEL,
  vipDays,
  vipPriceGEL,
} from './billing';

/* Terms of use and privacy policy. The operator is deliberately not named: the
   documents speak as "JOBX" / "jobx.ge". Every fact below was checked against the
   code it describes (file named next to it); change both together. */

export type LegalCopy = { ka: string; en: string };
export type LegalSection = { heading: LegalCopy; paragraphs: LegalCopy[] };
export type LegalPage = {
  path: string;
  title: LegalCopy;
  description: string;
  intro: LegalCopy;
  sections: LegalSection[];
};

export const legalContactEmail = 'hr@jobx.ge';
export const legalUpdated: LegalCopy = {
  ka: 'ბოლო განახლება: 30 ნოემბერი, 2026',
  en: 'Last updated: 30 November 2026',
};

export function legalMetadata(page: LegalPage): Metadata {
  const title = `${page.title.ka} – ${siteName}`;
  const url = siteUrl + page.path;
  return {
    title,
    description: page.description,
    alternates: { canonical: url },
    robots: { index: true, follow: true },
    openGraph: {
      title,
      description: page.description,
      url,
      siteName,
      type: 'website',
      locale: 'ka_GE',
      images: [shareImage],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description: page.description,
      images: [shareImage.url],
    },
  };
}

const p = (ka: string, en: string): LegalCopy => ({ ka, en });

export const termsPage: LegalPage = {
  path: '/terms',
  title: p('წესები და პირობები', 'Terms of use'),
  description:
    'JOBX-ით სარგებლობის წესები კანდიდატებისა და დამსაქმებლებისთვის: ვაკანსიები, რეზიუმე, ფასიანი განთავსება, აკრძალული შინაარსი და კონტაქტი.',
  intro: p(
    'ეს წესები ეხება jobx.ge-ით სარგებლობას — ვაკანსიების ძიებას, რეზიუმეს შექმნას, ვაკანსიის განთავსებას და კომპანიის კაბინეტს. საიტით სარგებლობისას ამ წესებს ეთანხმები.',
    'These terms apply to using jobx.ge: searching for jobs, creating a CV, posting vacancies and using the company account. By using the site you accept them.',
  ),
  sections: [
    {
      heading: p('1. რა არის JOBX', '1. What JOBX is'),
      paragraphs: [
        p(
          'JOBX (jobx.ge) ვაკანსიების ძიების საიტია. ვაკანსიების ნაწილს საქართველოს სხვა საჯარო საიტებიდან ვაგროვებთ და მოკლედ ვაჩვენებთ, წყაროს დასახელებითა და ბმულით. ასეთ ვაკანსიაზე განაცხადი პირველწყაროზე იგზავნება.',
          'JOBX (jobx.ge) is a job search site. Some vacancies are collected from other public Georgian websites and shown in short form, with the source named and linked. You apply for those on the original source.',
        ),
        p(
          'დამსაქმებლებს ვაკანსიის განთავსება უშუალოდ JOBX-ზეც შეუძლიათ: ფორმით ან კომპანიის კაბინეტიდან.',
          'Employers can also post vacancies directly on JOBX, through the posting form or the company account.',
        ),
      ],
    },
    {
      heading: p(
        '2. JOBX დასაქმების მხარე არ არის',
        '2. JOBX is not a party to employment',
      ),
      paragraphs: [
        p(
          'შრომით ურთიერთობაში JOBX არ მონაწილეობს. შერჩევას, გასაუბრებას, ანაზღაურებასა და სამუშაო პირობებზე დამსაქმებელი და კანდიდატი თავად თანხმდებიან.',
          'JOBX takes no part in the employment relationship. Selection, interviews, pay and working conditions are agreed between the employer and the candidate.',
        ),
        p(
          'სხვა საიტებიდან აღებული ვაკანსიების სისწორეს ვერ ვიძლევით გარანტიას. პირობები, ვადა და კონტაქტი პირველწყაროზე ან დამსაქმებელთან გადაამოწმე.',
          'We cannot guarantee that vacancies taken from other sites are accurate. Check the terms, deadline and contact details on the original source or with the employer.',
        ),
        p(
          'სამსახურის შეთავაზებისთვის არავის გადაუხადო ფული. საეჭვო ვაკანსია შეგვატყობინე hr@jobx.ge-ზე.',
          'Never pay anyone for a job offer. Report suspicious vacancies to hr@jobx.ge.',
        ),
        p(
          'კანდიდატებს კომპანიების სახელით წერილებს არ ვუგზავნით. თუ ასეთი წერილი JOBX-ის სახელით მიიღე, ის ჩვენგან არ არის.',
          'We do not e-mail candidates on behalf of companies. If you receive such a message in the name of JOBX, it did not come from us.',
        ),
      ],
    },
    {
      heading: p('3. კანდიდატებისთვის', '3. For candidates'),
      paragraphs: [
        p(
          'ვაკანსიების ძიება, რეზიუმეს შექმნა, ვაკანსიების შენახვა და ახალ ვაკანსიებზე გამოწერა უფასოა.',
          'Searching for jobs, creating a CV, saving vacancies and subscribing to job alerts are free.',
        ),
        p(
          'JOBX-ზე დამატებულ ვაკანსიაზე CV-ის გაგზავნისას შენი რეზიუმე და კონტაქტი იმ კომპანიას გადაეცემა, რომელმაც ვაკანსია განათავსა. მიუთითე მხოლოდ შენი, სწორი მონაცემები.',
          'When you send your CV to a vacancy posted on JOBX, your CV and contact details go to the company that posted it. Provide only your own, accurate details.',
        ),
        p(
          'რა მონაცემებს ვინახავთ, რამდენ ხანს და როგორ წაშლი მათ, წერია კონფიდენციალურობის პოლიტიკაში.',
          'What we store, for how long and how to delete it is described in the privacy policy.',
        ),
      ],
    },
    {
      heading: p('4. დამსაქმებლებისთვის', '4. For employers'),
      paragraphs: [
        p(
          'კომპანიის ანგარიშში სწორი მონაცემები მიუთითე და პაროლი არავის გაუზიარო. გუნდის წევრების მოქმედებებზე ანგარიშის მფლობელი კომპანია აგებს პასუხს.',
          'Keep your company details accurate and your password private. The company that owns the account is responsible for what its team members do.',
        ),
        p(
          'ვაკანსია უნდა იყოს რეალური და ზუსტად აღწერდეს სამუშაოს, პირობებსა და დამსაქმებელს. ვაკანსია საიტზე 30 დღე ჩანს; თარიღის შეცვლა 90 დღემდე შეიძლება.',
          'A vacancy must be real and describe the job, conditions and employer accurately. It stays on the site for 30 days; the date can be changed up to 90 days.',
        ),
        p(
          'კანდიდატების მონაცემები მხოლოდ შერჩევისთვის გამოიყენე და სხვას არ გადასცე. თუ კაბინეტში რეზიუმეს თავად ტვირთავ, ამის კანონიერ საფუძველზე პასუხს შენ აგებ.',
          'Use candidate data only for recruitment and do not pass it on. If you upload CVs to the account yourself, you are responsible for having a lawful basis to do so.',
        ),
      ],
    },
    {
      heading: p('5. რა არის აკრძალული', '5. What is not allowed'),
      paragraphs: [
        p(
          'დისკრიმინაციული მოთხოვნები, მაგალითად სქესის, ასაკის, ეროვნების, რელიგიის ან გარეგნობის მიხედვით, თუ ეს სამუშაოს ბუნებით არ არის გამართლებული.',
          'Discriminatory requirements, for example by sex, age, ethnicity, religion or appearance, unless the nature of the work genuinely requires it.',
        ),
        p(
          'ყალბი ან შეცდომაში შემყვანი ვაკანსია; კანდიდატისთვის ფულის მოთხოვნა სამსახურის, სწავლების ან დოკუმენტების სანაცვლოდ; უკანონო სამუშაო.',
          'Fake or misleading vacancies; asking candidates to pay for a job, training or documents; illegal work.',
        ),
        p(
          'ასეთ ვაკანსიას შეიძლება შევასწოროთ ან წავშალოთ, ხოლო ანგარიში დავბლოკოთ.',
          'We may edit or remove such vacancies and block the account.',
        ),
      ],
    },
    {
      heading: p('6. ფასიანი განთავსება', '6. Paid placement'),
      paragraphs: [
        p(
          `VIP განთავსება ${vipPriceGEL} ₾ ღირს, სუპერ VIP — ${premiumPriceGEL} ₾. ორივე ${vipDays === premiumDays ? `${vipDays} დღე` : `${vipDays} და ${premiumDays} დღე`} მოქმედებს. თანხა ინვოისით, საბანკო გადარიცხვით იხდება. განთავსება ჩაირთვება, როცა გადახდას დავადასტურებთ და ვაკანსია გამოქვეყნდება.`,
          `VIP placement costs ${vipPriceGEL} GEL and Super VIP ${premiumPriceGEL} GEL. Each lasts ${vipDays === premiumDays ? `${vipDays} days` : `${vipDays} and ${premiumDays} days`}. You pay the invoice by bank transfer. The placement starts once we confirm the payment and the vacancy is published.`,
        ),
        p(
          'თუ კაბინეტში დასრულების შეხსენება ჩართულია, განთავსების დასრულებამდე 3 დღით ადრე ელფოსტაზე განახლების ინვოისს გამოგიგზავნით. გადახდის შემდეგ განთავსება კიდევ 30 დღით გაგრძელდება. გადაუხდელი ინვოისი დასრულებიდან 7 დღეში უქმდება. თანხა ავტომატურად არასდროს ჩამოგეჭრება.',
          'If the expiry reminder is on in the company account, we e-mail a renewal invoice 3 days before the placement ends. Once paid, the placement continues for another 30 days. An unpaid invoice is cancelled 7 days after the end. Nothing is ever charged automatically.',
        ),
        p(
          'თუ გადახდილი განთავსება არ ჩაირთო, მაგალითად ვაკანსია არ გამოქვეყნდა, თანხას დაგიბრუნებთ. სხვა შემთხვევაში ფასიანი განთავსების თანხის დაბრუნების საკითხს განვიხილავთ hr@jobx.ge-ზე მოწერილი მოთხოვნის საფუძველზე.',
          'If a paid placement was never started, for example because the vacancy was not published, we refund the payment. In other cases we consider refunds of paid placements on request sent to hr@jobx.ge.',
        ),
      ],
    },
    {
      heading: p('7. ვაკანსიის ამოღება', '7. Removing a vacancy'),
      paragraphs: [
        p(
          'თუ სხვა საიტიდან აღებული შენი კომპანიის ვაკანსია JOBX-ზე არ გინდა, მოგვწერე hr@jobx.ge-ზე. მოთხოვნის დადასტურების შემდეგ ვაკანსიებს ამოვიღებთ და ახლებსაც აღარ განვათავსებთ.',
          'If you do not want your company’s vacancies taken from other sites to appear on JOBX, write to hr@jobx.ge. After the request is confirmed we remove them and stop adding new ones.',
        ),
        p(
          'საკუთარ ვაკანსიას კომპანიის კაბინეტიდან თავად დახურავ.',
          'You can close your own vacancy yourself in the company account.',
        ),
      ],
    },
    {
      heading: p('8. საიტის მუშაობა', '8. How the service works'),
      paragraphs: [
        p(
          'ვცდილობთ, საიტი შეუფერხებლად მუშაობდეს, მაგრამ შესაძლოა დროებით გაითიშოს ან შეიცვალოს. ფუნქციების დამატება, შეცვლა ან გაუქმება შეგვიძლია.',
          'We work to keep the site running, but it may be temporarily unavailable or change. We may add, change or remove features.',
        ),
        p(
          'კანონით დაშვებულ ფარგლებში JOBX არ აგებს პასუხს ზიანზე, რომელიც სხვა საიტის ან დამსაქმებლის მიერ მოწოდებული ინფორმაციიდან ან საიტის დროებითი შეფერხებიდან წარმოიშვა.',
          'To the extent permitted by law, JOBX is not liable for loss caused by information supplied by other sites or employers, or by temporary interruptions of the service.',
        ),
      ],
    },
    {
      heading: p('9. დავები და კანონი', '9. Disputes and governing law'),
      paragraphs: [
        p(
          'ამ წესებზე საქართველოს კანონმდებლობა ვრცელდება. პრეტენზიის შემთხვევაში ჯერ მოგვწერე hr@jobx.ge-ზე, რომ საკითხი ერთად მოვაგვაროთ. შეთანხმება თუ ვერ მოხერხდა, დავას საქართველოს სასამართლო განიხილავს.',
          'These terms are governed by the law of Georgia. If you have a complaint, first write to hr@jobx.ge so we can resolve it together. If we cannot agree, the dispute is decided by the courts of Georgia.',
        ),
      ],
    },
    {
      heading: p('10. ცვლილებები', '10. Changes'),
      paragraphs: [
        p(
          'წესების შეცვლისას ახალ ვერსიას ამ გვერდზე გამოვაქვეყნებთ და განახლების თარიღს შევცვლით. ცვლილების შემდეგ საიტით სარგებლობა ახალ წესებზე თანხმობას ნიშნავს.',
          'When we change these terms we publish the new version on this page and update the date. Using the site after a change means you accept the new terms.',
        ),
      ],
    },
  ],
};

export const privacyPage: LegalPage = {
  path: '/privacy',
  title: p('კონფიდენციალურობის პოლიტიკა', 'Privacy policy'),
  description:
    'რა მონაცემებს აგროვებს JOBX, რისთვის იყენებს, რამდენ ხანს ინახავს, ვის გადასცემს და როგორ მოითხოვო მათი ნახვა ან წაშლა.',
  intro: p(
    'აქ წერია, რა მონაცემებს ვაგროვებთ jobx.ge-ზე, რისთვის ვიყენებთ, რამდენ ხანს ვინახავთ და როგორ შეგიძლია მათი ნახვა, შესწორება ან წაშლა. მონაცემებს „პერსონალურ მონაცემთა დაცვის შესახებ“ საქართველოს კანონის მიხედვით ვამუშავებთ.',
    'This policy explains what data we collect on jobx.ge, why, how long we keep it and how you can see, correct or delete it. We process personal data under the Law of Georgia on Personal Data Protection.',
  ),
  sections: [
    {
      heading: p('1. ვინ ამუშავებს მონაცემებს', '1. Who processes your data'),
      paragraphs: [
        p(
          'მონაცემებს ამუშავებს JOBX (jobx.ge). ნებისმიერ საკითხზე, მათ შორის მონაცემების წაშლაზე, მოგვწერე hr@jobx.ge-ზე.',
          'Your data is processed by JOBX (jobx.ge). For any question, including deletion, write to hr@jobx.ge.',
        ),
      ],
    },
    {
      heading: p('2. საიტის დათვალიერება', '2. Browsing the site'),
      paragraphs: [
        p(
          'ძიებებისა და მოქმედებების ანონიმურ სტატისტიკას ვინახავთ: რა მოხდა და როდის. IP მისამართი, ქუქი-ფაილი ან სხვა იდენტიფიკატორი მასში არ ინახება. დეტალური ჩანაწერები 30 დღის შემდეგ იშლება და მხოლოდ დღიური ჯამები რჩება.',
          'We keep anonymous statistics of searches and actions: what happened and when, with no IP address, cookie or other identifier. Detailed records are deleted after 30 days; only daily totals remain.',
        ),
        p(
          'შენახული ვაკანსიები, თემა და რეზიუმეს მონახაზი შენს ბრაუზერში ინახება და ჩვენს სერვერზე არ იგზავნება.',
          'Saved vacancies, the colour theme and your CV draft are kept in your browser and are not sent to our server.',
        ),
        p(
          'ბოროტად გამოყენებისგან დასაცავად (მაგალითად, ზედმეტად ბევრი მოთხოვნის შესაზღუდად) IP მისამართს ვიყენებთ. სადაც მას ვინახავთ, მხოლოდ დაშიფრული (ჰეშირებული) სახით.',
          'We use your IP address to protect the site against abuse, for example to limit excessive requests. Where we store it, we store only a hashed form.',
        ),
      ],
    },
    {
      heading: p('3. რეზიუმე', '3. Your CV'),
      paragraphs: [
        p(
          'რეზიუმე შენს ბრაუზერში იქმნება. PDF-ად შენახვისას მისი ასლი ფოტოსთან ერთად JOBX-ზეც ინახება, ბოლო შენახვიდან 12 თვემდე. CV-ის გვერდზე „გასუფთავება“ ამ ასლს მაშინვე შლის. დაუსრულებელი რეზიუმე ჩვენთან არ ინახება.',
          'Your CV is created in your browser. When you save it as a PDF, a copy with your photo is also stored on JOBX for up to 12 months after the last save. “Clear” on the CV page deletes that copy immediately. An unfinished CV is not stored.',
        ),
        p(
          'შენახული რეზიუმე შემოწმებულ კომპანიებს JOBX-ის CV ბაზაში უჩანთ და შეუძლიათ შენთან დაკავშირება. ვინ ნახა შენი კონტაქტი, აღვრიცხავთ. თუ CV-ის გვერდზე ამ მონიშვნას მოხსნი, რეზიუმე ბაზიდან მაშინვე ქრება.',
          'A saved CV is shown to verified companies in the JOBX CV base, and they can contact you. We record who viewed your contact details. If you untick this option on the CV page, the CV leaves the base at once.',
        ),
      ],
    },
    {
      heading: p('4. CV-ის გაგზავნა ვაკანსიაზე', '4. Sending your CV to a vacancy'),
      paragraphs: [
        p(
          'JOBX-ზე დამატებულ ვაკანსიაზე CV-ის გაგზავნისას ვინახავთ შენს სახელს, ელფოსტას, ტელეფონს, რეზიუმეს და დამსაქმებლის კითხვებზე პასუხებს. ამას ვაკანსიის მფლობელი კომპანია ხედავს; გაგზავნა ამაზე შენი თანხმობაა.',
          'When you send your CV to a vacancy posted on JOBX, we store your name, e-mail, phone, CV and answers to the employer’s questions. The company that owns the vacancy sees them; sending is your consent to this.',
        ),
        p(
          'ატვირთული PDF რეზიუმე დახურულ საცავში ინახება და, როგორც გაგზავნისას გაფრთხილებთ, დამსაქმებლებს CV ბაზაშიც უჩანთ. კომპანიის გვერდიდან გაგზავნილი რეზიუმე მხოლოდ იმ კომპანიის ბაზაში ინახება.',
          'An uploaded PDF CV is kept in private storage and, as stated when you send it, is also shown to employers in the CV base. A CV sent from a company page is kept only in that company’s own base.',
        ),
        p(
          'განაცხადებს ვინახავთ, სანამ ისინი კომპანიის ანგარიშს სჭირდება. წაშლა ნებისმიერ დროს შეგიძლია მოითხოვო hr@jobx.ge-ზე.',
          'Applications are kept while the company account needs them. You can ask for deletion at any time at hr@jobx.ge.',
        ),
      ],
    },
    {
      heading: p('5. ვაკანსიების გამოწერა', '5. Job alerts'),
      paragraphs: [
        p(
          'გამოწერისთვის ვინახავთ შენს ელფოსტას და არჩეულ ფილტრებს. გამოწერა მხოლოდ ელფოსტით დადასტურების შემდეგ ირთვება, ყოველ წერილში კი გამოწერის გაუქმების ბმულია.',
          'For job alerts we store your e-mail and chosen filters. An alert starts only after you confirm it by e-mail, and every message has an unsubscribe link.',
        ),
      ],
    },
    {
      heading: p('6. კომპანიის ანგარიში', '6. Company accounts'),
      paragraphs: [
        p(
          'კომპანიის ანგარიშისთვის ვინახავთ კომპანიის მონაცემებს, გუნდის წევრების სახელსა და ელფოსტას, პაროლს დაშიფრული სახით, ვაკანსიებს, კანდიდატებსა და ინვოისებს. Google-ით შესვლისას Google-ისგან ვიღებთ სახელს და დადასტურებულ ელფოსტას.',
          'For a company account we store the company details, team members’ names and e-mails, the password in hashed form, vacancies, candidates and invoices. If you sign in with Google, we receive your name and verified e-mail from Google.',
        ),
        p(
          'შესვლა 30 დღე ძალაშია; გასვლა ან პაროლის შეცვლა სესიას მაშინვე ასრულებს. ინვოისებს ბუღალტრული აღრიცხვისთვის ვინახავთ.',
          'A sign-in lasts 30 days; signing out or changing the password ends the session at once. Invoices are kept for accounting.',
        ),
      ],
    },
    {
      heading: p('7. ქუქი-ფაილები და ანალიტიკა', '7. Cookies and analytics'),
      paragraphs: [
        p(
          'საჯარო გვერდებზე შეიძლება მუშაობდეს Google Analytics, Yandex Metrika და Meta Pixel, ვიზიტებისა და რეკლამის შედეგების გასაზომად. ეს სერვისები ქუქი-ფაილებს იყენებს. კომპანიის კაბინეტში ისინი არ მუშაობს.',
          'Public pages may use Google Analytics, Yandex Metrika and Meta Pixel to measure visits and advertising results. These services use cookies. They do not run in the company account.',
        ),
        p(
          'ამ ქუქი-ფაილების წაშლა ან დაბლოკვა ბრაუზერის პარამეტრებში შეგიძლია; საიტი ამის შემდეგაც იმუშავებს. კომპანიის ანგარიშში შესასვლელად აუცილებელ ქუქი-ფაილს მხოლოდ შესვლის შესანარჩუნებლად ვიყენებთ.',
          'You can delete or block these cookies in your browser settings; the site still works. The cookie needed to sign in to a company account is used only to keep you signed in.',
        ),
      ],
    },
    {
      heading: p('8. ვის გადაეცემა მონაცემები', '8. Who receives your data'),
      paragraphs: [
        p(
          'მონაცემებს არ ვყიდით. კანდიდატის მონაცემებს ვხედავთ ჩვენ და ის კომპანიები, რომლებსაც ზემოთ აღწერილი წესით გადაეცემა.',
          'We do not sell data. Candidate data is seen by us and by the companies it reaches as described above.',
        ),
        p(
          'საიტის სამუშაოდ ვიყენებთ მომწოდებლებს: Vercel (ჰოსტინგი და ფაილების საცავი), Supabase (მონაცემთა ბაზა), Resend (ელფოსტის გაგზავნა), Google (კომპანიებისთვის Google-ით შესვლა და ანალიტიკა), Yandex და Meta (ანალიტიკა). მათი სერვერები შეიძლება საქართველოს ფარგლებს გარეთ იყოს.',
          'We use these providers to run the site: Vercel (hosting and file storage), Supabase (database), Resend (sending e-mail), Google (Google sign-in for companies and analytics), Yandex and Meta (analytics). Their servers may be located outside Georgia.',
        ),
        p(
          'მონაცემებს სახელმწიფო ორგანოს მხოლოდ კანონით გათვალისწინებულ შემთხვევაში გადავცემთ.',
          'We disclose data to public authorities only where the law requires it.',
        ),
      ],
    },
    {
      heading: p('9. შენი უფლებები', '9. Your rights'),
      paragraphs: [
        p(
          'გაქვს უფლება, გაიგო, რა მონაცემებს ვამუშავებთ, მიიღო მათი ასლი, მოითხოვო შესწორება, წაშლა ან დამუშავების შეზღუდვა, უარი თქვა დამუშავებაზე და ნებისმიერ დროს გაიხმო თანხმობა.',
          'You have the right to know what data we process, get a copy, ask for correction, deletion or restriction, object to processing and withdraw your consent at any time.',
        ),
        p(
          'მოთხოვნა გამოგვიგზავნე hr@jobx.ge-ზე. კანონით დადგენილ ვადაში გიპასუხებთ. ვინაობის დასადასტურებლად შეიძლება დამატებითი ინფორმაცია გთხოვოთ.',
          'Send your request to hr@jobx.ge. We will reply within the time set by law and may ask for information to confirm your identity.',
        ),
        p(
          'თუ ფიქრობ, რომ შენს მონაცემებს კანონის დარღვევით ვამუშავებთ, შეგიძლია მიმართო საქართველოს პერსონალურ მონაცემთა დაცვის სამსახურს (personaldata.ge).',
          'If you believe we process your data unlawfully, you can complain to the Personal Data Protection Service of Georgia (personaldata.ge).',
        ),
      ],
    },
    {
      heading: p('10. ცვლილებები', '10. Changes'),
      paragraphs: [
        p(
          'პოლიტიკის შეცვლისას ახალ ვერსიას ამ გვერდზე გამოვაქვეყნებთ და განახლების თარიღს შევცვლით.',
          'When we change this policy we publish the new version on this page and update the date.',
        ),
      ],
    },
  ],
};
