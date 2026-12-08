import { cities } from './cities';
/* Approximate centres of the cities offered as filter options. Used to pick the closest option
   to a device position, and to check that a source's map pin lies near its vacancy's city;
   nothing here is precise enough to place anything. */
const centres: Record<(typeof cities)[number], [number, number]> = {
  თბილისი: [41.7151, 44.8271],
  ბათუმი: [41.6168, 41.6367],
  ქუთაისი: [42.2679, 42.718],
  რუსთავი: [41.5495, 44.9932],
  გორი: [41.9842, 44.1158],
  ზუგდიდი: [42.5088, 41.8709],
  ფოთი: [42.1462, 41.6719],
  თელავი: [41.9198, 45.4731],
  კასპი: [41.9254, 44.4189],
  მცხეთა: [41.8454, 44.7196],
  ახალციხე: [41.6392, 42.9826],
  ბორჯომი: [41.8404, 43.3894],
  ოზურგეთი: [41.9244, 42.0066],
  მარნეული: [41.4759, 44.8096],
  გუდაური: [42.4775, 44.4797],
  ბოლნისი: [41.4479, 44.5389],
  გურჯაანი: [41.7429, 45.8003],
  ხაშური: [41.9945, 43.5991],
  ყვარელი: [41.9505, 45.8125],
  ზესტაფონი: [42.11, 43.0525],
  ბაკურიანი: [41.75, 43.53],
  დუშეთი: [42.0846, 44.6966],
  ყაზბეგი: [42.6566, 44.6433],
  სენაკი: [42.2704, 42.0675],
  ქობულეთი: [41.8214, 41.7792],
  გარდაბანი: [41.4603, 45.0919],
  ამბროლაური: [42.5208, 43.1497],
  ხონი: [42.3225, 42.4236],
  მესტია: [43.0458, 42.728],
  თერჯოლა: [42.195, 42.97],
  საგარეჯო: [41.7333, 45.3333],
  ლაგოდეხი: [41.8269, 46.2767],
  სამტრედია: [42.1537, 42.3517],
  ხელვაჩაური: [41.5856, 41.669],
  ახალქალაქი: [41.4053, 43.4862],
  საჩხერე: [42.3453, 43.4189],
  მარტვილი: [42.4143, 42.3785],
  წყალტუბო: [42.3264, 42.5978],
  ხარაგაული: [42.0214, 43.1983],
};
/** A listed city's approximate centre as [lat, lng], or undefined for any other place. */
export function cityCentre(city: string): [number, number] | undefined {
  return Object.hasOwn(centres, city)
    ? (centres as Record<string, [number, number]>)[city]
    : undefined;
}
const earthKm = 6371;
const rad = (deg: number) => (deg * Math.PI) / 180;
export function distanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
) {
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthKm * Math.asin(Math.sqrt(a));
}
/** The listed city closest to a position and how far it is; always answers, even far away. */
export function nearestCity(lat: number, lng: number) {
  let best = { city: cities[0] as string, km: Infinity };
  for (const city of cities) {
    const [clat, clng] = centres[city];
    const km = distanceKm(lat, lng, clat, clng);
    if (km < best.km) best = { city, km };
  }
  return best;
}
