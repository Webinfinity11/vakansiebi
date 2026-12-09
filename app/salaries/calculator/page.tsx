import Link from 'next/link';
import { ContentPage } from '../../content-page';
import { contentMetadata } from '@/lib/content-seo';
import { formatLari, fromGross, fromNet } from '@/lib/salary-calculator';
import { currentYear } from '@/lib/seo-landing';
import { SalaryCalculator } from './salary-calculator';

/* "ხელფასი ხელზე" vs "დარიცხული" is the question behind most pay searches;
   a working calculator answers it and is the kind of page others link to.
   Rates and sources: docs/salary-calculator-sources.md. */
export function generateMetadata() {
  return contentMetadata(
    '/salaries/calculator',
    `ხელფასის კალკულატორი ${currentYear()}: ხელზე მისაღები და დარიცხული`,
    'გამოთვალე ხელზე მისაღები ხელფასი დარიცხულიდან ან პირიქით: 20% საშემოსავლო გადასახადი და 2% საპენსიო შენატანი, თანხების დაშლით.',
  );
}

const examples = [800, 1000, 1500, 2000, 3000];

export default function SalaryCalculatorPage() {
  return (
    <ContentPage
      path="/salaries/calculator"
      title={{ ka: 'ხელფასის კალკულატორი', en: 'Salary calculator' }}
      intro={{
        ka: 'ჩაწერე დარიცხული ან ხელზე მისაღები თანხა და ნახე, რამდენი მიდის საშემოსავლო გადასახადზე და საპენსიო შენატანზე.',
        en: 'Enter the gross or take-home amount to see the income tax and pension contribution.',
      }}
    >
      <SalaryCalculator />
      <article className="pay-guide">
        <h2>როგორ ითვლება ხელზე მისაღები ხელფასი</h2>
        <p>
          დარიცხული ხელფასიდან ჯერ 2% საპენსიო შენატანი აკლდება, თუ საპენსიო
          სქემის მონაწილე ხარ. დარჩენილ თანხაზე ითვლება 20% საშემოსავლო
          გადასახადი. რაც ამის შემდეგ რჩება, ხელზე მისაღები ხელფასია.
        </p>
        <p>
          მაგალითად, 1000 ₾ დარიცხულიდან 20 ₾ საპენსიო ანგარიშზე გადაირიცხება,
          980 ₾-დან გადასახადი 196 ₾-ია და ხელზე 784 ₾ რჩება. საპენსიო სქემის
          გარეშე ხელზე 800 ₾ დაგრჩებოდა.
        </p>
        <h2>ხშირი თანხები</h2>
        <table>
          <thead>
            <tr>
              <th scope="col">დარიცხული</th>
              <th scope="col">საპენსიოთი</th>
              <th scope="col">საპენსიოს გარეშე</th>
            </tr>
          </thead>
          <tbody>
            {examples.map((gross) => (
              <tr key={gross}>
                <td>{formatLari(gross)}</td>
                <td>{formatLari(fromGross(gross, true).net)}</td>
                <td>{formatLari(fromGross(gross, false).net)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h2>ვაკანსიაში ხელზე წერია თუ დარიცხული?</h2>
        <p>
          დამსაქმებლები ორივენაირად წერენ და ხშირად არ აზუსტებენ. თუ
          განცხადებაში არ წერია, გასაუბრებაზე იკითხე: 1500 ₾ დარიცხულიდან ხელზე{' '}
          {formatLari(fromGross(1500).net)} რჩება, ხოლო 1500 ₾ ხელზე რომ მიიღო,
          დარიცხული {formatLari(fromNet(1500).gross)} უნდა იყოს.
        </p>
        <h2>დამსაქმებლის 2%</h2>
        <p>
          საპენსიო სქემაში დამსაქმებელიც რიცხავს 2%-ს. ეს თანხა შენს ხელფასს არ
          აკლდება: დამსაქმებელი მას დამატებით იხდის.
        </p>
        <p>
          ნახე, რა ხელფასებს წერენ დამსაქმებლები{' '}
          <Link href="/salaries">პროფესიების მიხედვით</Link>, ან მოძებნე{' '}
          <Link href="/?paid=true">ვაკანსიები მითითებული ხელფასით</Link>.
        </p>
      </article>
    </ContentPage>
  );
}
