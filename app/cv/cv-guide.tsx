import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { LocalText } from '../local-text';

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

const english: Record<string, string> = {
  "შეავსე ინფორმაცია":
    "Fill in your details",
  "აირჩიე შაბლონი":
    "Choose a template",
  "შეინახე PDF-ად":
    "Save as PDF",
  "ჩაწერე საკონტაქტო მონაცემები, გამოცდილება, განათლება, უნარები და ენები.":
    "Add your contact details, experience, education, skills and languages.",
  "ოთხი ვარიანტია: კლასიკური, თანამედროვე, კომპაქტური და გამოკვეთილი. ფერისა და შრიფტის შეცვლაც შეგიძლია.":
    "There are four: classic, modern, compact and bold. You can also change the colour and the font.",
  "გაგზავნამდე ფაილი გახსენი და ტელეფონის ნომერი და ელფოსტა გადაამოწმე.":
    "Before sending it, open the file and check your phone number and email.",
  "საკონტაქტო ინფორმაცია":
    "Contact details",
  "სახელი და გვარი, მოქმედი ტელეფონი, ელფოსტა და ქალაქი.":
    "Full name, a working phone number, email and city.",
  "ჩემ შესახებ":
    "About me",
  "ორი-სამი წინადადება შენს გამოცდილებასა და ძლიერ მხარეებზე.":
    "Two or three sentences on your experience and strengths.",
  "სამუშაო გამოცდილება":
    "Work experience",
  "დაიწყე ბოლო სამსახურით. დაწერე, რას აკეთებდი და რა შედეგი გქონდა.":
    "Start with your latest job. Say what you did and what came of it.",
  "განათლება":
    "Education",
  "სასწავლებელი, სპეციალობა და სწავლის პერიოდი.":
    "School or university, field of study and dates.",
  "უნარები და ენები":
    "Skills and languages",
  "მიუთითე ის, რაც ამ ვაკანსიას სჭირდება. ენებს ცოდნის დონეც დაურთე.":
    "List what this job needs. Add your level for each language.",
  "სივის შექმნა უფასოა?":
    "Is it free to create a CV?",
  "კი. რეზიუმეს შევსება და PDF-ად ჩამოტვირთვა უფასოა და რეგისტრაცია არ გჭირდება.":
    "Yes. Filling in a CV and downloading it as a PDF is free, with no registration.",
  "CV და რეზიუმე ერთი და იგივეა?":
    "Are a CV and a resume the same thing?",
  "საქართველოში ვაკანსიებში ორივე სიტყვა, ჩვეულებრივ, ერთსა და იმავე დოკუმენტს ნიშნავს. თუ დამსაქმებელი კონკრეტულ ფორმას ითხოვს, ის გამოიყენე.":
    "In Georgian job listings both words usually mean the same document. If an employer asks for a specific form, use that one.",
  "რომელი შაბლონი ავირჩიო?":
    "Which template should I choose?",
  "თუ არ იცი, აირჩიე კლასიკური. თანამედროვე შაბლონი ორსვეტიანია და რეზიუმეების დამუშავების ზოგი პროგრამა მას ცუდად კითხულობს.":
    "If you are not sure, choose classic. The modern template has two columns, and some CV-processing software reads it poorly.",
  "ფოტო აუცილებელია?":
    "Do I need a photo?",
  "არა, თუ განცხადებაში პირდაპირ არ ითხოვენ. ფოტოს დამალვა ნებისმიერ დროს შეგიძლია.":
    "No, unless the listing asks for one. You can hide the photo at any time.",
  "ინგლისურად როგორ გავაკეთო?":
    "How do I make a CV in English?",
  "რედაქტორში რეზიუმეს ენად English აირჩიე. სექციების სათაურები შეიცვლება, შენი ტექსტი კი ინგლისურად თავად უნდა ჩაწერო.":
    "Set the CV document language to English in the editor. The section headings change; your own text you write in English yourself.",
  "სად ინახება ჩემი რეზიუმე?":
    "Where is my CV stored?",
  "შენს ბრაუზერში. PDF-ად შენახვისას ასლი JOBX-ზეც ინახება 12 თვემდე და „გასუფთავებით“ წაიშლება. CV ბაზაში გამოჩენას რედაქტორშივე მართავ.":
    "In your browser. When you save a PDF, a copy is also kept on JOBX for up to 12 months; “Clear” deletes it. You control whether it appears in the CV database in the editor.",
  "როგორ გააკეთო CV":
    "How to make a CV",
  "რა უნდა ეწეროს რეზიუმეში":
    "What a CV should include",
  "ხშირად დასმული კითხვები":
    "Frequently asked questions",
};
const Text = ({ children }: { children: string }) => (
  <LocalText ka={children} en={english[children] ?? children} />
);

export function CvGuide() {
  return (
    <section className="cv-guide" aria-labelledby="cv-guide-steps">
      <div className="cv-guide-card">
        <h2 id="cv-guide-steps"><Text>როგორ გააკეთო CV</Text></h2>
        <ol className="cv-guide-steps">
          {steps.map(([name, text], index) => (
            <li key={name}>
              <span className="cv-guide-number" aria-hidden="true">
                {index + 1}
              </span>
              <h3><Text>{name}</Text></h3>
              <p><Text>{text}</Text></p>
            </li>
          ))}
        </ol>
      </div>
      <div className="cv-guide-columns">
        <div className="cv-guide-card">
          <h2><Text>რა უნდა ეწეროს რეზიუმეში</Text></h2>
          <dl>
            {parts.map(([name, text]) => (
              <div key={name}>
                <dt><Text>{name}</Text></dt>
                <dd><Text>{text}</Text></dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="cv-guide-card">
          <h2><Text>ხშირად დასმული კითხვები</Text></h2>
          <div className="cv-guide-questions">
            {questions.map(([question, answer]) => (
              <details key={question}>
                <summary>
                  <h3><Text>{question}</Text></h3>
                  <ChevronDown size={20} aria-hidden="true" />
                </summary>
                <p><Text>{answer}</Text></p>
              </details>
            ))}
          </div>
          <p className="cv-guide-more">
            <LocalText ka="ჯერ არ გიმუშავია? ნახე," en="No work experience yet? See" />{' '}
            <Link href="/blog/reziume-gamotsdilebis-gareshe">
              <LocalText
                ka="როგორ დაწერო რეზიუმე სამუშაო გამოცდილების გარეშე"
                en="how to write a CV without experience (in Georgian)"
              />
            </Link>
            <LocalText
              ka=". თუ სამოტივაციო წერილსაც ითხოვენ, გამოიყენე"
              en=". If a cover letter is requested too, use"
            />{' '}
            <Link href="/blog/samotivatsio-tserili-nimushi">
              <LocalText ka="ჩვენი ნიმუში" en="our sample" />
            </Link>
            .
          </p>
        </div>
      </div>
    </section>
  );
}
