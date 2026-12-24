import { ChevronDown } from 'lucide-react';
import Link from 'next/link';

/* The text under the builder, rendered on the server: the builder itself only
   appears in the browser, so this is what a search engine reads on the page.
   "სივი" is written once, the way people type it; elsewhere it is CV or რეზიუმე. */
const steps: [string, string][] = [
  [
    'შეავსე ინფორმაცია',
    'ჩაწერე საკონტაქტო მონაცემები, გამოცდილება, განათლება, უნარები და ენები.',
  ],
  [
    'აირჩიე შაბლონი',
    'ოთხი ვარიანტია: კლასიკური, თანამედროვე, კომპაქტური და გამოკვეთილი. ფერისა და შრიფტის შეცვლაც შეგიძლია.',
  ],
  [
    'შეინახე PDF-ად',
    'გაგზავნამდე ფაილი გახსენი და ტელეფონის ნომერი და ელფოსტა გადაამოწმე.',
  ],
];

const parts: [string, string][] = [
  [
    'საკონტაქტო ინფორმაცია',
    'სახელი და გვარი, მოქმედი ტელეფონი, ელფოსტა და ქალაქი.',
  ],
  ['ჩემ შესახებ', 'ორი-სამი წინადადება შენს გამოცდილებასა და ძლიერ მხარეებზე.'],
  [
    'სამუშაო გამოცდილება',
    'დაიწყე ბოლო სამსახურით. დაწერე, რას აკეთებდი და რა შედეგი გქონდა.',
  ],
  ['განათლება', 'სასწავლებელი, სპეციალობა და სწავლის პერიოდი.'],
  [
    'უნარები და ენები',
    'მიუთითე ის, რაც ამ ვაკანსიას სჭირდება. ენებს ცოდნის დონეც დაურთე.',
  ],
];

const questions: [string, string][] = [
  [
    'სივის შექმნა უფასოა?',
    'კი. რეზიუმეს შევსება და PDF-ად ჩამოტვირთვა უფასოა და რეგისტრაცია არ გჭირდება.',
  ],
  [
    'CV და რეზიუმე ერთი და იგივეა?',
    'საქართველოში ვაკანსიებში ორივე სიტყვა, ჩვეულებრივ, ერთსა და იმავე დოკუმენტს ნიშნავს. თუ დამსაქმებელი კონკრეტულ ფორმას ითხოვს, ის გამოიყენე.',
  ],
  [
    'რომელი შაბლონი ავირჩიო?',
    'თუ არ იცი, აირჩიე კლასიკური. თანამედროვე შაბლონი ორსვეტიანია და რეზიუმეების დამუშავების ზოგი პროგრამა მას ცუდად კითხულობს.',
  ],
  [
    'ფოტო აუცილებელია?',
    'არა, თუ განცხადებაში პირდაპირ არ ითხოვენ. ფოტოს დამალვა ნებისმიერ დროს შეგიძლია.',
  ],
  [
    'ინგლისურად როგორ გავაკეთო?',
    'რედაქტორში რეზიუმეს ენად English აირჩიე. სექციების სათაურები შეიცვლება, შენი ტექსტი კი ინგლისურად თავად უნდა ჩაწერო.',
  ],
  [
    'სად ინახება ჩემი რეზიუმე?',
    'შენს ბრაუზერში. PDF-ად შენახვისას ასლი JOBX-ზეც ინახება 12 თვემდე და „გასუფთავებით“ წაიშლება. CV ბაზაში გამოჩენას რედაქტორშივე მართავ.',
  ],
];

export function CvGuide() {
  return (
    <section className="cv-guide" aria-labelledby="cv-guide-steps">
      <div className="cv-guide-card">
        <h2 id="cv-guide-steps">როგორ გააკეთო CV</h2>
        <ol className="cv-guide-steps">
          {steps.map(([name, text], index) => (
            <li key={name}>
              <span className="cv-guide-number" aria-hidden="true">
                {index + 1}
              </span>
              <h3>{name}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </div>
      <div className="cv-guide-columns">
        <div className="cv-guide-card">
          <h2>რა უნდა ეწეროს რეზიუმეში</h2>
          <dl>
            {parts.map(([name, text]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="cv-guide-card">
          <h2>ხშირად დასმული კითხვები</h2>
          <div className="cv-guide-questions">
            {questions.map(([question, answer]) => (
              <details key={question}>
                <summary>
                  <h3>{question}</h3>
                  <ChevronDown size={20} aria-hidden="true" />
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
          <p className="cv-guide-more">
            ჯერ არ გიმუშავია? ნახე,{' '}
            <Link href="/blog/reziume-gamotsdilebis-gareshe">
              როგორ დაწერო რეზიუმე სამუშაო გამოცდილების გარეშე
            </Link>
            . თუ სამოტივაციო წერილსაც ითხოვენ, გამოიყენე{' '}
            <Link href="/blog/samotivatsio-tserili-nimushi">ჩვენი ნიმუში</Link>.
          </p>
        </div>
      </div>
    </section>
  );
}
