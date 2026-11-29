import {
  cellKey,
  type Cell,
  type Claim,
  type LotRow,
  type PremiumStatistics,
  type ThinStatistics,
} from "@ecosystem/contracts";

import { upperTail } from "./normal.js";
import { createRandom } from "./random.js";

// The statistics of hypothesis research (M5; docs/M5_SPECIFICATION.md,
// 5.1-5.3): Benjamini-Hochberg for the confirmatory batch and Holm for the
// forward family (5.1); the forward test's minimum count, design effect and
// one-sided test (5.2); the thin-competition contrast of a claim's cells
// against the rest of their countries and the single-bid price premium (5.3),
// each with buyer-clustered bootstrap bounds; the placebo permutation of 5.1;
// Brier skill against a naive predictor; and the scanner's shrunken ranking of
// cells (6). Each result is a function of its rows alone: no clock, no I/O,
// and randomness only from seeded rng-v1 streams (random.ts). Rows are
// clustered by buyer; a lot without a buyer is its own notice's cluster.

/** A procedure's row: something tested, with its one-sided p-value. */
interface Tested {
  readonly id: string;
  readonly pValue: number;
}

interface BootstrapOptions {
  /** The seed of the bootstrap's rng-v1 stream. */
  readonly seed: string;
  /** Resamples drawn. */
  readonly bootstrap: number;
}

/** One cell the scanner ranks. */
interface ScannedCell {
  cell: Cell;
  lots: number;
  singles: number;
  share: number;
  rest: number;
  shrunkenExcess: number;
  lower80: number;
}

// A LotRow's fields.
const PUBLICATION = 0;
const COUNTRY = 1;
const CPV = 2;
const PROCEDURE = 3;
const TENDERS = 4;
const RATIO = 5;
const BUYER = 6;
const WINNERS = 7;

function check(condition: boolean, message: string): void {
  if (!condition) {
    throw new RangeError(message);
  }
}

const isProbability = (value: number): boolean => value >= 0 && value <= 1;

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const sum = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0);

// ------------------------------------------------------- the normal quantile

// Wichura's algorithm AS 241 (PPND16), "The percentage points of the normal
// distribution", Applied Statistics 37 (1988): relative error about 1e-16.
// Coefficients from the lowest power up; the denominators' constant is 1.
const CENTRAL_NUMERATOR = [
  3.3871328727963665, 133.14166789178438, 1971.5909503065513, 13731.69376550946, 45921.95393154987,
  67265.7709270087, 33430.57558358813, 2509.0809287301227,
];
const CENTRAL_DENOMINATOR = [
  1, 42.31333070160091, 687.1870074920579, 5394.196021424751, 21213.794301586597, 39307.89580009271,
  28729.085735721943, 5226.495278852546,
];
const NEAR_NUMERATOR = [
  1.4234371107496835, 4.630337846156546, 5.769497221460691, 3.6478483247632045, 1.2704582524523684,
  0.2417807251774506, 0.022723844989269184, 0.0007745450142783414,
];
const NEAR_DENOMINATOR = [
  1, 2.053191626637759, 1.6763848301838038, 0.6897673349851, 0.14810397642748008,
  0.015198666563616457, 0.0005475938084995345, 1.0507500716444169e-9,
];
const FAR_NUMERATOR = [
  6.657904643501103, 5.463784911164114, 1.7848265399172913, 0.29656057182850487,
  0.026532189526576124, 0.0012426609473880784, 0.000027115555687434876, 2.0103343992922881e-7,
];
const FAR_DENOMINATOR = [
  1, 0.599832206555888, 0.1369298809227358, 0.014875361290850615, 0.0007868691311456133,
  0.000018463183175100548, 1.421511758316446e-7, 2.0442631033899397e-15,
];

/** A polynomial at x, by Horner's rule, from its coefficients lowest power first. */
function polynomial(coefficients: readonly number[], x: number): number {
  let value = 0;
  for (let index = coefficients.length - 1; index >= 0; index -= 1) {
    value = value * x + (coefficients[index] ?? 0);
  }
  return value;
}

/** The standard normal's quantile: the z with P(Z <= z) = p, for p in (0, 1) (AS 241). */
export function normalQuantile(p: number): number {
  check(p > 0 && p < 1, "A normal quantile's probability is strictly between 0 and 1.");
  const q = p - 0.5;
  if (Math.abs(q) <= 0.425) {
    const r = 0.180625 - q * q;
    return (q * polynomial(CENTRAL_NUMERATOR, r)) / polynomial(CENTRAL_DENOMINATOR, r);
  }
  const r = Math.sqrt(-Math.log(q < 0 ? p : 1 - p));
  const value =
    r <= 5
      ? polynomial(NEAR_NUMERATOR, r - 1.6) / polynomial(NEAR_DENOMINATOR, r - 1.6)
      : polynomial(FAR_NUMERATOR, r - 5) / polynomial(FAR_DENOMINATOR, r - 5);
  return q < 0 ? -value : value;
}

// ----------------------------------------------------------- multiplicity

/** The items in a procedure's order: by p-value, ties by id; each checked. */
function ordered(items: readonly Tested[], level: number): Tested[] {
  check(level > 0 && level <= 1, "A procedure's level is in (0, 1].");
  const ids = new Set<string>();
  for (const item of items) {
    check(isProbability(item.pValue), "A p-value is in [0, 1].");
    check(!ids.has(item.id), "Each item tested has its own id.");
    ids.add(item.id);
  }
  return [...items].sort((a, b) => a.pValue - b.pValue || compareText(a.id, b.id));
}

/**
 * Benjamini-Hochberg's step-up procedure at false discovery rate q, over all
 * the items (m = items.length): with p-values ascending (ties by id), the
 * largest k whose p(k) <= k q / m, and the first k rejected. Tied p-values
 * are rejected together. Returns the ids rejected (the discoveries).
 */
export function benjaminiHochberg(
  items: readonly { id: string; pValue: number }[],
  q: number,
): ReadonlySet<string> {
  const sorted = ordered(items, q);
  const m = sorted.length;
  let rejected = 0;
  sorted.forEach((item, index) => {
    if (item.pValue <= ((index + 1) * q) / m) {
      rejected = index + 1;
    }
  });
  return new Set(sorted.slice(0, rejected).map((item) => item.id));
}

/**
 * Holm's step-down procedure at family-wise level alpha: with p-values
 * ascending (ties by id), each p(i) is rejected while p(i) <= alpha /
 * (m - i + 1), and the first that is not stops it. Returns the ids rejected.
 */
export function holm(
  items: readonly { id: string; pValue: number }[],
  alpha: number,
): ReadonlySet<string> {
  const sorted = ordered(items, alpha);
  const m = sorted.length;
  const rejected = new Set<string>();
  for (const [index, item] of sorted.entries()) {
    if (item.pValue > alpha / (m - index)) {
      break;
    }
    rejected.add(item.id);
  }
  return rejected;
}

// ------------------------------------------------------------------ power

/**
 * The forward test's minimum eligible lots (5.2): DEFF * ((z(1 - alpha)
 * sqrt(p0 (1 - p0)) + z(power) sqrt(p1 (1 - p1))) / (p1 - p0))^2, rounded up,
 * and never below floorLots. Infinity when p1 <= p0: no count can show an
 * excess that is not predicted.
 */
export function minimumLots(input: {
  p0: number;
  p1: number;
  alpha: number;
  power: number;
  designEffect: number;
  floorLots: number;
}): number {
  const { p0, p1, alpha, power, designEffect, floorLots } = input;
  check(isProbability(p0) && isProbability(p1), "The shares p0 and p1 are in [0, 1].");
  check(alpha > 0 && alpha < 1, "The level is strictly between 0 and 1.");
  check(power > 0 && power < 1, "The power is strictly between 0 and 1.");
  check(Number.isFinite(designEffect) && designEffect >= 1, "A design effect is at least 1.");
  check(Number.isInteger(floorLots) && floorLots >= 0, "The floor is a whole number of lots.");
  if (p1 <= p0) {
    return Number.POSITIVE_INFINITY;
  }
  // z(1 - alpha) as -z(alpha): exact by symmetry, with no cancellation in 1 - alpha.
  const numerator =
    -normalQuantile(alpha) * Math.sqrt(p0 * (1 - p0)) +
    normalQuantile(power) * Math.sqrt(p1 * (1 - p1));
  // A non-positive numerator (a power or level below one half) needs no lots at all.
  const spread = Math.max(numerator, 0) / (p1 - p0);
  return Math.max(Math.ceil(designEffect * (spread * spread)), floorLots);
}

/**
 * The design effect of clustered binary outcomes: 1 + (mbar - 1) rho, where
 * mbar is the mean cluster size and rho the one-way ANOVA intraclass
 * correlation, truncated to [0, 1]. Empty clusters are ignored. It is 1 with
 * fewer than two clusters, with every cluster a single outcome, or when the
 * outcomes do not vary.
 */
export function designEffect(outcomesByCluster: readonly (readonly boolean[])[]): number {
  const clusters = outcomesByCluster.filter((outcomes) => outcomes.length > 0);
  const k = clusters.length;
  const n = sum(clusters.map((outcomes) => outcomes.length));
  if (k < 2 || n === k) {
    return 1;
  }
  const ones = clusters.map((outcomes) => outcomes.filter((outcome) => outcome).length);
  const mean = sum(ones) / n;
  let between = 0;
  let within = 0;
  let squares = 0;
  clusters.forEach((outcomes, index) => {
    const size = outcomes.length;
    const y = ones[index] ?? 0;
    const clusterMean = y / size;
    between += size * (clusterMean - mean) ** 2;
    // A cluster's sum of squares about its mean: y (1 - y / size) for binary outcomes.
    within += y * (1 - clusterMean);
    squares += size * size;
  });
  const meanSquareBetween = between / (k - 1);
  const meanSquareWithin = within / (n - k);
  const n0 = (n - squares / n) / (k - 1);
  const denominator = meanSquareBetween + (n0 - 1) * meanSquareWithin;
  if (!(denominator > 0)) {
    return 1;
  }
  const rho = Math.min(Math.max((meanSquareBetween - meanSquareWithin) / denominator, 0), 1);
  return 1 + (n / k - 1) * rho;
}

/**
 * The one-sided forward test of a cell's single-bid share against p0, the
 * rest of its country (5.2): z = (singles - lots p0) / sqrt(DEFF lots p0
 * (1 - p0)), p = P(Z >= z). No lots give 1, and so does no variance (p0 of
 * 0 or 1): no test, never a pass.
 */
export function forwardPValue(input: {
  singles: number;
  lots: number;
  p0: number;
  designEffect: number;
}): number {
  const { singles, lots, p0 } = input;
  check(Number.isInteger(lots) && lots >= 0, "Lots are a whole number.");
  check(Number.isInteger(singles) && singles >= 0 && singles <= lots, "Singles are among lots.");
  check(isProbability(p0), "The share p0 is in [0, 1].");
  check(
    Number.isFinite(input.designEffect) && input.designEffect >= 1,
    "A design effect is at least 1.",
  );
  if (lots === 0) {
    return 1;
  }
  const expected = lots * p0;
  const variance = input.designEffect * lots * p0 * (1 - p0);
  return oneSided(singles - expected, variance);
}

/**
 * P(Z >= difference / sqrt(variance)). With no variance there is no test: 1,
 * whatever the difference. A degenerate comparison (a rest-of-country share
 * of 0 or 1) is evidence nothing can be concluded from, never a discovery.
 */
function oneSided(difference: number, variance: number): number {
  if (variance > 0) {
    return upperTail(difference / Math.sqrt(variance));
  }
  return 1;
}

// ------------------------------------------------------------------ cells

/** A row's cell: its CPV group (the code's first three digits), country and procedure class. */
export function rowCell(row: LotRow): Cell {
  return { cpvGroup: row[CPV].slice(0, 3), country: row[COUNTRY], procedure: row[PROCEDURE] };
}

/** Whether a row lies in one of the claim's cells. */
export function inClaim(row: LotRow, claim: Claim): boolean {
  const key = cellKey(rowCell(row));
  return claim.cells.some((cell) => cellKey(cell) === key);
}

/** A row's cluster: its buyer, or, without one, its own notice. */
const clusterOf = (row: LotRow): string => row[BUYER] ?? `notice ${row[PUBLICATION]}`;

/** Items grouped by key, the groups in key order (so the input's order does not matter). */
function grouped<T>(items: readonly T[], keyOf: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return [...groups.keys()].sort(compareText).map((key) => groups.get(key) ?? []);
}

/** Lots per country, as [country, lots] in country order. */
function lotsByCountry(countries: readonly string[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const country of countries) {
    counts.set(country, (counts.get(country) ?? 0) + 1);
  }
  return [...counts.entries()].sort(([a], [b]) => compareText(a, b));
}

/** Sum over countries of their lots times f(the country's rest share): independent of row order. */
function weighted(
  countries: readonly string[],
  shares: ReadonlyMap<string, number>,
  f: (share: number) => number,
): number {
  return sum(lotsByCountry(countries).map(([country, lots]) => lots * f(shares.get(country) ?? 0)));
}

// -------------------------------------------------------------- bootstrap

/** Redraws of a resample in which the statistic is undefined, before the bounds are given up. */
const MAX_DRAWS = 256;

function checkBootstrap(options: BootstrapOptions): void {
  check(
    Number.isInteger(options.bootstrap) && options.bootstrap >= 1,
    "The bootstrap draws at least one resample.",
  );
}

/**
 * One-sided lower bounds by a cluster bootstrap: `bootstrap` resamples of the
 * clusters with replacement (as many as there are), from one rng-v1 stream;
 * the statistic of each (a resample where it is undefined is drawn again);
 * then, with the values ascending, lower80 at index floor(0.20 B) and lower95
 * at floor(0.05 B). Null with fewer than two clusters.
 */
function clusterBounds(
  clusters: number,
  options: BootstrapOptions,
  statistic: (indices: Int32Array) => number | null,
): { lower80: number; lower95: number } | null {
  if (clusters < 2) {
    return null;
  }
  const random = createRandom(options.seed);
  const indices = new Int32Array(clusters);
  const values = new Float64Array(options.bootstrap);
  const draw = (): number | null => {
    for (let index = 0; index < clusters; index += 1) {
      indices[index] = Math.floor(random.uniform() * clusters);
    }
    return statistic(indices);
  };
  for (let resample = 0; resample < options.bootstrap; resample += 1) {
    let value = draw();
    for (let draws = 1; value === null; draws += 1) {
      if (draws === MAX_DRAWS) {
        return null;
      }
      value = draw();
    }
    values[resample] = value;
  }
  values.sort();
  const lower80 = values[Math.floor(options.bootstrap / 5)];
  const lower95 = values[Math.floor(options.bootstrap / 20)];
  return lower80 === undefined || lower95 === undefined ? null : { lower80, lower95 };
}

// ------------------------------------------------------- thin competition

/**
 * How many times the claim's eligible lots in a country the rest of that
 * country must hold, in the same window, for its share to be "treated as
 * known" (5.2). With fewer, the forward test's statistic, which ignores the
 * rest's sampling error, would overstate the evidence: at this factor it
 * leaves out at most a tenth of the comparison's variance, so z is overstated
 * by under 5%.
 */
export const KNOWN_REST_FACTOR = 10;

/**
 * The rest of the claim's countries, in the same rows (5.2): each country's
 * single-bid share among its eligible lots outside the claim's cells, any
 * CPV, weighted to the claim's eligible lots, exactly as the
 * thin-competition test computes `rest`. Null, so that the prediction is
 * incomplete and never a pass or a fail, when there is nothing to contrast
 * the cell with as the specification assumes: the claim has no eligible lot;
 * a country of its lots has fewer than KNOWN_REST_FACTOR times as many
 * eligible lots outside them; or the share is 0 or 1, which no count can
 * exceed or fall short of informatively.
 */
export function restShare(rows: readonly LotRow[], claim: Claim): number | null {
  const keys = new Set(claim.cells.map(cellKey));
  const countries = new Set(claim.cells.map((cell) => cell.country));
  const tallies = new Map<string, { lots: number; singles: number }>();
  const inside: LotRow[] = [];
  for (const row of rows) {
    const tenders = row[TENDERS];
    if (tenders === null || tenders < 1) {
      continue;
    }
    if (keys.has(cellKey(rowCell(row)))) {
      inside.push(row);
    } else if (countries.has(row[COUNTRY])) {
      const tally = tallies.get(row[COUNTRY]) ?? { lots: 0, singles: 0 };
      tally.lots += 1;
      tally.singles += tenders === 1 ? 1 : 0;
      tallies.set(row[COUNTRY], tally);
    }
  }
  if (inside.length === 0) {
    return null;
  }
  const claimed = new Map<string, number>();
  for (const row of inside) {
    claimed.set(row[COUNTRY], (claimed.get(row[COUNTRY]) ?? 0) + 1);
  }
  for (const [country, lots] of claimed) {
    const tally = tallies.get(country);
    if (tally === undefined || tally.lots < KNOWN_REST_FACTOR * lots) {
      return null;
    }
  }
  let expected = 0;
  for (const row of inside) {
    const tally = tallies.get(row[COUNTRY]);
    if (tally === undefined) {
      return null;
    }
    expected += tally.singles / tally.lots;
  }
  const share = expected / inside.length;
  return share > 0 && share < 1 ? share : null;
}

/** A claim's eligible lots in one country, and that country's eligible lots outside the claim (V17). */
export interface RestCount {
  readonly country: string;
  readonly claimLots: number;
  readonly restLots: number;
}

/**
 * Per country of the claim's eligible lots, in these rows: those lots, and
 * the country's eligible lots outside the claim's cells (any CPV), counted
 * as restShare counts them. Sorted by country.
 */
export function restCounts(rows: readonly LotRow[], claim: Claim): RestCount[] {
  const keys = new Set(claim.cells.map(cellKey));
  const countries = new Set(claim.cells.map((cell) => cell.country));
  const claimed = new Map<string, number>();
  const rest = new Map<string, number>();
  for (const row of rows) {
    const tenders = row[TENDERS];
    if (tenders === null || tenders < 1) {
      continue;
    }
    if (keys.has(cellKey(rowCell(row)))) {
      claimed.set(row[COUNTRY], (claimed.get(row[COUNTRY]) ?? 0) + 1);
    } else if (countries.has(row[COUNTRY])) {
      rest.set(row[COUNTRY], (rest.get(row[COUNTRY]) ?? 0) + 1);
    }
  }
  return [...claimed.keys()].sort().map((country) => ({
    country,
    claimLots: claimed.get(country) ?? 0,
    restLots: rest.get(country) ?? 0,
  }));
}

/**
 * Whether a claim's rest of country is known (5.2, V17), the rule restShare
 * applies when scoring: at least one country, each with at least
 * KNOWN_REST_FACTOR times the claim's lots outside it, and a share strictly
 * between 0 and 1. The power check applies it to C under "known-rest-v1", so
 * that a prediction scoring could not score is never registered.
 */
export function restKnown(counts: readonly RestCount[], share: number | null): boolean {
  return (
    counts.length > 0 &&
    counts.every((count) => count.restLots >= KNOWN_REST_FACTOR * count.claimLots) &&
    share !== null &&
    share > 0 &&
    share < 1
  );
}

/**
 * The thin-competition test of a claim (5.3 A) on the rows of one window.
 * The claim's lots are its cells' rows with a bid count of one or more
 * (missing: its cells' rows without one); singles are those with one bid.
 * Each claim country's rest share is the single-bid share of its eligible
 * lots outside the claim's cells, any CPV, and the expected singles are the
 * sum of those shares over the claim's lots, so `rest` is weighted to the
 * claim's lots. The p-value is one-sided upper, z = (singles - expected) /
 * sqrt(DEFF sum p(1 - p)), with the design effect of the lots clustered by
 * buyer. The lower bounds of the excess are by buyer-cluster bootstrap, the
 * rest shares held fixed. Without lots, the shares, excess and bounds are
 * null and the p-value 1; when a country of the claim's lots has no eligible
 * rest, the rest, excess and bounds are null and the p-value 1.
 */
export function thinCompetition(
  rows: readonly LotRow[],
  claim: Claim,
  options: { seed: string; bootstrap: number },
): ThinStatistics {
  checkBootstrap(options);
  const keys = new Set(claim.cells.map(cellKey));
  const countries = new Set(claim.cells.map((cell) => cell.country));
  const restTallies = new Map<string, { lots: number; singles: number }>();
  const eligible: LotRow[] = [];
  let missing = 0;
  for (const row of rows) {
    const tenders = row[TENDERS];
    const inside = keys.has(cellKey(rowCell(row)));
    if (inside && tenders === null) {
      missing += 1;
    }
    if (tenders === null || tenders < 1) {
      continue;
    }
    if (inside) {
      eligible.push(row);
    } else if (countries.has(row[COUNTRY])) {
      const tally = restTallies.get(row[COUNTRY]) ?? { lots: 0, singles: 0 };
      tally.lots += 1;
      tally.singles += tenders === 1 ? 1 : 0;
      restTallies.set(row[COUNTRY], tally);
    }
  }

  const lots = eligible.length;
  const singles = eligible.filter((row) => row[TENDERS] === 1).length;
  const buyers = new Set(eligible.map((row) => row[BUYER]).filter((buyer) => buyer !== null)).size;
  const clusters = grouped(eligible, clusterOf);
  const statistics = {
    lots,
    buyers,
    singles,
    missing,
    designEffect: designEffect(clusters.map((group) => group.map((row) => row[TENDERS] === 1))),
  };
  const untestable = { rest: null, excess: null, lower80: null, lower95: null, pValue: 1 };
  if (lots === 0) {
    return { ...statistics, ...untestable, share: null };
  }
  const share = singles / lots;

  const restShares = new Map<string, number>();
  for (const row of eligible) {
    const tally = restTallies.get(row[COUNTRY]);
    if (tally === undefined) {
      return { ...statistics, ...untestable, share };
    }
    restShares.set(row[COUNTRY], tally.singles / tally.lots);
  }
  const rowCountries = eligible.map((row) => row[COUNTRY]);
  const expected = weighted(rowCountries, restShares, (p) => p);
  const variance = statistics.designEffect * weighted(rowCountries, restShares, (p) => p * (1 - p));
  const rest = expected / lots;

  const parts = clusters.map((group) => ({
    lots: group.length,
    singles: group.filter((row) => row[TENDERS] === 1).length,
    expected: weighted(
      group.map((row) => row[COUNTRY]),
      restShares,
      (p) => p,
    ),
  }));
  const bounds = clusterBounds(parts.length, options, (indices) => {
    let sampleLots = 0;
    let sampleSingles = 0;
    let sampleExpected = 0;
    for (const index of indices) {
      const part = parts[index];
      if (part !== undefined) {
        sampleLots += part.lots;
        sampleSingles += part.singles;
        sampleExpected += part.expected;
      }
    }
    return sampleSingles / sampleLots - sampleExpected / sampleLots;
  });

  return {
    ...statistics,
    share,
    rest,
    excess: share - rest,
    lower80: bounds?.lower80 ?? null,
    lower95: bounds?.lower95 ?? null,
    pValue: oneSided(singles - expected, variance),
  };
}

// ---------------------------------------------------------------- premium

const mean = (values: readonly number[]): number => sum(values) / values.length;

/** The sample variance (n - 1), about the mean. */
function sampleVariance(values: readonly number[]): number {
  const centre = mean(values);
  return sum(values.map((value) => (value - centre) ** 2)) / (values.length - 1);
}

const ascending = (values: number[]): number[] => values.sort((a, b) => a - b);

/**
 * The price-premium test of a claim (5.3 B): the claim's lots with an
 * award-to-estimate ratio and a bid count of one or more; the log ratios of
 * single-bid lots against multi-bid lots (two or more). The difference of
 * mean logs is tested one-sided (single above multi) by Welch's statistic
 * with the normal approximation, and bounded below by buyer-cluster
 * bootstrap (a resample lacking either group is drawn again). With fewer
 * than two lots in either group, the difference and bounds are null and the
 * p-value 1; a group's mean is null only when it has no lots.
 */
export function premium(
  rows: readonly LotRow[],
  claim: Claim,
  options: { seed: string; bootstrap: number },
): PremiumStatistics {
  checkBootstrap(options);
  const keys = new Set(claim.cells.map(cellKey));
  const priced: { row: LotRow; single: boolean; value: number }[] = [];
  for (const row of rows) {
    const tenders = row[TENDERS];
    const ratio = row[RATIO];
    if (ratio === null || tenders === null || tenders < 1 || !keys.has(cellKey(rowCell(row)))) {
      continue;
    }
    check(Number.isFinite(ratio) && ratio > 0, "An award-to-estimate ratio is positive.");
    priced.push({ row, single: tenders === 1, value: Math.log(ratio) });
  }
  // Each group's values ascending, so the sums do not depend on the rows' order.
  const singles = ascending(priced.filter((lot) => lot.single).map((lot) => lot.value));
  const multis = ascending(priced.filter((lot) => !lot.single).map((lot) => lot.value));
  const counts = {
    singleLots: singles.length,
    multiLots: multis.length,
    meanLogSingle: singles.length > 0 ? mean(singles) : null,
    meanLogMulti: multis.length > 0 ? mean(multis) : null,
  };
  if (singles.length < 2 || multis.length < 2) {
    return { ...counts, difference: null, lower80: null, lower95: null, pValue: 1 };
  }
  const difference = mean(singles) - mean(multis);
  const variance =
    sampleVariance(singles) / singles.length + sampleVariance(multis) / multis.length;

  const parts = grouped(priced, (lot) => clusterOf(lot.row)).map((group) => {
    const single = ascending(group.filter((lot) => lot.single).map((lot) => lot.value));
    const multi = ascending(group.filter((lot) => !lot.single).map((lot) => lot.value));
    return {
      singles: single.length,
      singleSum: sum(single),
      multis: multi.length,
      multiSum: sum(multi),
    };
  });
  const bounds = clusterBounds(parts.length, options, (indices) => {
    let singleLots = 0;
    let singleSum = 0;
    let multiLots = 0;
    let multiSum = 0;
    for (const index of indices) {
      const part = parts[index];
      if (part !== undefined) {
        singleLots += part.singles;
        singleSum += part.singleSum;
        multiLots += part.multis;
        multiSum += part.multiSum;
      }
    }
    return singleLots === 0 || multiLots === 0
      ? null
      : singleSum / singleLots - multiSum / multiLots;
  });

  return {
    ...counts,
    difference,
    lower80: bounds?.lower80 ?? null,
    lower95: bounds?.lower95 ?? null,
    pValue: oneSided(difference, variance),
  };
}

// ----------------------------------------------------------------- placebo

/**
 * A placebo copy of the rows (5.1): within each group of country and year
 * (the publication number's four-digit suffix), the bid counts of the rows
 * that have one are permuted among them, by Fisher-Yates on the rng-v1
 * stream seeded `${seed}:${country}:${year}`. That destroys every cell effect
 * and keeps each group's counts. Rows without a bid count, and every other
 * field, are unchanged; the rows keep their order, and the input is not
 * modified.
 */
export function permuteOutcomes(rows: readonly LotRow[], seed: string): LotRow[] {
  const groups = new Map<string, number[]>();
  rows.forEach((row, index) => {
    if (row[TENDERS] !== null) {
      const key = `${row[COUNTRY]}:${row[PUBLICATION].slice(-4)}`;
      const group = groups.get(key) ?? [];
      group.push(index);
      groups.set(key, group);
    }
  });
  const tenders = rows.map((row) => row[TENDERS]);
  for (const [key, indices] of groups) {
    const random = createRandom(`${seed}:${key}`);
    const values = indices.map((index) => tenders[index] ?? null);
    for (let i = values.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random.uniform() * (i + 1));
      [values[i], values[j]] = [values[j] ?? null, values[i] ?? null];
    }
    indices.forEach((rowIndex, position) => {
      tenders[rowIndex] = values[position] ?? null;
    });
  }
  return rows.map((row, index) => {
    const copy: LotRow = [...row];
    copy[TENDERS] = tenders[index] ?? null;
    copy[WINNERS] = [...row[WINNERS]];
    return copy;
  });
}

// ------------------------------------------------------------ Brier skill

/**
 * Brier skill of a constant prediction against a constant baseline (5.2: the
 * country's previous-year share): 1 - BS(predicted) / BS(baseline), where BS
 * is the mean squared difference from the outcomes. Null without outcomes or
 * when the baseline scores perfectly (0).
 */
export function brierSkill(
  outcomes: readonly boolean[],
  predicted: number,
  baseline: number,
): number | null {
  check(isProbability(predicted) && isProbability(baseline), "A prediction is in [0, 1].");
  const n = outcomes.length;
  if (n === 0) {
    return null;
  }
  const ones = outcomes.filter((outcome) => outcome).length;
  const score = (f: number): number => (ones * (1 - f) ** 2 + (n - ones) * f * f) / n;
  const reference = score(baseline);
  return reference === 0 ? null : 1 - score(predicted) / reference;
}

// ----------------------------------------------------------------- scanner

/**
 * The scanner's ranking of cells (6): every cell with at least minimumLots
 * eligible lots (a bid count of one or more) and an eligible rest in its
 * country. Its single-bid share is shrunk towards the rest of its country,
 * shrunken = (singles + kappa rest) / (lots + kappa), with se =
 * sqrt(shrunken (1 - shrunken) / (lots + kappa)); lower80 = (shrunken - rest)
 * - z(0.80) se. Sorted by lower80 descending, ties by cell key ascending.
 */
export function scanCells(
  rows: readonly LotRow[],
  options: { minimumLots: number; kappa: number },
): ScannedCell[] {
  check(!Number.isNaN(options.minimumLots), "The minimum is a number of lots.");
  check(Number.isFinite(options.kappa) && options.kappa >= 0, "Kappa is at least 0.");
  const cells = new Map<string, { cell: Cell; lots: number; singles: number }>();
  const countries = new Map<string, { lots: number; singles: number }>();
  for (const row of rows) {
    const tenders = row[TENDERS];
    if (tenders === null || tenders < 1) {
      continue;
    }
    const single = tenders === 1 ? 1 : 0;
    const cell = rowCell(row);
    const key = cellKey(cell);
    const entry = cells.get(key) ?? { cell, lots: 0, singles: 0 };
    entry.lots += 1;
    entry.singles += single;
    cells.set(key, entry);
    const country = countries.get(cell.country) ?? { lots: 0, singles: 0 };
    country.lots += 1;
    country.singles += single;
    countries.set(cell.country, country);
  }

  const z80 = normalQuantile(0.8);
  const { kappa } = options;
  const scanned: { key: string; entry: ScannedCell }[] = [];
  for (const [key, { cell, lots, singles }] of cells) {
    const country = countries.get(cell.country) ?? { lots, singles };
    const restLots = country.lots - lots;
    if (lots < options.minimumLots || restLots === 0) {
      continue;
    }
    const rest = (country.singles - singles) / restLots;
    const shrunken = (singles + kappa * rest) / (lots + kappa);
    const se = Math.sqrt((shrunken * (1 - shrunken)) / (lots + kappa));
    const shrunkenExcess = shrunken - rest;
    scanned.push({
      key,
      entry: {
        cell,
        lots,
        singles,
        share: singles / lots,
        rest,
        shrunkenExcess,
        lower80: shrunkenExcess - z80 * se,
      },
    });
  }
  return scanned
    .sort((a, b) => b.entry.lower80 - a.entry.lower80 || compareText(a.key, b.key))
    .map(({ entry }) => entry);
}
