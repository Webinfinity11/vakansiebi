'use client';
import { useUi } from '@/app/ui-language';
import {
  landingLinks,
  popularLandingLinks,
  relatedLandings,
  type Landing,
} from '@/lib/seo-landing';
import { Suspense } from 'react';
import { DirectoryLinks, useSearchDirectory } from './search-directory-context';

export function SearchDirectoryGroups({
  landing,
  front = false,
}: {
  landing?: Landing | null;
  /** The front page: its own text already links the working conditions. */
  front?: boolean;
}) {
  const { ui } = useUi();
  return (
    <div className="search-directory-browse">
      <h2>{ui('მოძებნე ვაკანსია')}</h2>
      <div className="search-directory-groups">
        <Suspense fallback={null}>
          <DirectoryGroups landing={landing} front={front} />
        </Suspense>
      </div>
    </div>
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

function DirectoryGroups({
  landing,
  front,
}: {
  landing?: Landing | null;
  front: boolean;
}) {
  const { ui } = useUi();
  const rows = useSearchDirectory();
  const links = landingLinks(rows);
  // The lists next to this one, as one more group rather than a block above.
  const related = landing ? relatedLandings(landing, rows) : [];
  const shown = new Set(related.map(({ path }) => path));
  // Pairs such as a field in a city belong beside a list like them, not on every page.
  const popular = landing
    ? popularLandingLinks(rows).filter(
        ({ path }) => !shown.has(path) && path !== landing.path,
      )
    : [];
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

  return (
    <>
      {related.length > 0 && (
        <section className="search-directory-group">
          <h3>{ui('მსგავსი ძიებები')}</h3>
          <DirectoryLinks links={related} />
        </section>
      )}
      {groups
        .filter(
          (group) =>
            group.links.length > 0 && !(front && group.key === 'conditions'),
        )
        .map(({ title, key, links: groupLinks }) => (
          <section key={key} className="search-directory-group">
            <h3>{ui(title)}</h3>
            <DirectoryLinks
              links={groupLinks}
              limit={key === 'category' ? 9 : key === 'conditions' ? 8 : 10}
              short={key !== 'conditions'}
            />
          </section>
        ))}
      {popular.length > 0 && (
        <section className="search-directory-group">
          <h3>{ui('პოპულარული ძიებები')}</h3>
          <DirectoryLinks links={popular} />
        </section>
      )}
    </>
  );
}
