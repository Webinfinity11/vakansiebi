import { SalaryExplorer } from '../salary-explorer';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { ContentPage } from '@/app/content-page';
import { LocalText } from '@/app/local-text';
import { contentMetadata } from '@/lib/content-seo';
import { salaryPages } from '@/lib/server/salary-pages';
import { translateUi } from '@/lib/ui-language';
import { groupDigits } from '@/lib/landing-facts';
import { roundPay } from '@/lib/salary-pages';
import {
  salaryDescription,
  salaryHeading,
  salaryTitle,
  salaryUpdatedCopy,
} from '@/lib/salary-seo';

export const dynamic = 'force-dynamic';
async function findRole(slug: string) {
  const role = (await salaryPages()).find((r) => r.slug === slug);
  if (!role) notFound();
  return role;
}
/** The same field's other pages, the ones with figures of their own, busiest first. */
async function relatedRoles(slug: string, group: string) {
  return (await salaryPages())
    .filter(
      (r) =>
        r.slug !== slug &&
        r.group === group &&
        r.kind !== 'legacy' &&
        (r.month || r.day),
    )
    .sort((a, b) => b.total - a.total)
    .slice(0, 8);
}
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const role = await findRole((await params).slug);
  return {
    ...contentMetadata(
      `/salaries/${role.slug}`,
      salaryTitle(role),
      salaryDescription(role),
    ),
    robots: { index: !!(role.month || role.day), follow: true },
  };
}
export default async function SalaryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [role, query] = await Promise.all([
    findRole((await params).slug),
    searchParams,
  ]);
  const initialPeriod = query.period === 'day' ? 'day' : 'month';
  const related = role.group ? await relatedRoles(role.slug, role.group) : [];
  return (
    <ContentPage
      path={`/salaries/${role.slug}`}
      title={{
        ka: salaryHeading(role),
        en: `${translateUi(role.label, 'en')} salaries`,
      }}
    >
      <SalaryExplorer
        key={initialPeriod}
        roles={[role]}
        detail
        initialPeriod={initialPeriod}
        updated={salaryUpdatedCopy()}
      />
      {related.length > 0 && (
        <nav className="salary-related" aria-labelledby="salary-related-title">
          <h2 id="salary-related-title">
            <LocalText ka="ხელფასები ამავე სფეროში" en="Pay in the same field" />
          </h2>
          <ul>
            {related.map((item) => {
              const period =
                item[initialPeriod] || !item.day ? initialPeriod : 'day';
              const pay = item[period] ?? item.month;
              const unit = pay === item.day ? 'day' : 'month';
              const amounts =
                pay &&
                `${groupDigits(roundPay(pay.low, unit))} – ${groupDigits(roundPay(pay.high, unit))} ₾`;
              return (
                <li key={item.slug}>
                  <Link
                    href={`/salaries/${item.slug}${unit === 'day' ? '?period=day' : ''}`}
                    prefetch={false}
                  >
                    <span>
                      <LocalText
                        ka={item.label}
                        en={translateUi(item.label, 'en')}
                      />
                    </span>
                    <b>
                      <LocalText
                        ka={`${amounts} / ${unit === 'day' ? 'დღე' : 'თვე'}`}
                        en={`${amounts} / ${unit}`}
                      />
                    </b>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
      <nav className="content-links">
        <Link
          href={initialPeriod === 'day' ? '/salaries?period=day' : '/salaries'}
        >
          <LocalText
            ka="ყველა პროფესია და გამოთვლის წესი"
            en="All professions and methodology"
          />
        </Link>
      </nav>
    </ContentPage>
  );
}
