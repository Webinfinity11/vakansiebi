import { englishPageCopy } from '@/lib/ui-landings';
import { UiText } from '@/app/ui-language';
import { siteName } from '@/lib/site-brand';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowRight, ChevronDown, Mail, Phone } from 'lucide-react';
import { PublicHeader } from '../public-header';
import { ServerSiteFooter } from '../server-site-footer';
import {
  invoiceContact,
  basicPriceGEL,
  paidPlacementPrices,
  placementDays,
  premiumDays,
  premiumDiscountPercent,
  premiumOldPriceGEL,
  premiumPriceGEL,
  vipPriceGEL,
} from '@/lib/billing';
import {
  placementFeatures,
  placementLabels,
  placementTiers,
} from '@/lib/placement';
import { billingSettings } from '@/lib/server/billing';
import { breadcrumbs, jsonLd } from '@/lib/seo';
import { ListingArt, WorkspaceArt } from './business-art';
import './business.css';

/* The address printed in the offer for employers. */
const employerEmail = 'hr@jobx.ge';

const postingSteps = [
  {
    title: 'შეავსეთ განცხადება',
    text: 'მიუთითეთ პოზიცია, პირობები, კომპანიის მონაცემები და განაცხადის მიღების გზა.',
  },
  {
    title: 'ვამოწმებთ',
    text: 'გაგზავნილ განცხადებას ადმინისტრატორი გამოქვეყნებამდე ამოწმებს.',
  },
  {
    title: 'ვაკანსია ქვეყნდება',
    text: 'კანდიდატები თქვენ მიერ მითითებული გზით დაგიკავშირდებიან.',
  },
];

const accountPoints = [
  {
    title: 'ხედავთ, რამდენმა ნახა ვაკანსია',
    text: 'ვაკანსიას ერთხელ ამატებთ, მერე ასწორებთ და ვადას აგრძელებთ, როცა დაგჭირდებათ.',
  },
  {
    title: 'კანდიდატები ერთ სიაშია',
    text: 'JOBX-ის რეზიუმით დაინტერესებული კანდიდატი თავად ჩნდება. ელფოსტაზე მიღებულ CV-ს თქვენ ტვირთავთ.',
  },
  {
    title: 'პასუხობთ მზა ტექსტით',
    text: 'ირჩევთ კანდიდატს, იბარებთ გასაუბრებაზე და იმავე გვერდიდან სწერთ.',
  },
];

export async function BusinessPageView({
  locale = 'ka',
}: {
  locale?: 'ka' | 'en';
}) {
  const premiumAvailable = await billingSettings()
    .then((settings) => !!settings)
    .catch(() => false);
  // Every package is always listed; without payment details a paid one is requested
  // through the contact page instead of the posting form.
  const allQuestions: {
    question: string;
    answer: string;
    values?: number[];
    paid?: boolean;
  }[] = [
    {
      question: 'შემიძლია ვაკანსია უფასოდ განვათავსო?',
      answer:
        'დიახ. აირჩიეთ უფასო განთავსება და შეავსეთ ვაკანსიის ფორმა. განცხადების გამოქვეყნება უფასოა, რეგისტრაცია საჭირო არ არის. ვაკანსია ადმინისტრატორის შემოწმებისა და დამტკიცების შემდეგ გამოჩნდება.',
    },
    {
      question: 'მჭირდება რეგისტრაცია?',
      answer:
        'განცხადების დასამატებლად რეგისტრაცია საჭირო არ არის. შეავსეთ ვაკანსიისა და კომპანიის მონაცემები და მიუთითეთ საკონტაქტო ინფორმაცია ან განაცხადის მიღების გზა. თუ კანდიდატების ერთ სივრცეში მართვა გსურთ, დაარეგისტრირეთ კომპანიის ანგარიში. ანგარიში ადმინისტრატორის დამტკიცების შემდეგ ჩაირთვება.',
    },
    {
      question: 'როდის გამოჩნდება ვაკანსია?',
      answer:
        'ვაკანსიის გაგზავნის შემდეგ განცხადებას ადმინისტრატორი ამოწმებს. საიტზე ის დამტკიცების შემდეგ გამოჩნდება. ფასიანი განთავსებისთვის გადახდის დადასტურებაც საჭიროა.',
    },
    {
      question: 'რა ღირს ფასიანი განთავსება?',
      answer:
        'სტანდარტული განთავსება ღირს {0} ₾, VIP — {1} ₾, SUPER VIP — {2} ₾. სამივე პაკეტი მოქმედებს {3} დღე გააქტიურებიდან. ვადის ამოწურვის შემდეგ ვაკანსია უფასო განთავსებაზე გადავა, თუ განაცხადების მიღების ვადა ჯერ არ გასულა.',
      values: [basicPriceGEL, vipPriceGEL, premiumPriceGEL, premiumDays],
      paid: true,
    },
    {
      question: 'როგორ გადავიხადო განთავსების საფასური?',
      answer:
        'ფასიანი პაკეტის არჩევისას მიიღებთ ინვოისს საბანკო რეკვიზიტებითა და გადარიცხვის დანიშნულებით. განთავსება განცხადებისა და ჩარიცხვის დადასტურების შემდეგ გააქტიურდება. თანხა ავტომატურად არ ჩამოიჭრება.',
      paid: true,
    },
  ];
  const questions = allQuestions.filter((q) => premiumAvailable || !q.paid);
  return (
    <div className="board-shell business-page">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLd(
            breadcrumbs(
              locale === 'en'
                ? [
                    { name: siteName, path: '/en' },
                    { name: 'For Employers', path: '/en/business' },
                  ]
                : [
                    { name: siteName, path: '/' },
                    { name: 'ბიზნესისთვის', path: '/business' },
                  ],
            ),
          ),
        }}
      />
      <div className="business-beta-bar" role="note">
        <UiText>{'კომპანიის სივრცე სატესტო რეჟიმში მუშაობს.'}</UiText>
      </div>
      <PublicHeader />
      <main className="business-main">
        <section className="business-hero" aria-labelledby="business-title">
          <Image
            src="/brand/jobx-mark.png"
            alt=""
            width={690}
            height={535}
            sizes="(max-width: 700px) 1px, 620px"
            className="business-hero-mark"
          />
          <div className="business-hero-body">
            <div className="business-hero-copy">
              <p className="business-hero-kicker">
                <UiText>JOBX დამსაქმებლებისთვის</UiText>
              </p>
              <h1 id="business-title">
                <UiText english={englishPageCopy.business.heading}>
                  ვაკანსიის განთავსება
                </UiText>
              </h1>
              <p>
                <UiText english={englishPageCopy.business.intro}>
                  {
                    'განათავსეთ ვაკანსია უფასოდ და რეგისტრაციის გარეშე. კომპანიის ანგარიშით კი კანდიდატებსა და CV-ებს ერთ სივრცეში მართავთ.'
                  }
                </UiText>
              </p>
              <div className="business-actions">
                <Link
                  href="/post-job"
                  prefetch={false}
                  className="ds-btn business-btn-white"
                >
                  <UiText>{'ვაკანსიის დამატება '}</UiText>
                  <ArrowRight size={18} aria-hidden="true" />
                </Link>
                <Link
                  href="/company?register=1"
                  prefetch={false}
                  className="ds-btn business-btn-light"
                >
                  <UiText>კომპანიის რეგისტრაცია</UiText>
                </Link>
              </div>
            </div>
            <ListingArt />
          </div>
          <ul className="business-hero-foot">
            <li>
              <UiText>უფასო განთავსება</UiText>
            </li>
            <li>
              <UiText>რეგისტრაციის გარეშე</UiText>
            </li>
          </ul>
        </section>

        <section id="how" aria-labelledby="business-process-title">
          <div className="business-section-heading">
            <h2 id="business-process-title">
              <UiText>{'როგორ განათავსოთ ვაკანსია'}</UiText>
            </h2>
            <p>
              <UiText>რეგისტრაცია საჭირო არ არის.</UiText>
            </p>
          </div>
          <ol className="business-process">
            {postingSteps.map(({ title, text }, index) => (
              <li key={title}>
                <span className="business-number" aria-hidden="true">
                  {index + 1}
                </span>
                <h3>
                  <UiText>{title}</UiText>
                </h3>
                <p>
                  <UiText>{text}</UiText>
                </p>
              </li>
            ))}
          </ol>
        </section>

        <section id="placements" aria-labelledby="business-placements-title">
          <div className="business-section-heading">
            <h2 id="business-placements-title">
              <UiText>{'განთავსების პირობები'}</UiText>
            </h2>
            <p>
              <UiText>
                {premiumAvailable
                  ? 'განთავსების ტიპს განცხადების შევსებისას აირჩევთ.'
                  : 'საბაზისო განთავსება უფასოა. ფასიან განთავსებაზე კითხვით დაგვიკავშირდით.'}
              </UiText>
            </p>
          </div>
          <div className="business-plan-grid">
            {placementTiers.map((tier) => (
              <article key={tier} className="business-plan" data-tier={tier}>
                <div className="business-plan-head">
                  <h3>
                    <UiText>{placementLabels[tier]}</UiText>
                  </h3>
                  {tier === 'premium' && (
                    <p>
                      <UiText values={[premiumDiscountPercent]}>
                        {'{0}%-იანი ფასდაკლება'}
                      </UiText>
                    </p>
                  )}
                </div>
                <div className="business-plan-price">
                  <strong>
                    {tier === 'standard' ? 0 : paidPlacementPrices[tier]} ₾
                  </strong>
                  {tier === 'premium' && (
                    <s>
                      <span className="sr-only">
                        <UiText>{'ძველი ფასი:'}</UiText>{' '}
                      </span>
                      {premiumOldPriceGEL} ₾
                    </s>
                  )}
                  {tier !== 'standard' && (
                    <span>
                      <UiText values={[placementDays[tier]]}>
                        {'{0} დღე'}
                      </UiText>
                    </span>
                  )}
                </div>
                <ul>
                  {placementFeatures[tier].map((feature) => (
                    <li key={feature}>
                      <UiText>{feature}</UiText>
                    </li>
                  ))}
                </ul>
                <Link
                  href={
                    tier === 'standard' || premiumAvailable
                      ? `/post-job?placement=${tier}`
                      : '/contact'
                  }
                  prefetch={false}
                  className="business-plan-button"
                >
                  {tier !== 'standard' && !premiumAvailable ? (
                    <UiText>დაგვიკავშირდით</UiText>
                  ) : tier === 'standard' ? (
                    <UiText>უფასოდ განთავსება</UiText>
                  ) : tier === 'basic' ? (
                    <UiText>სტანდარტულის არჩევა</UiText>
                  ) : tier === 'vip' ? (
                    <UiText>VIP-ის არჩევა</UiText>
                  ) : (
                    <UiText>SUPER VIP-ის არჩევა</UiText>
                  )}
                  <ArrowRight size={17} aria-hidden="true" />
                </Link>
              </article>
            ))}
          </div>
          {premiumAvailable && (
            <p className="business-plan-terms">
              <UiText>
                {
                  'ფასიანი პაკეტის 30-დღიანი პერიოდი იწყება განცხადებისა და ჩარიცხვის დადასტურების შემდეგ. დასრულების შემდეგ ვაკანსია უფასო განთავსებაზე რჩება მის ბოლო ვადამდე. თანხა ავტომატურად არ ჩამოიჭრება.'
                }
              </UiText>
            </p>
          )}
        </section>

        <section
          id="features"
          className="business-account"
          aria-labelledby="business-features-title"
        >
          <div className="business-account-copy">
            <h2 id="business-features-title">
              <UiText>კომპანიის ანგარიში</UiText>
            </h2>
            <p>
              <UiText>
                ვაკანსიები, კანდიდატები და მათი CV-ები ერთ ადგილას. ანგარიში
                უფასოა.
              </UiText>
            </p>
            <ul>
              {accountPoints.map(({ title, text }) => (
                <li key={title}>
                  <h3>
                    <UiText>{title}</UiText>
                  </h3>
                  <p>
                    <UiText>{text}</UiText>
                  </p>
                </li>
              ))}
            </ul>
            <Link
              href="/company?register=1"
              prefetch={false}
              className="ds-btn ds-btn--primary"
            >
              <UiText>კომპანიის რეგისტრაცია</UiText>
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
          <WorkspaceArt />
        </section>

        <section
          className="business-faq"
          id="faq"
          aria-labelledby="business-faq-title"
        >
          <div className="business-section-heading">
            <h2 id="business-faq-title">
              <UiText>{'კითხვები და პასუხები'}</UiText>
            </h2>
          </div>
          <div className="business-faq-list">
            {questions.map(({ question, answer, values }) => (
              <details key={question}>
                <summary>
                  <UiText>{question}</UiText>
                  <ChevronDown size={18} aria-hidden="true" />
                </summary>
                <p>
                  <UiText values={values}>{answer}</UiText>
                </p>
              </details>
            ))}
          </div>
        </section>

        <section
          className="business-start"
          aria-labelledby="business-start-title"
        >
          <h2 id="business-start-title">
            <UiText>{'განათავსეთ ვაკანსია JOBX.GE-ზე'}</UiText>
          </h2>
          <Link
            href="/post-job"
            prefetch={false}
            className="ds-btn business-btn-white"
          >
            <UiText>{'ვაკანსიის დამატება '}</UiText>
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
          <div className="business-start-contacts">
            <a href={`mailto:${employerEmail}`}>
              <Mail size={18} aria-hidden="true" />
              {employerEmail}
            </a>
            <a href={`tel:${invoiceContact.telephone}`}>
              <Phone size={18} aria-hidden="true" />
              {invoiceContact.phone}
            </a>
          </div>
        </section>
      </main>
      <ServerSiteFooter showDirectory={false} />
    </div>
  );
}
