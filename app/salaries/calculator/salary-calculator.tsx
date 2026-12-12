"use client";
import { useId, useState } from "react";
import {
  formatLari,
  fromGross,
  fromNet,
  readLari,
} from "@/lib/salary-calculator";
import { useUi } from "../../ui-language";
import "../salaries.css";
import "./calculator.css";

type Direction = "gross" | "net";

export function SalaryCalculator() {
  const id = useId();
  const en = useUi().locale === "en";
  const t = (ka: string, english: string) => (en ? english : ka);
  const [direction, setDirection] = useState<Direction>("gross");
  const [text, setText] = useState("1500");
  const [pension, setPension] = useState(true);
  const amount = readLari(text);
  const result =
    amount === null
      ? null
      : direction === "gross"
        ? fromGross(amount, pension)
        : fromNet(amount, pension);
  return (
    <section className="pay-calculator" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="sr-only">
        {t("ხელფასის გამოთვლა", "Calculate pay")}
      </h2>
      <div className="pay-calculator__controls">
        <div
          className="salary-period"
          role="group"
          aria-label={t("რას იცნობ", "What you know")}
        >
          <button
            type="button"
            aria-pressed={direction === "gross"}
            onClick={() => setDirection("gross")}
          >
            {t("დარიცხულიდან ხელზე", "Gross to take-home")}
          </button>
          <button
            type="button"
            aria-pressed={direction === "net"}
            onClick={() => setDirection("net")}
          >
            {t("ხელზე მისაღებიდან დარიცხულზე", "Take-home to gross")}
          </button>
        </div>
        <div className="pay-calculator__fields">
          <label className="pay-calculator__amount" htmlFor={`${id}-amount`}>
            <span>
              {direction === "gross"
                ? t("დარიცხული ხელფასი (თვეში)", "Gross salary (per month)")
                : t(
                    "ხელზე მისაღები ხელფასი (თვეში)",
                    "Take-home pay (per month)",
                  )}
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
            <small id={`${id}-hint`} hidden={amount !== null}>
              {t(
                "ჩაწერე თანხა ციფრებით, მაგალითად 1500.",
                "Enter the amount in digits, for example 1500.",
              )}
            </small>
          </label>
          <label className="pay-calculator__check">
            <input
              type="checkbox"
              checked={pension}
              onChange={(event) => setPension(event.target.checked)}
            />
            <span>
              {t("საპენსიო სქემის მონაწილე ვარ", "I am in the pension scheme")}
              <small>
                {t(
                  "ხელფასიდან 2% საპენსიო ანგარიშზე გადაირიცხება",
                  "2% of the salary goes to your pension account",
                )}
              </small>
            </span>
          </label>
        </div>
      </div>
      <div className="pay-calculator__summary" aria-live="polite">
        {result ? (
          <dl className="pay-calculator__result">
            <div>
              <dt>{t("დარიცხული ხელფასი", "Gross salary")}</dt>
              <dd>{formatLari(result.gross)}</dd>
            </div>
            {pension && (
              <div>
                <dt>
                  {t("საპენსიო შენატანი (2%)", "Pension contribution (2%)")}
                </dt>
                <dd>− {formatLari(result.pension)}</dd>
              </div>
            )}
            <div>
              <dt>{t("საშემოსავლო გადასახადი (20%)", "Income tax (20%)")}</dt>
              <dd>− {formatLari(result.incomeTax)}</dd>
            </div>
            <div className="pay-calculator__net">
              <dt>{t("ხელზე მისაღები", "Take-home pay")}</dt>
              <dd>{formatLari(result.net)}</dd>
            </div>
            {pension && (
              <p>
                {en
                  ? `Your employer adds another ${formatLari(result.employerPension)} to your pension account. It does not come out of your salary.`
                  : `დამსაქმებელი შენს საპენსიო ანგარიშზე დამატებით ${formatLari(result.employerPension)}-ს რიცხავს. ეს თანხა ხელფასს არ აკლდება.`}
              </p>
            )}
          </dl>
        ) : (
          <p className="pay-calculator__empty">
            {t(
              "ჩაწერე თანხა და აქ გამოჩნდება შედეგი.",
              "Enter an amount to see the result here.",
            )}
          </p>
        )}
      </div>
    </section>
  );
}
