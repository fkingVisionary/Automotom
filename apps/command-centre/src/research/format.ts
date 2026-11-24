// Numbers on the research pages, in the browser's own locale.

const COUNT = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const RETURN = new Intl.NumberFormat(undefined, {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
});
const SHARE = new Intl.NumberFormat(undefined, {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const SHARPE = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: "exceptZero",
});
const EVIDENCE = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 4 });

/** The finest step `formatCount` shows: a chart's count axis is never finer. */
export const COUNT_RESOLUTION = 1;

/** The finest step `formatReturn` shows (0.1%): a chart's return axis is never finer. */
export const RETURN_RESOLUTION = 0.001;

/** A number of agents, events or days, such as "1,234". */
export function formatCount(value: number): string {
  return COUNT.format(value);
}

/** A number with its noun, singular for one: "1 agent", "2 agents". */
export function formatCountOf(value: number, one: string, many: string): string {
  return `${formatCount(value)} ${value === 1 ? one : many}`;
}

/** A return given as a fraction, such as "+12.3%". */
export function formatReturn(value: number): string {
  return RETURN.format(value);
}

/** A share given as a fraction, such as "40.2%". */
export function formatShare(value: number): string {
  return SHARE.format(value);
}

/** A Sharpe ratio, such as "+0.81". */
export function formatSharpe(value: number): string {
  return SHARPE.format(value);
}

/** An e-value, to four significant digits, such as "2,094" or "0.001". */
export function formatEvidence(value: number): string {
  return EVIDENCE.format(value);
}

/** A simulated trading day, such as "Day 540". */
export function formatDay(day: number): string {
  return `Day ${COUNT.format(day)}`;
}

const SUPERSCRIPTS = "⁰¹²³⁴⁵⁶⁷⁸⁹";

/** A power of ten, such as "10³" or "10⁻²". */
export function formatPowerOfTen(exponent: number): string {
  const digits = Array.from(
    String(Math.abs(exponent)),
    (digit) => SUPERSCRIPTS[Number(digit)] ?? "",
  ).join("");
  return `10${exponent < 0 ? "⁻" : ""}${digits}`;
}
