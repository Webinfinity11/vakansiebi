import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { LocalText } from '../local-text';
import { CategoryIcon } from '@/components/category-icon';
import { translateUi } from '@/lib/ui-language';
import type { SalaryRole } from '@/lib/salary-pages';

/* Every salary page with stated pay, as plain links. The explorer above shows only a
   dozen rows until it is expanded; this list lets readers and crawlers reach each page. */
export function SalaryDirectory({ roles }: { roles: SalaryRole[] }) {
  const withPay = roles.filter((role) => role.month || role.day);
  const listed = withPay.filter((role) => role.kind !== 'legacy');
  // Single-word roles ("მზარეული", "ბარისტა") have pages of their own outside the categories.
  const common = withPay
    .filter((role) => role.kind === 'legacy')
    .sort((a, b) => b.total - a.total);
  const groups = listed
    .filter((role) => role.kind === 'category')
    .map((category) => ({
      category,
      professions: listed
        .filter(
          (role) => role.kind === 'profession' && role.group === category.group,
        )
        .sort((a, b) => b.total - a.total),
    }))
    .sort((a, b) => b.professions.length - a.professions.length);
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
        <div className="salary-directory-common">
          <h3>
            <LocalText ka="ხშირი პროფესიები" en="Common jobs" />
          </h3>
          <ul>
            {common.map((role) => (
              <li key={role.slug}>
                <Link
                  href={`/salaries/${role.slug}`}
                  prefetch={false}
                  className="ds-chip"
                >
                  {text(role.label)}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="salary-directory-groups">
        {groups.map(({ category, professions }) => (
          <div key={category.slug} className="salary-directory-card">
            <Link
              href={`/salaries/${category.slug}`}
              prefetch={false}
              className="salary-directory-category"
            >
              <span className="salary-role-icon" aria-hidden="true">
                <CategoryIcon category={category.group} size={18} />
              </span>
              <strong>{text(category.label)}</strong>
              <ChevronRight size={16} aria-hidden="true" />
            </Link>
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
