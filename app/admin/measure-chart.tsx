'use client';
import './measure-chart.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ceiling } from '@/lib/admin-home';

const whole = new Intl.NumberFormat('ka-GE');

/** One thing counted over time. Its colour number is its own on every admin page: it is drawn
    in that colour wherever it appears, so a curve is recognised without reading its name. */
export type ChartMeasure<K extends string> = {
  key: K;
  name: string;
  color: number;
};
export type ChartPoint<K extends string> = { bucket: string } & Record<
  K,
  number
>;

/* The chosen curves, each in its measure's colour, drawn at the width shown so the labels keep
   their size on a phone and a wide screen alike. One curve is read against its own axis.
   Several have different sizes (views in hundreds, lari in tens), so each is drawn against its
   own highest point and the axis gives way to the readout, which names every curve's value at
   the hour or day under the pointer. The same numbers are in a table for a screen reader. */
export function MeasureChart<K extends string>({
  points,
  shown,
  label,
  format,
  partial = true,
  wide = 6,
  from = '',
}: {
  points: ChartPoint<K>[];
  shown: ChartMeasure<K>[];
  /** A bucket as a person reads it: an hour, a date. */
  label: (bucket: string) => string;
  format: (key: K, value: number) => string;
  /** The last point is still being counted, so its fall is drawn as unfinished. */
  partial?: boolean;
  /** How many time labels a wide chart carries. */
  wide?: number;
  /** Follows the time in the readout, for a bucket that names its start. */
  from?: string;
}) {
  const [at, setAt] = useState<number | null>(null);
  const holder = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(760);
  useEffect(() => {
    const node = holder.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry.contentRect.width);
      if (next > 0) setWidth(next);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const single = shown.length === 1;
  const box = {
    width,
    height: width < 480 ? 190 : 250,
    top: 14,
    right: 10,
    bottom: 28,
    left: single ? 46 : 10,
  };
  const plot = {
    width: box.width - box.left - box.right,
    height: box.height - box.top - box.bottom,
  };
  const tops = useMemo(
    () =>
      Object.fromEntries(
        shown.map((m) => [
          m.key,
          ceiling(Math.max(1, ...points.map((p) => p[m.key]))),
        ]),
      ) as Record<K, number>,
    [points, shown],
  );
  const busy = shown.filter((m) => points.some((p) => p[m.key] > 0));
  const x = (index: number) =>
    box.left +
    (points.length < 2
      ? plot.width / 2
      : (index / (points.length - 1)) * plot.width);
  const y = (key: K, value: number) =>
    box.top + plot.height - (value / tops[key]) * plot.height;
  const level = (share: number) => box.top + plot.height * (1 - share);
  const paths = shown.map((m) => {
    const mark = (index: number) =>
      `${x(index).toFixed(1)},${y(m.key, points[index][m.key]).toFixed(1)}`;
    const line = points.map((_, i) => `${i ? 'L' : 'M'}${mark(i)}`).join(' ');
    /* The last point is still being counted, so its fall is drawn as unfinished. */
    const open = partial && points.length > 1;
    return {
      measure: m,
      settled: open ? line.slice(0, line.lastIndexOf(' L')) : line,
      last: open
        ? `M${mark(points.length - 2)} L${mark(points.length - 1)}`
        : '',
      area: `${line} L${x(points.length - 1).toFixed(1)},${level(0).toFixed(1)} L${x(0).toFixed(1)},${level(0).toFixed(1)} Z`,
    };
  });
  const wanted = width < 480 ? 3 : wide;
  const ticks = [
    ...new Set(
      Array.from({ length: wanted }, (_, i) =>
        Math.round((i / (wanted - 1)) * (points.length - 1)),
      ),
    ),
  ].filter((index) => index >= 0);
  const hovered = at === null ? null : points[at];
  return (
    <div className="home-chart" ref={holder}>
      {!busy.length || !points.length ? (
        <p className="home-chart-empty">
          {single
            ? `ამ პერიოდში „${shown[0].name}“ არ დაფიქსირებულა.`
            : 'ამ პერიოდში არჩეული მაჩვენებლები არ დაფიქსირებულა.'}
        </p>
      ) : (
        <div className="home-plot">
          <svg
            viewBox={`0 0 ${box.width} ${box.height}`}
            width={box.width}
            height={box.height}
            aria-hidden="true"
            onPointerLeave={() => setAt(null)}
            onPointerMove={(event) => {
              const bounds = event.currentTarget.getBoundingClientRect();
              const inside =
                ((event.clientX - bounds.left) / bounds.width) * box.width;
              const step =
                points.length < 2
                  ? plot.width
                  : plot.width / (points.length - 1);
              setAt(
                Math.max(
                  0,
                  Math.min(
                    points.length - 1,
                    Math.round((inside - box.left) / step),
                  ),
                ),
              );
            }}
          >
            {[0, 0.5, 1].map((share) => (
              <g key={share}>
                <line
                  className="home-grid"
                  x1={box.left}
                  x2={box.width - box.right}
                  y1={level(share)}
                  y2={level(share)}
                />
                {single && (
                  <text x={box.left - 8} y={level(share) + 4} textAnchor="end">
                    {whole.format(tops[shown[0].key] * share)}
                  </text>
                )}
              </g>
            ))}
            {ticks.map((index) => (
              <text
                key={index}
                x={x(index)}
                y={box.height - 7}
                textAnchor={
                  index === 0
                    ? 'start'
                    : index === points.length - 1
                      ? 'end'
                      : 'middle'
                }
              >
                {label(points[index].bucket)}
              </text>
            ))}
            {/* Keyed by what it draws, so a curve switched on or a new period is drawn in. */}
            {paths.map(({ measure, settled, last, area }) => (
              <g
                key={`${measure.key}-${points.length}-${points[0].bucket}-${single}`}
                data-color={measure.color}
              >
                {single && <path className="home-area" d={area} />}
                <path className="home-line" pathLength={1} d={settled} />
                {last && (
                  <path className="home-line home-line--open" d={last} />
                )}
              </g>
            ))}
            {hovered && (
              <>
                <line
                  className="home-guide"
                  x1={x(at!)}
                  x2={x(at!)}
                  y1={box.top}
                  y2={box.top + plot.height}
                />
                {shown.map((m) => (
                  <circle
                    key={m.key}
                    className="home-dot"
                    data-color={m.color}
                    cx={x(at!)}
                    cy={y(m.key, hovered[m.key])}
                    r="5"
                  />
                ))}
              </>
            )}
          </svg>
          {hovered && (
            /* Beside the crosshair, on the side with more room, so it never covers the points
               it describes; the gap before it gives way first, so on a phone the box stops
               at the edge of the chart and is never cut. */
            <div
              className="home-readout-row"
              data-side={x(at!) > box.width / 2 ? 'left' : 'right'}
              style={{
                ['--gap' as string]:
                  x(at!) > box.width / 2
                    ? `${(1 - x(at!) / box.width) * 100}%`
                    : `${(x(at!) / box.width) * 100}%`,
              }}
            >
              <i aria-hidden="true" />
              <div className="home-readout">
                <span>
                  {label(hovered.bucket)}
                  {from}
                  {partial && at === points.length - 1 && ' · ჯერ გრძელდება'}
                </span>
                {shown.map((m) => (
                  <p key={m.key} data-color={m.color}>
                    <i aria-hidden="true" />
                    <b>{format(m.key, hovered[m.key])}</b>
                    {m.name}
                  </p>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      {!single && busy.length > 0 && (
        <p className="home-scale">
          თითო ხაზი თავის მასშტაბზეა; ზუსტი ციფრი ჩანს გრაფიკზე გადატარებისას.
        </p>
      )}
      <table className="sr-only">
        <caption>არჩეული მაჩვენებლები პერიოდის მიხედვით</caption>
        <thead>
          <tr>
            <th scope="col">დრო</th>
            {shown.map((m) => (
              <th scope="col" key={m.key}>
                {m.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.bucket}>
              <th scope="row">{label(point.bucket)}</th>
              {shown.map((m) => (
                <td key={m.key}>{format(m.key, point[m.key])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
