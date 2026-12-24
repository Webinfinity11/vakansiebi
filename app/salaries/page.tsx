import Link from 'next/link';
import { ContentPage } from '../content-page';
import { LocalText } from '../local-text';
import { contentMetadata } from '@/lib/content-seo';
import { salaryPages } from '@/lib/server/salary-pages';
import { SalaryExplorer } from './salary-explorer';
import { SalaryDirectory } from './salary-directory';
import { salaryIndexDescription, salaryUpdatedCopy } from '@/lib/salary-seo';
import { currentYear } from '@/lib/seo-landing';

export const dynamic = 'force-dynamic';
export async function generateMetadata() {
  return contentMetadata(
    '/salaries',
    `ხელფასები საქართველოში ${currentYear()} — სფეროებისა და პროფესიების მიხედვით`,
    salaryIndexDescription(await salaryPages()),
  );
}
export default async function SalariesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [roles, params] = await Promise.all([salaryPages(), searchParams]);
  const initialPeriod = params.period === 'day' ? 'day' : 'month';
  return (
    <ContentPage
      path="/salaries"
      title={{
        ka: 'ხელფასები საქართველოში',
        en: 'Salaries in Georgia',
      }}
    >
      <p className="salary-calculator-link">
        <Link href="/salaries/calculator">
          <LocalText ka="ხელფასის კალკულატორი" en="Salary calculator" />
        </Link>
        <LocalText
          ka=": რამდენი დაგრჩება ხელზე დარიცხულიდან."
          en=": how much of a gross salary you take home."
        />
      </p>
      <SalaryExplorer
        key={initialPeriod}
        roles={roles}
        initialPeriod={initialPeriod}
        updated={salaryUpdatedCopy()}
      />
      <SalaryDirectory roles={roles} />
    </ContentPage>
  );
}
