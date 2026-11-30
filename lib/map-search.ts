import type { MapVacancy } from './server/job-map';
import { distanceMeters } from './geo';
import { textSearch } from './search-text';

export type NearbyPoint = { lat: number; lon: number };

/** Filter individual workplaces too: a matching branch must not expose unrelated pins. */
export function filterMapVacancies(
  list: MapVacancy[],
  options: {
    query: string;
    area: string;
    category: string;
    paid: boolean;
    near?: NearbyPoint | null;
    radius?: number;
  },
) {
  const matchesRole = textSearch(options.query);
  const matchesArea = textSearch(options.area);
  return list.flatMap((v) => {
    if (
      (options.category && v.category !== options.category) ||
      (options.paid && !v.salary)
    )
      return [];
    /* One box finds a role, a company, a district or any mix of them ("მზარეული ვაკე"): every
       word must appear in the vacancy or in this one workplace's address. */
    const places = v.places.filter(([lat, lon, label]) => {
      const place = `${label} ${v.placeDistricts?.[label] || ''}`;
      return (
        matchesRole(`${v.title} ${v.company} ${place}`) &&
        matchesArea(place) &&
        (!options.near ||
          distanceMeters(options.near.lat, options.near.lon, lat, lon) <=
            (options.radius ?? 1000))
      );
    });
    return places.length ? [{ ...v, places }] : [];
  });
}
