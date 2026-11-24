import type { ReactNode } from "react";

// Charts drawn as SVG in the page. Nothing is loaded from elsewhere and no
// element has an inline style (the Content-Security-Policy refuses both):
// colours come from the stylesheet's tokens, through class names. Every chart
// says in words what it shows (its title and summary, which is also what
// assistive technology reads), and gives its figures as a table.

export type SeriesTone =
  | "qualifying"
  | "qualified"
  | "suspended"
  | "rejected"
  | "retired"
  | "created"
  | `type-${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`;

export interface Series {
  readonly label: string;
  readonly tone: SeriesTone;
  /** One value for each point of the horizontal axis. */
  readonly values: readonly number[];
}

const WIDTH = 640;
const HEIGHT = 240;
const LEFT = 60;
const RIGHT = 16;
const TOP = 14;
const BOTTOM = 30;
const PLOT_WIDTH = WIDTH - LEFT - RIGHT;
const PLOT_HEIGHT = HEIGHT - TOP - BOTTOM;

interface Scale {
  /** Where a value is drawn, from the top of the canvas. */
  readonly y: (value: number) => number;
  /** The values that get a line and a label. */
  readonly ticks: readonly number[];
}

/**
 * A step of 1, 2 or 5 times a power of ten that cuts `span` into about
 * `count` parts, and never finer than `resolution`. With a resolution that is
 * a power of ten (what the axis's formatter can show), every tick is a value
 * its label names exactly, and no two labels are the same.
 */
function niceStep(span: number, count: number, resolution = 0): number {
  const raw = span / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalised = raw / magnitude;
  const nice = normalised <= 1 ? 1 : normalised <= 2 ? 2 : normalised <= 5 ? 5 : 10;
  return Math.max(nice * magnitude, resolution);
}

function linearScale(values: readonly number[], resolution: number): Scale {
  let low = Math.min(0, ...values);
  let high = Math.max(0, ...values);
  if (high === low) {
    high = low + Math.max(resolution, 1);
  }
  const step = niceStep(high - low, 4, resolution);
  low = Math.floor(low / step) * step;
  high = Math.ceil(high / step) * step;
  const ticks: number[] = [];
  for (let tick = low; tick <= high + step / 2; tick += step) {
    ticks.push(Number(tick.toPrecision(12)));
  }
  return {
    y: (value) => TOP + PLOT_HEIGHT - ((value - low) / (high - low)) * PLOT_HEIGHT,
    ticks,
  };
}

/** A scale in powers of ten. Values at or below zero are drawn at its foot. */
function logScale(values: readonly number[]): Scale {
  const positive = values.filter((value) => value > 0);
  const low = Math.floor(Math.log10(Math.min(...positive, 1)));
  const high = Math.max(low + 1, Math.ceil(Math.log10(Math.max(...positive, 1))));
  const ticks: number[] = [];
  for (let exponent = low; exponent <= high; exponent += 1) {
    ticks.push(10 ** exponent);
  }
  return {
    y: (value) => {
      const exponent = value > 0 ? Math.log10(value) : low;
      return TOP + PLOT_HEIGHT - ((Math.max(exponent, low) - low) / (high - low)) * PLOT_HEIGHT;
    },
    ticks,
  };
}

/** Where each point of a numeric horizontal axis is drawn. */
function numericX(points: readonly number[]): { x: (value: number) => number; ticks: number[] } {
  const first = points[0] ?? 0;
  const last = points.at(-1) ?? first + 1;
  const span = last === first ? 1 : last - first;
  // Days are whole: the step is never shorter than one.
  const step = niceStep(span, 6, 1);
  const ticks: number[] = [];
  for (let tick = Math.ceil(first / step) * step; tick <= last; tick += step) {
    ticks.push(tick);
  }
  return { x: (value) => LEFT + ((value - first) / span) * PLOT_WIDTH, ticks };
}

function Legend({ series }: { readonly series: readonly Series[] }) {
  return (
    <ul className="chart__legend">
      {series.map((entry) => (
        <li key={entry.label}>
          <span className={`swatch chart-tone--${entry.tone}`} aria-hidden="true" />
          {entry.label}
        </li>
      ))}
    </ul>
  );
}

/** The chart's figures as a table, folded away until asked for. */
function Figures({
  title,
  heading,
  rows,
  series,
  format,
}: {
  /** The chart's title: it names the table, and tells the disclosures of a page apart. */
  readonly title: string;
  readonly heading: string;
  readonly rows: readonly string[];
  readonly series: readonly Series[];
  readonly format: (value: number) => string;
}) {
  return (
    <details className="chart__figures">
      <summary>
        Figures<span className="visually-hidden">: {title}</span>
      </summary>
      <div className="table-scroll">
        <table className="data-table">
          <caption className="visually-hidden">Figures: {title}</caption>
          <thead>
            <tr>
              <th scope="col">{heading}</th>
              {series.map((entry) => (
                <th scope="col" className="number" key={entry.label}>
                  {entry.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={row}>
                <th scope="row">{row}</th>
                {series.map((entry) => (
                  <td className="number" key={entry.label}>
                    {format(entry.values[index] ?? 0)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

interface ChartText {
  /** What the chart shows, as its caption. */
  readonly title: string;
  /** What it says, in one sentence: read out in place of the drawing. */
  readonly summary: string;
  /** What the vertical axis measures. */
  readonly yTitle: string;
  /** What the horizontal axis measures. */
  readonly xTitle: string;
}

function ChartFrame({
  text,
  series,
  figures,
  children,
}: {
  readonly text: ChartText;
  readonly series: readonly Series[];
  readonly figures: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <figure className="chart">
      <figcaption className="chart__title">{text.title}</figcaption>
      <p className="chart__axes">
        Vertical: {text.yTitle}. Horizontal: {text.xTitle}.
      </p>
      <div className="chart__canvas">
        <svg
          viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
          role="img"
          aria-label={text.summary}
        >
          {children}
        </svg>
      </div>
      <Legend series={series} />
      {figures}
    </figure>
  );
}

/** The lines and labels of the vertical axis. Labels are drawn last (`YLabels`), over everything. */
function YGrid({ scale }: { readonly scale: Scale }) {
  return (
    <g>
      {scale.ticks.map((tick) => (
        <line
          key={tick}
          className="chart__grid"
          x1={LEFT}
          x2={WIDTH - RIGHT}
          y1={scale.y(tick)}
          y2={scale.y(tick)}
        />
      ))}
    </g>
  );
}

function YLabels({
  scale,
  format,
}: {
  readonly scale: Scale;
  readonly format: (value: number) => string;
}) {
  return (
    <g>
      {scale.ticks.map((tick) => (
        <text
          key={tick}
          className="chart__tick"
          x={LEFT - 8}
          y={scale.y(tick) + 4}
          textAnchor="end"
        >
          {format(tick)}
        </text>
      ))}
    </g>
  );
}

function XLabels({
  ticks,
  x,
  format,
}: {
  readonly ticks: readonly number[];
  readonly x: (value: number) => number;
  readonly format: (value: number) => string;
}) {
  return (
    <g>
      {ticks.map((tick) => (
        <text key={tick} className="chart__tick" x={x(tick)} y={HEIGHT - 10} textAnchor="middle">
          {format(tick)}
        </text>
      ))}
    </g>
  );
}

/** Lines over a numeric axis, such as an agent's record over time. */
export function LineChart({
  text,
  points,
  series,
  formatX,
  formatY,
  log = false,
  reference,
  resolution = 0,
}: {
  readonly text: ChartText;
  readonly points: readonly number[];
  readonly series: readonly Series[];
  readonly formatX: (value: number) => string;
  readonly formatY: (value: number) => string;
  /** Draws the vertical axis in powers of ten. */
  readonly log?: boolean;
  /** A level to mark across the chart, such as the gate's threshold. */
  readonly reference?: { readonly value: number; readonly label: string };
  /** The finest step `formatY` can show (a linear axis's ticks are never finer). */
  readonly resolution?: number;
}) {
  const values = [
    ...series.flatMap((entry) => entry.values),
    ...(reference ? [reference.value] : []),
  ];
  const scale = log ? logScale(values) : linearScale(values, resolution);
  const horizontal = numericX(points);
  return (
    <ChartFrame
      text={text}
      series={series}
      figures={
        <Figures
          title={text.title}
          heading={text.xTitle}
          rows={points.map(formatX)}
          series={series}
          format={formatY}
        />
      }
    >
      <YGrid scale={scale} />
      {series.map((entry) => (
        <polyline
          key={entry.label}
          className={`chart__line chart-tone--${entry.tone}`}
          points={entry.values
            .map(
              (value, index) =>
                `${String(horizontal.x(points[index] ?? 0))},${String(scale.y(value))}`,
            )
            .join(" ")}
        />
      ))}
      {reference === undefined ? null : (
        <>
          <line
            className="chart__reference"
            x1={LEFT}
            x2={WIDTH - RIGHT}
            y1={scale.y(reference.value)}
            y2={scale.y(reference.value)}
          />
          <text
            className="chart__reference-label"
            x={WIDTH - RIGHT - 4}
            y={scale.y(reference.value) - 6}
            textAnchor="end"
          >
            {reference.label}
          </text>
        </>
      )}
      <YLabels scale={scale} format={formatY} />
      <XLabels ticks={horizontal.ticks} x={horizontal.x} format={formatX} />
    </ChartFrame>
  );
}

/** Areas stacked over a numeric axis: parts of a whole over time. */
export function StackedAreaChart({
  text,
  points,
  series,
  formatX,
  formatY,
  resolution,
}: {
  readonly text: ChartText;
  readonly points: readonly number[];
  readonly series: readonly Series[];
  readonly formatX: (value: number) => string;
  readonly formatY: (value: number) => string;
  /** The finest step `formatY` can show (the ticks are never finer). */
  readonly resolution: number;
}) {
  const totals = points.map((_point, index) =>
    series.reduce((sum, entry) => sum + (entry.values[index] ?? 0), 0),
  );
  const scale = linearScale(totals, resolution);
  const horizontal = numericX(points);
  const below = points.map(() => 0);
  const areas = series.map((entry) => {
    const bottom = [...below];
    const topEdge = bottom.map((value, index) => value + (entry.values[index] ?? 0));
    topEdge.forEach((value, index) => {
      below[index] = value;
    });
    const upper = topEdge.map(
      (value, index) => `${String(horizontal.x(points[index] ?? 0))},${String(scale.y(value))}`,
    );
    const lower = bottom
      .map(
        (value, index) => `${String(horizontal.x(points[index] ?? 0))},${String(scale.y(value))}`,
      )
      .reverse();
    return { entry, outline: [...upper, ...lower].join(" ") };
  });
  return (
    <ChartFrame
      text={text}
      series={series}
      figures={
        <Figures
          title={text.title}
          heading={text.xTitle}
          rows={points.map(formatX)}
          series={series}
          format={formatY}
        />
      }
    >
      <YGrid scale={scale} />
      {areas.map(({ entry, outline }) => (
        <polygon
          key={entry.label}
          className={`chart__area chart-tone--${entry.tone}`}
          points={outline}
        />
      ))}
      <YLabels scale={scale} format={formatY} />
      <XLabels ticks={horizontal.ticks} x={horizontal.x} format={formatX} />
    </ChartFrame>
  );
}

/** Bars for named categories, side by side or stacked. */
export function BarChart({
  text,
  categories,
  series,
  formatY,
  resolution,
  stacked = false,
}: {
  readonly text: ChartText;
  readonly categories: readonly string[];
  readonly series: readonly Series[];
  readonly formatY: (value: number) => string;
  /** The finest step `formatY` can show (the ticks are never finer). */
  readonly resolution: number;
  readonly stacked?: boolean;
}) {
  const heights = stacked
    ? categories.map((_category, index) =>
        series.reduce((sum, entry) => sum + (entry.values[index] ?? 0), 0),
      )
    : series.flatMap((entry) => entry.values);
  const scale = linearScale(heights, resolution);
  const band = PLOT_WIDTH / Math.max(categories.length, 1);
  const inner = band * 0.72;
  const barWidth = stacked ? inner : inner / Math.max(series.length, 1);
  const bars = categories.flatMap((category, index) => {
    const start = LEFT + index * band + (band - inner) / 2;
    let base = 0;
    return series.map((entry, position) => {
      const value = entry.values[index] ?? 0;
      const from = stacked ? base : 0;
      base += value;
      const top = scale.y(from + value);
      return (
        <rect
          key={`${category}-${entry.label}`}
          className={`chart__bar chart-tone--${entry.tone}`}
          x={stacked ? start : start + position * barWidth}
          y={top}
          width={Math.max(barWidth - 1, 1)}
          height={Math.max(scale.y(from) - top, 0)}
        />
      );
    });
  });
  return (
    <ChartFrame
      text={text}
      series={series}
      figures={
        <Figures
          title={text.title}
          heading={text.xTitle}
          rows={categories}
          series={series}
          format={formatY}
        />
      }
    >
      <YGrid scale={scale} />
      {bars}
      <YLabels scale={scale} format={formatY} />
      <g>
        {categories.map((category, index) => (
          <text
            key={category}
            className="chart__tick"
            x={LEFT + index * band + band / 2}
            y={HEIGHT - 10}
            textAnchor="middle"
          >
            {category}
          </text>
        ))}
      </g>
    </ChartFrame>
  );
}
