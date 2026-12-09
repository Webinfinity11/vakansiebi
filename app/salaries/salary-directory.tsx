import Link from 'next/link';
import { LocalText } from '../local-text';
import { translateUi } from '@/lib/ui-language';
import type { SalaryRole } from '@/lib/salary-pages';

/* Every salary page with stated pay, as plain links grouped by category. The explorer
   above shows only a dozen rows until it is expanded; this list lets readers and crawlers
   reach each category and profession page from the index. */
export function SalaryDirectory({ roles }: { roles: SalaryRole[] }) {
  const withPay = roles.filter((role) => role.month || role.day);
  const listed = withPay.filter((role) => role.kind !== 'legacy');
  // Single-word roles ("მზარეული", "ბარისტა") have pages of their own outside the categories.
  const common = withPay
    .filter((role) => role.kind === 'legacy')
    .sort((a, b) => a.label.localeCompare(b.label, 'ka'));
  const groups = listed
    .filter((role) => role.kind === 'category')
    .map((category) => ({
      category,
      professions: listed
        .filter(
          (role) => role.kind === 'profession' && role.group === category.group,
        )
        .sort((a, b) => b.total - a.total),
    }));
  if (!groups.length && !common.length) return null;
  const text = (label: string) => (
    <LocalText ka={label} en={translateUi(label, 'en')} />
  );
  return (
    <section
      className="salary-directory"
      aria-labelledby="salary-directory-title"
    >
      <h2 id="salary-directory-title">
        <LocalText
          ka="ხელფასები ყველა სფეროსა და პროფესიაში"
          en="Salaries by field and profession"
        />
      </h2>
      {common.length > 0 && (
        <>
          <h3>
            <LocalText ka="ხშირი პროფესიები" en="Common jobs" />
          </h3>
          <ul className="salary-directory-common">
            {common.map((role) => (
              <li key={role.slug}>
                <Link href={`/salaries/${role.slug}`} prefetch={false}>
                  {text(role.label)}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="salary-directory-groups">
        {groups.map(({ category, professions }) => (
          <div key={category.slug}>
            <h3>
              <Link href={`/salaries/${category.slug}`} prefetch={false}>
                {text(category.label)}
              </Link>
            </h3>
            {professions.length > 0 && (
              <ul>
                {professions.map((role) => (
                  <li key={role.slug}>
                    <Link href={`/salaries/${role.slug}`} prefetch={false}>
                      {text(role.label)}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
