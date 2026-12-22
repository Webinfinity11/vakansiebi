import type { ReactNode } from 'react';
import { MapPin, Send } from 'lucide-react';
import { UiText } from '@/app/ui-language';

/* What an employer does in the company account, in order. Each drawing is a piece
   of the real workspace with made-up candidates, large enough to read. */
function VacancyScreen() {
  return (
    <div className="ba-screen">
      <div className="ba-row">
        <b className="ba-logo">
          <UiText>კ</UiText>
        </b>
        <span className="ba-grow">
          <strong>
            <UiText>ბარისტა</UiText>
          </strong>
          <small>
            <UiText>თქვენი კომპანია</UiText>
          </small>
        </span>
      </div>
      <strong className="ba-pay">1 500 ₾</strong>
      <span className="ba-line">
        <MapPin size={16} />
        <UiText>თბილისი</UiText>
      </span>
      <span className="ba-foot">
        <UiText>აქტიური</UiText>
      </span>
    </div>
  );
}

const applicants = [
  { initials: 'ა.ბ.', time: 'ახლახან' },
  { initials: 'ნ.გ.', time: '1 სთ წინ' },
  { initials: 'ლ.ც.', time: '3 სთ წინ' },
];
function ApplicationsScreen() {
  return (
    <div className="ba-screen">
      <div className="ba-figures">
        <span>
          <strong>124</strong>
          <UiText>ნახვა</UiText>
        </span>
        <span>
          <strong>3</strong>
          <UiText>კანდიდატი</UiText>
        </span>
      </div>
      <ul>
        {applicants.map(({ initials, time }) => (
          <li key={initials} className="ba-row">
            <strong className="ba-grow">
              <UiText>{initials}</UiText>
            </strong>
            <small>
              <UiText>{time}</UiText>
            </small>
            <em>CV</em>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ReplyScreen() {
  return (
    <div className="ba-screen">
      <div className="ba-row">
        <strong className="ba-grow">
          <UiText>ა.ბ.</UiText>
        </strong>
        <span className="ba-stage">
          <UiText>გასაუბრებაზე</UiText>
        </span>
      </div>
      <p className="ba-message">
        <UiText>გამარჯობა! გვსურს გასაუბრებაზე მოგიწვიოთ.</UiText>
      </p>
      <span className="ba-send">
        <UiText>წერილის მიწერა</UiText>
        <Send size={16} />
      </span>
    </div>
  );
}

const steps: { title: string; text: string; screen: ReactNode }[] = [
  {
    title: 'ამატებთ ვაკანსიას',
    text: 'ლოგოსა და კომპანიის აღწერას ერთხელ ავსებთ და ყველა თქვენს ვაკანსიაზე გამოჩნდება.',
    screen: <VacancyScreen />,
  },
  {
    title: 'აგროვებთ კანდიდატებს',
    text: 'JOBX-ზე შექმნილი რეზიუმით დაინტერესებული კანდიდატი სიაში თავად ჩნდება. ელფოსტაზე მიღებულ CV-ს თქვენ ამატებთ.',
    screen: <ApplicationsScreen />,
  },
  {
    title: 'ირჩევთ და პასუხობთ',
    text: 'კანდიდატს გადაიყვანთ ეტაპზე „გასაუბრებაზე“ და მზა ტექსტით მისწერთ.',
    screen: <ReplyScreen />,
  },
];

export function AccountSteps() {
  return (
    <ol className="business-account-steps">
      {steps.map(({ title, text, screen }, index) => (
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
          <div className="ba-stage-area" aria-hidden="true">
            {screen}
          </div>
        </li>
      ))}
    </ol>
  );
}
