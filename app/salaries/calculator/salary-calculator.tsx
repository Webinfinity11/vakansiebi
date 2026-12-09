'use client';
import { useId, useState } from 'react';
import {
  formatLari,
  fromGross,
  fromNet,
  readLari,
} from '@/lib/salary-calculator';
import '../salaries.css';
import './calculator.css';

type Direction = 'gross' | 'net';

export function SalaryCalculator() {
  const id = useId();
  const [direction, setDirection] = useState<Direction>('gross');
  const [text, setText] = useState('1500');
  const [pension, setPension] = useState(true);
  const amount = readLari(text);
  const result =
    amount === null
      ? null
      : direction === 'gross'
        ? fromGross(amount, pension)
        : fromNet(amount, pension);
  return (
    <section className="pay-calculator" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="sr-only">
        ხელფასის გამოთვლა
      </h2>
      <div className="salary-period" role="group" aria-label="რას იცნობ">
        <button
          type="button"
          aria-pressed={direction === 'gross'}
          onClick={() => setDirection('gross')}
        >
          დარიცხულიდან ხელზე
        </button>
        <button
          type="button"
          aria-pressed={direction === 'net'}
          onClick={() => setDirection('net')}
        >
          ხელზე მისაღებიდან დარიცხულზე
        </button>
      </div>
      <div className="pay-calculator__fields">
        <label className="pay-calculator__amount" htmlFor={`${id}-amount`}>
          <span>
            {direction === 'gross'
              ? 'დარიცხული ხელფასი (თვეში)'
              : 'ხელზე მისაღები ხელფასი (თვეში)'}
          </span>
          <span className="pay-calculator__input">
            <input
              id={`${id}-amount`}
              className="ds-input"
              inputMode="decimal"
              autoComplete="off"
              value={text}
              onChange={(event) => setText(event.target.value)}
              aria-invalid={amount === null}
              aria-describedby={`${id}-hint`}
            />
            <span aria-hidden="true">₾</span>
          </span>
          <small id={`${id}-hint`}>
            {amount === null ? 'ჩაწერე თანხა ციფრებით, მაგალითად 1500.' : ' '}
          </small>
        </label>
        <label className="pay-calculator__check">
          <input
            type="checkbox"
            checked={pension}
            onChange={(event) => setPension(event.target.checked)}
          />
          <span>
            საპენსიო სქემის მონაწილე ვარ
            <small>ხელფასიდან 2% საპენსიო ანგარიშზე გადაირიცხება</small>
          </span>
        </label>
      </div>
      {result && (
        <dl className="pay-calculator__result" aria-live="polite">
          <div>
            <dt>დარიცხული ხელფასი</dt>
            <dd>{formatLari(result.gross)}</dd>
          </div>
          {pension && (
            <div>
              <dt>საპენსიო შენატანი (2%)</dt>
              <dd>− {formatLari(result.pension)}</dd>
            </div>
          )}
          <div>
            <dt>საშემოსავლო გადასახადი (20%)</dt>
            <dd>− {formatLari(result.incomeTax)}</dd>
          </div>
          <div className="pay-calculator__net">
            <dt>ხელზე მისაღები</dt>
            <dd>{formatLari(result.net)}</dd>
          </div>
          {pension && (
            <p>
              დამსაქმებელი შენს საპენსიო ანგარიშზე დამატებით{' '}
              {formatLari(result.employerPension)}-ს რიცხავს. ეს თანხა ხელფასს
              არ აკლდება.
            </p>
          )}
        </dl>
      )}
    </section>
  );
}
