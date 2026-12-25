/* What the admin's first page works out before drawing: one row per hour or day from two
   reports, and how a number stands against the stretch of time before it. Kept apart from the
   screen so it can be checked without one. */
export type HomeUnit = 'hour' | 'day';
export type HomePoint = {
  bucket: string;
  /** Vacancy pages opened. */
  view: number;
  /** A call, an e-mail or the employer's own application page pressed. */
  contact: number;
  /** New vacancies the scrapers brought. */
  imported: number;
  /** Vacancies employers sent themselves. */
  submissions: number;
  /** Paid invoices, in lari. */
  revenue: number;
};
type Own = Pick<HomePoint, 'bucket' | 'imported' | 'submissions' | 'revenue'>;
type Activity = {
  bucket: string;
  view: number;
  call: number;
  mail: number;
  apply: number;
};

/** The admin's own counts lead: they arrive first and name the buckets. Activity joins by
    bucket; a bucket it lacks reads as zero rather than shifting the curve. */
export function mergeSeries(
  own: Own[],
  activity: Activity[] = [],
): HomePoint[] {
  const byBucket = new Map(activity.map((point) => [point.bucket, point]));
  return own.map((point) => {
    const seen = byBucket.get(point.bucket);
    return {
      ...point,
      view: seen?.view ?? 0,
      contact: seen ? seen.call + seen.mail + seen.apply : 0,
    };
  });
}

const whole = new Intl.NumberFormat('ka-GE');
export type Change = { text: string; direction: 'up' | 'down' | 'same' };
/** Against the stretch before. A zero baseline has no percentage, so the difference is shown;
    neither direction is good or bad on its own, so none is coloured. */
export function changeOf(now: number, before: number, unit = ''): Change {
  const difference = now - before;
  if (!difference) return { text: 'უცვლელია', direction: 'same' };
  const direction = difference > 0 ? 'up' : 'down';
  if (!before)
    return {
      text: `${whole.format(Math.abs(difference))}${unit && ` ${unit}`}`,
      direction,
    };
  const percent = Math.abs((difference / before) * 100);
  return {
    text: `${percent < 1 ? '<1' : whole.format(Math.round(percent))}%`,
    direction,
  };
}

/** The plotted top: the highest count rounded up to something a person reads, and no
    further, so a curve that peaks at 57 is drawn against 60 and not 100. */
export function ceiling(highest: number) {
  if (highest <= 4) return 4;
  const size = Math.pow(10, Math.floor(Math.log10(highest)));
  for (const step of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10])
    if (highest <= size * step) return size * step;
  return size * 10;
}

const months = 'იან,თებ,მარ,აპრ,მაი,ივნ,ივლ,აგვ,სექ,ოქტ,ნოე,დეკ'.split(',');
/** A bucket as a person reads it: an hour inside a day, a date across days. */
export function bucketLabel(bucket: string, unit: HomeUnit) {
  const [date, time = ''] = bucket.split('T');
  const [, month, day] = date.split('-');
  return unit === 'hour' ? time : `${Number(day)} ${months[Number(month) - 1]}`;
}
/** The window in words: "25 დეკ, 00:00 — 14:05" or "19 დეკ — 25 დეკ, 14:05-მდე". */
export function rangeLabel(from: string, to: string, unit: HomeUnit) {
  const hour = (bucket: string) => bucket.split('T')[1];
  return unit === 'hour'
    ? `${bucketLabel(from, 'day')}, ${hour(from)} — ${hour(to)}`
    : `${bucketLabel(from, 'day')} — ${bucketLabel(to, 'day')}, ${hour(to)}-მდე`;
}
