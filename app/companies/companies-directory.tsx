'use client';
import { useUi } from '@/app/ui-language';
import Link from 'next/link';
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { MapPin, Search, X } from 'lucide-react';
import { CompanyLogo } from '../company-logo';
import { SharedImage } from '../shared-image';
import { companyVacancyTitle } from '@/lib/company-vacancy-title';
import { companyDisplayName } from '@/lib/company-display-name';
import type { DirectoryEmployer } from '@/lib/server/employers';

/* Quotes and legal forms are how names differ on paper, not what a reader types. */
const plain = (text: string) =>
  text
    .toLocaleLowerCase('ka')
    .replace(/["'«»„“”()]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const pageSize = 120;

/** Every company with a logo, and a name filter that runs in the browser: the whole list is
    already on the page, so narrowing it needs no request. */
export function CompaniesDirectory({
  companies,
  children,
}: {
  companies: readonly DirectoryEmployer[];
  /** The page heading, placed above the count line this list keeps true. */
  children: ReactNode;
}) {
  const { ui, locale } = useUi();
  const [query, setQuery] = useState('');
  // Nine hundred cards were a 1.4 MB page. The first batch is drawn; the rest
  // join on request, and a name search still covers every company.
  const [limit, setLimit] = useState(pageSize);
  const deferred = useDeferredValue(query);
  const names = useMemo(
    () => companies.map((c) => plain(companyDisplayName(c.name))),
    [companies],
  );
  const needle = plain(deferred);
  const matched = companies.filter(
    (_c, i) => !needle || names[i].includes(needle),
  );
  const shown = needle ? matched : matched.slice(0, limit);
  const hiddenCount = matched.length - shown.length;
  const vacancies = companies.reduce((sum, c) => sum + c.jobs, 0);
  const grid = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (
      !grid.current ||
      !('IntersectionObserver' in window) ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) {
            entry.target.classList.add('company-card-entered');
            observer.unobserve(entry.target);
          }
      },
      { threshold: 0.08 },
    );
    for (const card of grid.current.children) observer.observe(card);
    return () => observer.disconnect();
  }, [needle, companies, limit]);
  return (
    <>
      <header className="companies-head">
        {children}
        <p>
          {companies.length}
          {ui(' კომპანია · ')}
          {vacancies}
          {ui(' აქტიური ვაკანსია')}
        </p>
      </header>
      <div className="companies-tools">
        <label className="companies-search">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">{ui('კომპანიის ძებნა სახელით')}</span>
          <input
            className="ds-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={ui('მოძებნე კომპანია')}
            autoComplete="off"
            enterKeyHint="search"
          />
          {query && (
            <button
              type="button"
              className="ds-btn ds-btn--ghost ds-btn--icon ds-btn--sm companies-search-clear"
              aria-label={ui('ძებნის გასუფთავება')}
              onClick={() => setQuery('')}
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </label>
        <p className="companies-found" aria-live="polite">
          {needle ? ui('ნაპოვნია {0}', [shown.length]) : ''}
        </p>
      </div>
      <ul ref={grid} className="companies-grid" hidden={!shown.length}>
        {shown.map((company, index) => (
          <li key={company.slug} data-slug={company.slug}>
            <Link
              className="companies-card"
              href={`/companies/${encodeURIComponent(company.slug)}`}
              prefetch={false}
            >
              <SharedImage kind="company-logo" id={company.slug}>
                <CompanyLogo
                  large
                  company={company.name}
                  url={company.logoUrl}
                  defer={index >= 18}
                />
              </SharedImage>
              <span className="companies-card-body">
                <span
                  className="companies-card-name"
                  title={companyVacancyTitle(company.name, locale)}
                >
                  {companyVacancyTitle(company.name, locale)}
                </span>
                <span className="companies-card-jobs">
                  {company.jobs}
                  {ui(' აქტიური ვაკანსია')}
                </span>
                {company.cities.length > 0 && (
                  <span className="companies-card-cities">
                    <MapPin size={14} aria-hidden="true" />
                    <span>
                      {company.cities.map((city) => ui(city)).join(' · ')}
                    </span>
                  </span>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {hiddenCount > 0 && (
        <div className="companies-more">
          <button
            type="button"
            className="ds-btn ds-btn--secondary"
            onClick={() => setLimit((value) => value + pageSize)}
          >
            {ui('მეტის ჩვენება')}
          </button>
          <span>{ui('კიდევ {0} კომპანია', [hiddenCount])}</span>
        </div>
      )}
      {!shown.length && needle && (
        <div className="companies-empty companies-empty--filter ds-appear">
          <h2>
            „{query.trim()}
            {ui('“ ვერ მოიძებნა')}
          </h2>
          <p>
            {ui(
              'სიაში მხოლოდ ის კომპანიებია, რომლებსაც ახლა აქტიური ვაკანსია აქვთ.',
            )}
          </p>
          <button
            type="button"
            className="ds-btn ds-btn--secondary"
            onClick={() => setQuery('')}
          >
            {ui('ყველა კომპანიის ჩვენება')}
          </button>
        </div>
      )}
    </>
  );
}
