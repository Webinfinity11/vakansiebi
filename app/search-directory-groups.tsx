'use client';
import { useUi } from '@/app/ui-language';
import {
  landingLinks,
  popularLandingLinks,
  relatedLandings,
  type Landing,
} from '@/lib/seo-landing';
import { Search } from 'lucide-react';
import { Suspense } from 'react';
import { LocalText } from './local-text';
import { DirectoryLinks, useSearchDirectory } from './search-directory-context';

/** Beside the text of a list: the lists next to it and the popular pairs. */
export function RelatedSearches({ landing }: { landing: Landing }) {
  return (
    <Suspense fallback={null}>
      <RelatedGroups landing={landing} />
    </Suspense>
  );
}

function RelatedGroups({ landing }: { landing: Landing }) {
  const { ui } = useUi();
  const rows = useSearchDirectory();
  const related = relatedLandings(landing, rows);
  const shown = new Set(related.map(({ path }) => path));
  // Pairs such as a field in a city belong beside a list like them, not on every page.
  const popular = popularLandingLinks(rows).filter(
    ({ path }) => !shown.has(path) && path !== landing.path,
  );
  if (!related.length && !popular.length) return null;
  return (
    <div className="search-directory-browse search-directory-groups">
      {related.length > 0 && (
        <section className="search-directory-group">
          <h3>{ui('მსგავსი ძიებები')}</h3>
          <DirectoryLinks links={related} />
        </section>
      )}
      {popular.length > 0 && (
        <section className="search-directory-group">
          <h3>{ui('პოპულარული ძიებები')}</h3>
          <DirectoryLinks links={popular} />
        </section>
      )}
    </div>
  );
}

/** Every list by field, city, condition and profession: one closed line in the footer. Native
    details keep the links in the page's HTML, where a crawler follows them. */
export function FooterDirectory() {
  return (
    <details className="jx-footer-help jx-footer-directory">
      <summary>
        <Search size={16} aria-hidden="true" />
        <LocalText
          ka="ყველა სფერო, ქალაქი და პროფესია"
          en="All fields, cities and professions"
        />
      </summary>
      <div className="search-directory-groups">
        <Suspense fallback={null}>
          <DirectoryGroups />
        </Suspense>
      </div>
    </details>
  );
}

// September 2026 GSC clicks and Georgia Keyword Planner measurements.
// Priority is editorial: ranges for transliterations are not Georgian volumes.
const measuredPriority = [
  '/?city=tbilisi',
  '/?city=batumi',
  '/?city=kutaisi',
  '/?salaryPeriod=day',
  '/?remote=true',
  '/?employment=part-time',
  '/?q=molare',
];
const priority = (path: string) => {
  const index = measuredPriority.indexOf(path);
  return index < 0 ? measuredPriority.length : index;
};

function DirectoryGroups() {
  const { ui } = useUi();
  const links = landingLinks(useSearchDirectory());
  const groups = [
    { title: 'სფერო', key: 'category' },
    { title: 'ქალაქი', key: 'city' },
    { title: 'სამუშაო პირობები', key: 'conditions' },
    { title: 'პროფესია', key: 'q' },
  ].map((group) => ({
    ...group,
    links: links
      .filter(({ path }) => {
        const params = new URLSearchParams(path.split('?')[1]);
        return group.key === 'conditions'
          ? !['category', 'city', 'q'].some((key) => params.has(key))
          : params.has(group.key);
      })
      .sort((a, b) => priority(a.path) - priority(b.path)),
  }));
  return groups
    .filter((group) => group.links.length > 0)
    .map(({ title, key, links: groupLinks }) => (
      <section key={key} className="search-directory-group">
        <h3>{ui(title)}</h3>
        <DirectoryLinks
          links={groupLinks}
          limit={groupLinks.length}
          short={key !== 'conditions'}
        />
      </section>
    ));
}
