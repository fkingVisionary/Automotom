import type {
  Claim,
  ForwardRegistration,
  HypothesisFamily,
  HypothesisTestResult,
  LotRow,
  PackageNotice,
  PlaceboResult,
  PremiumStatistics,
  TestStage,
  ThinStatistics,
} from "@ecosystem/contracts";

import {
  brierSkill,
  designEffect,
  forwardPValue,
  inClaim,
  minimumLots,
  normalQuantile,
  permuteOutcomes,
  premium,
  restCounts,
  restKnown,
  restShare,
  thinCompetition,
} from "./hypothesis-statistics.js";
import { contestability } from "./hypothesis-dossier.js";
import { ResearchError } from "./literature.js";
import { compareWithPackage } from "./procurement.js";

// The tests of hypothesis research (M5; docs/M5_SPECIFICATION.md, 5.1-5.3):
// each stage's unit result from the data its experiment cites, pure and
// seeded, so another login re-derives it exactly. The database checks every
// figure a decision rests on against these results (migration 0019).

/** The engine version hypothesis experiments pin (the database requires it). */
export const HYPOTHESIS_ENGINE_VERSION = "eae-hypothesis-1";

/** Buyer-clustered bootstrap resamples, fixed for every test. */
export const BOOTSTRAP_RESAMPLES = 400;

/** Shrinkage of a confirmation-window bound towards no effect, in lots (5.2: "shrunk across cells"). */
export const SHRINKAGE_LOTS = 50;

/** A publication day's lots, as a data experiment's counted result holds them. */
export interface DayLots {
  readonly date: string;
  readonly lots: readonly LotRow[];
  /** What the source reported for the day, and what was received. */
  readonly reported: number;
  readonly received: number;
}

/** The claim a unit tests, as its experiment names it. */
export interface TestedClaim {
  readonly hypothesisId: string;
  readonly claimHash: string;
  readonly claim: Claim;
}

interface Base {
  readonly stage: TestStage;
  readonly window: "exploration" | "confirmation" | "forward";
  readonly unit: number;
  readonly agentId: string;
  readonly tested: TestedClaim;
}

const rowsOf = (days: readonly DayLots[]): LotRow[] => days.flatMap((day) => day.lots);

const seedOf = (namespace: string, ...parts: string[]): string => [namespace, ...parts].join("/");

function result(base: Base, fields: Partial<HypothesisTestResult>): HypothesisTestResult {
  return {
    kind: "hypothesis-test",
    unit: base.unit,
    stage: base.stage,
    hypothesisId: base.tested.hypothesisId,
    claimHash: base.tested.claimHash,
    window: base.window,
    engineVersion: HYPOTHESIS_ENGINE_VERSION,
    agentId: base.agentId,
    thin: null,
    premium: null,
    challenge: null,
    count: null,
    power: null,
    brierSkill: null,
    ...fields,
  };
}

/** The family's statistics of a claim on rows. */
function statistics(
  rows: readonly LotRow[],
  claim: Claim,
  seed: string,
): { thin: ThinStatistics | null; premium: PremiumStatistics | null } {
  const options = { seed, bootstrap: BOOTSTRAP_RESAMPLES };
  return claim.family === "thin-competition"
    ? { thin: thinCompetition(rows, claim, options), premium: null }
    : { thin: null, premium: premium(rows, claim, options) };
}

const lowerOf = (s: { thin: ThinStatistics | null; premium: PremiumStatistics | null }) =>
  s.thin?.lower80 ?? s.premium?.lower80 ?? null;
const lower95Of = (s: { thin: ThinStatistics | null; premium: PremiumStatistics | null }) =>
  s.thin?.lower95 ?? s.premium?.lower95 ?? null;

/** The exploration screen, or the confirmation test: the claim's family test on its window's data. */
export function screenOrConfirm(
  base: Base & { readonly stage: "screen" | "confirm" },
  days: readonly DayLots[],
  seedNamespace: string,
): HypothesisTestResult {
  return result(
    base,
    statistics(rowsOf(days), base.tested.claim, seedOf(seedNamespace, base.tested.hypothesisId)),
  );
}

const eligible = (row: LotRow): boolean => row[4] !== null && row[4] >= 1;

/** The buyer with the most of the claim's eligible lots (ties by hash); null if none is known. */
function dominantBuyer(rows: readonly LotRow[], claim: Claim): string | null {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (inClaim(row, claim) && eligible(row) && row[6] !== null) {
      counts.set(row[6], (counts.get(row[6]) ?? 0) + 1);
    }
  }
  let best: string | null = null;
  let most = 0;
  for (const [buyer, count] of [...counts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (count > most) {
      best = buyer;
      most = count;
    }
  }
  return best;
}

export interface ChallengeInput {
  readonly kind: "xml-rederivation" | "dominant-buyer" | "clustered-uncertainty";
  readonly days: readonly DayLots[];
  /** The XML re-derivation's daily packages: publication number, then lots' (CPV, tenders). */
  readonly packages: readonly PackageNotice[];
  readonly maxDisagreement: number;
  readonly seedNamespace: string;
}

/**
 * A challenge (6), by an agent that did not propose the claim. It refutes
 * the claim when:
 * - dominant-buyer: without the buyer with most of its lots, the effect's
 *   80% lower bound is no longer above zero (or one buyer carries it all);
 * - clustered-uncertainty: the buyer-clustered 95% lower bound is not above zero;
 * - xml-rederivation: the notices' XML disagrees with the search index on
 *   more than the declared share of the sampled lots, for the claim or overall.
 * A challenge that could not look (nothing sampled) refutes nothing and says so.
 */
export function challenge(
  base: Base & { readonly stage: "challenge-exploration" | "challenge-confirmation" },
  input: ChallengeInput,
): HypothesisTestResult {
  const rows = rowsOf(input.days);
  const { claim, hypothesisId } = base.tested;
  const seed = seedOf(input.seedNamespace, hypothesisId, input.kind);
  if (input.kind === "dominant-buyer") {
    const buyer = dominantBuyer(rows, claim);
    const claimBuyers = new Set(
      rows.filter((row) => inClaim(row, claim) && eligible(row)).map((row) => row[6]),
    );
    if (buyer === null || claimBuyers.size < 2) {
      return result(base, {
        ...statistics(rows, claim, seed),
        challenge: {
          kind: input.kind,
          refuted: true,
          reason: "one-buyer-carries-the-claim",
          compared: null,
          disagreed: null,
        },
      });
    }
    const without = statistics(
      rows.filter((row) => !(inClaim(row, claim) && row[6] === buyer)),
      claim,
      seed,
    );
    const lower = lowerOf(without);
    const refuted = lower === null || lower <= 0;
    return result(base, {
      ...without,
      challenge: {
        kind: input.kind,
        refuted,
        reason: refuted ? "effect-rests-on-dominant-buyer" : "robust-without-dominant-buyer",
        compared: null,
        disagreed: null,
      },
    });
  }
  if (input.kind === "clustered-uncertainty") {
    const tested = statistics(rows, claim, seed);
    const lower = lower95Of(tested);
    const refuted = lower === null || lower <= 0;
    return result(base, {
      ...tested,
      challenge: {
        kind: input.kind,
        refuted,
        reason: refuted ? "clustered-bound-includes-zero" : "clustered-bound-excludes-zero",
        compared: null,
        disagreed: null,
      },
    });
  }
  const sampled = new Set(input.packages.map(([publication]) => publication));
  const inSample = rows.filter((row) => sampled.has(row[0]));
  const overall = compareWithPackage(inSample, input.packages);
  const claimRows = inSample.filter((row) => inClaim(row, claim));
  const claimNotices = new Set(claimRows.map((row) => row[0]));
  const own = compareWithPackage(
    inSample.filter((row) => claimNotices.has(row[0])),
    input.packages.filter(([publication]) => claimNotices.has(publication)),
  );
  const exceeds = (part: { compared: number; disagreed: number }): boolean =>
    part.compared > 0 && part.disagreed / part.compared > input.maxDisagreement;
  const refuted = exceeds(own) || exceeds(overall);
  const reported = own.compared > 0 ? own : overall;
  return result(base, {
    challenge: {
      kind: input.kind,
      refuted,
      reason: refuted ? "xml-disagrees" : overall.compared === 0 ? "not-sampled" : "xml-agrees",
      compared: reported.compared,
      disagreed: reported.disagreed,
    },
  });
}

/**
 * A placebo copy of the confirmatory batch (5.1): the confirmation window's
 * outcomes permuted within country and year, then every claim's p-value.
 */
export function placeboCopy(input: {
  readonly unit: number;
  readonly agentId: string;
  readonly days: readonly DayLots[];
  readonly claims: readonly TestedClaim[];
  readonly seedNamespace: string;
}): PlaceboResult {
  const permuted = permuteOutcomes(
    rowsOf(input.days),
    seedOf(input.seedNamespace, "placebo", String(input.unit)),
  );
  const pValues = input.claims
    .map((tested) => {
      const options = { seed: seedOf(input.seedNamespace, tested.hypothesisId), bootstrap: 1 };
      const pValue =
        tested.claim.family === "thin-competition"
          ? thinCompetition(permuted, tested.claim, options).pValue
          : premium(permuted, tested.claim, options).pValue;
      return { hypothesisId: tested.hypothesisId, family: tested.claim.family, pValue };
    })
    .sort((a, b) =>
      a.hypothesisId < b.hypothesisId ? -1 : a.hypothesisId > b.hypothesisId ? 1 : 0,
    );
  return {
    kind: "hypothesis-placebo",
    unit: input.unit,
    copy: input.unit,
    engineVersion: HYPOTHESIS_ENGINE_VERSION,
    agentId: input.agentId,
    pValues,
  };
}

// ------------------------------------------------------------------- power

/** A calendar date's day number since 1970-01-01 (proleptic Gregorian; no clock involved). */
function dayNumber(date: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const year = m <= 2 ? y - 1 : y;
  const era = Math.floor(year / 400);
  const yoe = year - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** The calendar date of a day number (the inverse of dayNumber). */
function dateOf(day: number): string {
  const z = day + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  );
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** The premium's least lots (5.2, 5.3 B): the database's forward_minimum_lots, exactly. */
export function premiumMinimumLots(input: {
  delta: number;
  sigma: number;
  singleShare: number;
  alpha: number;
  power: number;
  designEffect: number;
  floorLots: number;
}): number | null {
  const { delta, sigma, singleShare: share } = input;
  if (!(delta > 0) || !(share > 0 && share < 1) || !(sigma >= 0)) {
    return null;
  }
  const za = -normalQuantile(input.alpha);
  const zb = normalQuantile(input.power);
  const n =
    (input.designEffect * (za + zb) ** 2 * sigma ** 2 * (1 / share + 1 / (1 - share))) / delta ** 2;
  return n > 1e9 ? null : Math.max(Math.ceil(n), input.floorLots);
}

export interface PowerInput {
  readonly exploration: readonly DayLots[];
  readonly confirmation: readonly DayLots[];
  readonly windows: {
    readonly exploration: { readonly from: string; readonly to: string };
    readonly confirmation: { readonly from: string; readonly to: string };
  };
  readonly plannedFrom: string;
  readonly forward: {
    readonly predictions: number;
    readonly familywise: number;
    readonly power: number;
    readonly floorLots: number;
    readonly floorBuyers: number;
    readonly extendedWeeks: number;
    /** Declared since V17: the rule that a thin-competition claim's rest must be known (5.2). */
    readonly eligibility?: "known-rest-v1" | undefined;
  };
  readonly minimumExcess: number;
  readonly seedNamespace: string;
}

/**
 * The power check before registration (5.2): the minimum eligible lots that
 * detect the conservative predicted effect with the declared power at the
 * strictest Holm level, and the lots the extended window can be expected to
 * deliver (the smaller of the same calendar weeks a year earlier and the
 * average across both windows). Testable only if the expectation reaches the
 * minimum and the floors.
 */
export function powerCheck(
  base: Base & { readonly stage: "forward-power" },
  input: PowerInput,
): HypothesisTestResult {
  const { claim, hypothesisId } = base.tested;
  const alpha = input.forward.familywise / input.forward.predictions;
  const exploration = rowsOf(input.exploration);
  const confirmation = rowsOf(input.confirmation);
  const seed = seedOf(input.seedNamespace, hypothesisId);
  // The design effect: buyers' clustering of the claim's single-bid outcomes, estimated on E.
  const clusters = new Map<string, boolean[]>();
  for (const row of exploration) {
    if (inClaim(row, claim) && eligible(row)) {
      const key = row[6] ?? `notice ${row[0]}`;
      const list = clusters.get(key) ?? [];
      list.push(row[4] === 1);
      clusters.set(key, list);
    }
  }
  const deff = designEffect([...clusters.keys()].sort().map((key) => clusters.get(key) ?? []));
  // Expected eligible lots in the extended window: a year earlier, and the average.
  const from = dayNumber(input.plannedFrom);
  const length = 7 * input.forward.extendedWeeks;
  const earlierFrom = from - 364;
  const earlierTo = earlierFrom + length - 1;
  const all = [...input.exploration, ...input.confirmation];
  let earlierLots = 0;
  const earlierBuyers = new Set<string>();
  let totalLots = 0;
  for (const day of all) {
    const number = dayNumber(day.date);
    for (const row of day.lots) {
      if (!(
        inClaim(row, claim) &&
        eligible(row) &&
        (claim.family === "thin-competition" || row[5] !== null)
      )) {
        continue;
      }
      totalLots += 1;
      if (number >= earlierFrom && number <= earlierTo) {
        earlierLots += 1;
        if (row[6] !== null) {
          earlierBuyers.add(row[6]);
        }
      }
    }
  }
  const span =
    dayNumber(input.windows.exploration.to) -
    dayNumber(input.windows.exploration.from) +
    1 +
    (dayNumber(input.windows.confirmation.to) - dayNumber(input.windows.confirmation.from) + 1);
  const average = (totalLots * length) / span;
  const expectedLots = Math.min(earlierLots, average);
  const expectedBuyers = earlierBuyers.size;
  const floors = { floorLots: input.forward.floorLots };
  let p0: number | null = null;
  let p1: number | null = null;
  let effect: { delta: number | null; sigma: number | null; singleShare: number | null } | null =
    null;
  let minimum: number | null = null;
  let excessOk = false;
  if (claim.family === "thin-competition") {
    const confirmed = thinCompetition(confirmation, claim, {
      seed,
      bootstrap: BOOTSTRAP_RESAMPLES,
    });
    if (confirmed.rest !== null && confirmed.lower80 !== null) {
      p0 = confirmed.rest;
      const shrink = confirmed.lots / (confirmed.lots + SHRINKAGE_LOTS);
      p1 = Math.min(1, p0 + Math.max(0, confirmed.lower80) * shrink);
      const n = minimumLots({
        p0,
        p1,
        alpha,
        power: input.forward.power,
        designEffect: deff,
        floorLots: floors.floorLots,
      });
      minimum = Number.isFinite(n) ? n : null;
      excessOk = p1 - p0 >= input.minimumExcess;
    }
  } else {
    const confirmed = premium(confirmation, claim, { seed, bootstrap: BOOTSTRAP_RESAMPLES });
    const logs = confirmation
      .filter((row) => inClaim(row, claim) && eligible(row) && row[5] !== null)
      .map((row) => ({ single: row[4] === 1, value: Math.log(row[5] ?? 1) }));
    const mean = (values: number[]): number => values.reduce((a, b) => a + b, 0) / values.length;
    const singles = logs.filter((entry) => entry.single).map((entry) => entry.value);
    const multis = logs.filter((entry) => !entry.single).map((entry) => entry.value);
    let sigma: number | null = null;
    if (singles.length >= 2 && multis.length >= 2) {
      const ms = mean(singles);
      const mm = mean(multis);
      const squares =
        singles.reduce((sum, value) => sum + (value - ms) ** 2, 0) +
        multis.reduce((sum, value) => sum + (value - mm) ** 2, 0);
      sigma = Math.sqrt(squares / (singles.length + multis.length - 2));
    }
    const share = logs.length === 0 ? null : singles.length / logs.length;
    const delta =
      confirmed.lower80 === null
        ? null
        : Math.max(0, confirmed.lower80) *
          ((singles.length + multis.length) / (singles.length + multis.length + SHRINKAGE_LOTS));
    effect = { delta, sigma, singleShare: share };
    if (delta !== null && sigma !== null && share !== null) {
      minimum = premiumMinimumLots({
        delta,
        sigma,
        singleShare: share,
        alpha,
        power: input.forward.power,
        designEffect: deff,
        floorLots: floors.floorLots,
      });
    }
    excessOk = delta !== null && delta > 0;
  }
  // Under "known-rest-v1" (V17), a thin-competition claim is testable only if, on C, its rest of
  // country is known by the rule scoring applies (restShare): otherwise the prediction would be
  // registered only to be recorded incomplete. A mandate without the rule keeps the procedure it
  // was registered with, and its results are unchanged.
  const knownRestRule = input.forward.eligibility === "known-rest-v1";
  const rest =
    knownRestRule && claim.family === "thin-competition"
      ? (() => {
          const countries = restCounts(confirmation, claim);
          return { known: restKnown(countries, p0), countries };
        })()
      : null;
  const restOk = rest === null || rest.known;
  const testable =
    minimum !== null &&
    excessOk &&
    restOk &&
    expectedLots >= minimum &&
    expectedBuyers >= input.forward.floorBuyers;
  const reason =
    minimum === null
      ? "no-predicted-effect"
      : !excessOk
        ? "excess-below-minimum"
        : !restOk
          ? "rest-not-known"
          : expectedLots < minimum
            ? "too-few-expected-lots"
            : expectedBuyers < input.forward.floorBuyers
              ? "too-few-expected-buyers"
              : "powered";
  return result(base, {
    power: {
      p0,
      p1,
      designEffect: deff,
      minimumLots: minimum,
      minimumBuyers: input.forward.floorBuyers,
      expectedLots,
      expectedBuyers,
      effect,
      testable,
      reason,
      contestability: contestability(input.exploration, input.confirmation, claim),
      ...(knownRestRule ? { rest } : {}),
    },
  });
}

// ----------------------------------------------------------------- forward

/**
 * The days a prediction is assessed on (5.2, 1-3), as registered: its eight
 * weeks, or, when those weeks reached fewer than its minimum lots or buyers
 * (the extension rule, on counts alone), its sixteen once the data reaches
 * their end. A prediction that reached its minimum at week 8 is assessed on
 * week 8 whatever else is extended; days past its end are never read.
 */
function assessedRows(
  days: readonly DayLots[],
  registration: ForwardRegistration,
  claim: Claim,
): {
  rows: LotRow[];
  sourceChanged: boolean;
  to: string;
} {
  const within = (to: string) =>
    days.filter((day) => day.date >= registration.windowFrom && day.date <= to);
  const eight = countOf(rowsOf(within(registration.windowTo)), claim, registration.family);
  const short =
    eight.eligible < registration.minimumLots || eight.buyers < registration.minimumBuyers;
  const reached = days.some((day) => day.date >= registration.extendedTo);
  const to = short && reached ? registration.extendedTo : registration.windowTo;
  const inWindow = within(to);
  return {
    rows: rowsOf(inWindow),
    sourceChanged: inWindow.some((day) => day.reported !== day.received),
    to,
  };
}

function countOf(rows: readonly LotRow[], claim: Claim, family: HypothesisFamily) {
  const inCells = rows.filter((row) => inClaim(row, claim));
  const counted = inCells.filter(
    (row) => eligible(row) && (family === "thin-competition" || row[5] !== null),
  );
  const missing = inCells.filter((row) => row[4] === null).length;
  return {
    eligible: counted.length,
    buyers: new Set(counted.map((row) => row[6]).filter((buyer) => buyer !== null)).size,
    missingShare: inCells.length === 0 ? 0 : missing / inCells.length,
    counted,
  };
}

/** Week 8 (or 16): eligible lots, buyers and missing counts only. No outcome is read (5.2, 2). */
export function forwardCount(
  base: Base & { readonly stage: "forward-count" },
  days: readonly DayLots[],
  registration: ForwardRegistration,
): HypothesisTestResult {
  const { rows, sourceChanged } = assessedRows(days, registration, base.tested.claim);
  const count = countOf(rows, base.tested.claim, registration.family);
  return result(base, {
    count: {
      eligible: count.eligible,
      buyers: count.buyers,
      missingShare: count.missingShare,
      sourceChanged,
    },
  });
}

/**
 * The forward score, once (5.2), on the days the prediction is assessed on:
 * the cell's single-bid share against the rest of its countries in the same
 * days, treated as known, one-sided with the registered design effect (thin
 * competition); or the premium against none. Without a rest of country to
 * contrast with, there is no statistic and the prediction is incomplete,
 * never failed. Brier skill against the countries' share over the same days
 * a year earlier is reported beside it and decides nothing.
 */
export function forwardScore(
  base: Base & { readonly stage: "forward-score" },
  input: {
    readonly forward: readonly DayLots[];
    readonly confirmation: readonly DayLots[];
    readonly registration: ForwardRegistration;
    readonly seedNamespace: string;
  },
): HypothesisTestResult {
  const { claim, hypothesisId } = base.tested;
  const { registration } = input;
  const { rows, sourceChanged, to: assessedTo } = assessedRows(input.forward, registration, claim);
  const count = countOf(rows, claim, registration.family);
  const counts = {
    eligible: count.eligible,
    buyers: count.buyers,
    missingShare: count.missingShare,
    sourceChanged,
  };
  if (registration.family === "premium") {
    return result(base, {
      count: counts,
      premium: premium(rows, claim, {
        seed: seedOf(input.seedNamespace, hypothesisId),
        bootstrap: BOOTSTRAP_RESAMPLES,
      }),
    });
  }
  // The rest of the country in the same window (5.2), not the registered p0, which sized the test.
  const rest = restShare(rows, claim);
  if (rest === null) {
    return result(base, { count: counts });
  }
  const p0 = rest;
  const singles = count.counted.filter((row) => row[4] === 1).length;
  const lots = count.eligible;
  const share = lots === 0 ? null : singles / lots;
  const pValue = forwardPValue({ singles, lots, p0, designEffect: registration.designEffect });
  // The naive predictor: the claim's countries' share a year earlier, over the same days.
  const from = dayNumber(registration.windowFrom) - 364;
  const to = dayNumber(assessedTo) - 364;
  const countries = new Set(claim.cells.map((cell) => cell.country));
  const earlier = input.confirmation
    .filter((day) => dayNumber(day.date) >= from && dayNumber(day.date) <= to)
    .flatMap((day) => day.lots)
    .filter((row) => countries.has(row[1]) && eligible(row));
  const baseline =
    earlier.length === 0 ? null : earlier.filter((row) => row[4] === 1).length / earlier.length;
  const skill =
    baseline === null || registration.p1 === null
      ? null
      : brierSkill(
          count.counted.map((row) => row[4] === 1),
          registration.p1,
          baseline,
        );
  return result(base, {
    count: counts,
    brierSkill: skill,
    thin: {
      lots,
      buyers: count.buyers,
      singles,
      missing: rows.filter((row) => inClaim(row, claim) && row[4] === null).length,
      share,
      rest: p0,
      excess: share === null ? null : share - p0,
      lower80: null,
      lower95: null,
      designEffect: registration.designEffect,
      pValue,
    },
  });
}

/** A date's day number and back: for the steward's windows. */
export const calendar = { dayNumber, dateOf };

/** Refuses a stage the engine does not compute. */
export function unknownStage(): never {
  throw new ResearchError("no-such-stage", "The engine has no such test stage.");
}
