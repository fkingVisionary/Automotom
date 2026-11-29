import type {
  Claim,
  ForwardRegistration,
  HypothesisDecisionKind,
  HypothesisFamily,
  HypothesisMandateContent,
  HypothesisTestResult,
} from "@ecosystem/contracts";
import { benjaminiHochberg, holm } from "@ecosystem/research";

// The documents an evaluation login records (M5; migration 0019). Each is
// computed here exactly as the database recomputes it, and the database
// accepts it only if they agree: nominations by the mandate's rule;
// Benjamini-Hochberg per family and the placebo calibration in the one
// confirmatory batch; the power checks and the declared choice of forward
// predictions; Holm's scoring with incomplete predictions at p = 1. Pure.

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** A claim's exploration screen, as the nomination rule reads it. */
export interface Screened {
  readonly hypothesisId: string;
  readonly family: HypothesisFamily;
  readonly ordinal: number;
  readonly lower80: number | null;
  readonly refutedInExploration: boolean;
}

/**
 * The nomination rule, exploration-lower-bound-v1 (5.1, 2): within each
 * family, the N claims with the highest exploration lower bound, not refuted
 * in exploration; ties by registration order.
 */
export function nominations(
  screened: readonly Screened[],
  counts: Readonly<Record<HypothesisFamily, number>>,
): Map<HypothesisFamily, Screened[]> {
  const chosen = new Map<HypothesisFamily, Screened[]>();
  for (const family of ["thin-competition", "premium"] as const) {
    chosen.set(
      family,
      screened
        .filter(
          (entry) =>
            entry.family === family && !entry.refutedInExploration && entry.lower80 !== null,
        )
        .sort((a, b) => (b.lower80 ?? 0) - (a.lower80 ?? 0) || a.ordinal - b.ordinal)
        .slice(0, Math.max(0, counts[family])),
    );
  }
  return chosen;
}

export interface Tested {
  readonly hypothesisId: string;
  readonly family: HypothesisFamily;
  readonly pValue: number;
}

export interface Outcome {
  readonly hypothesisId: string;
  readonly decision: HypothesisDecisionKind;
}

export interface ConfirmationDocument {
  readonly kind: "confirmation";
  readonly confirm: string[];
  readonly placebo: string;
  readonly pValues: Tested[];
  readonly discoveries: string[];
  readonly placeboWithDiscovery: number;
  readonly calibrated: boolean;
  readonly outcomes: Outcome[];
}

/** Benjamini-Hochberg's discoveries, within each family, at q. */
export function discoveriesOf(tested: readonly Tested[], q: number): string[] {
  const found: string[] = [];
  for (const family of ["thin-competition", "premium"] as const) {
    const items = tested
      .filter((entry) => entry.family === family)
      .map((entry) => ({ id: entry.hypothesisId, pValue: entry.pValue }));
    found.push(...benjaminiHochberg(items, q));
  }
  return found.sort(byText);
}

/**
 * The one confirmatory batch (5.1, 3): Benjamini-Hochberg at q within each
 * family over every nominated claim; calibrated if at most the declared
 * number of placebo copies produce any discovery. A failed calibration
 * confirms nothing and rejects nothing: every claim is incomplete.
 */
export function confirmationDocument(input: {
  readonly confirm: readonly string[];
  readonly placebo: string;
  readonly pValues: readonly Tested[];
  readonly copies: readonly (readonly Tested[])[];
  readonly q: number;
  readonly maxWithDiscovery: number;
}): ConfirmationDocument {
  const discoveries = discoveriesOf(input.pValues, input.q);
  const placeboWithDiscovery = input.copies.filter(
    (copy) => discoveriesOf(copy, input.q).length > 0,
  ).length;
  const calibrated = placeboWithDiscovery <= input.maxWithDiscovery;
  const found = new Set(discoveries);
  const pValues = [...input.pValues].sort((a, b) => byText(a.hypothesisId, b.hypothesisId));
  return {
    kind: "confirmation",
    confirm: [...input.confirm].sort(byText),
    placebo: input.placebo,
    pValues,
    discoveries,
    placeboWithDiscovery,
    calibrated,
    outcomes: pValues.map((entry) => ({
      hypothesisId: entry.hypothesisId,
      decision: !calibrated
        ? "incomplete"
        : found.has(entry.hypothesisId)
          ? "confirmed"
          : "rejected",
    })),
  };
}

/** A confirmed claim's power check, with what the registration needs of it. */
export interface Powered {
  readonly hypothesisId: string;
  readonly claimHash: string;
  readonly family: HypothesisFamily;
  readonly ordinal: number;
  /** Its cells: the diversity constraint reads their countries and CPV divisions. */
  readonly claim: Claim;
  /** Its confirmatory p-value: the declared rule ranks testable claims by it. */
  readonly confirmPValue: number;
  readonly power: NonNullable<HypothesisTestResult["power"]>;
}

/**
 * A claim's patterns (V17, "distinct-patterns-v1"): its family with the
 * country and CPV division (the group's first two digits) of each of its
 * cells. Two claims that share one are of one underlying pattern.
 */
export function claimPatterns(family: HypothesisFamily, claim: Claim): string[] {
  return [
    ...new Set(claim.cells.map((cell) => `${family}|${cell.country}|${cell.cpvGroup.slice(0, 2)}`)),
  ].sort(byText);
}

/**
 * The K predictions, from the testable claims in the registered order
 * (smallest confirmatory p-value first, ties by registration order). Under
 * "distinct-patterns-v1" (V17) a claim that shares a pattern with one already
 * chosen is passed over, so the predictions differ in family, country or
 * category; otherwise the K first. The database recomputes the same choice.
 */
export function chooseForward(
  testable: readonly Powered[],
  forward: HypothesisMandateContent["testing"]["forward"],
): Powered[] {
  const ordered = [...testable].sort(
    (a, b) => a.confirmPValue - b.confirmPValue || a.ordinal - b.ordinal,
  );
  if (forward.selection !== "distinct-patterns-v1") {
    return ordered.slice(0, forward.predictions);
  }
  const taken = new Set<string>();
  const chosen: Powered[] = [];
  for (const candidate of ordered) {
    if (chosen.length === forward.predictions) {
      break;
    }
    const patterns = claimPatterns(candidate.family, candidate.claim);
    if (patterns.some((pattern) => taken.has(pattern))) {
      continue;
    }
    chosen.push(candidate);
    for (const pattern of patterns) {
      taken.add(pattern);
    }
  }
  return chosen;
}

export interface ForwardRegistrationDocument {
  readonly kind: "forward-registration";
  readonly power: string[];
  readonly registrations: ForwardRegistration[];
  readonly untestable: string[];
  readonly outcomes: Outcome[];
}

const addDays = (date: string, days: number): string => {
  const time = Date.parse(`${date}T00:00:00Z`) + days * 86_400_000;
  return new Date(time).toISOString().slice(0, 10);
};

/**
 * The forward registration (5.2): every confirmed claim's power check, the
 * K testable ones with the smallest confirmatory p-values registered (ties
 * by registration order), each with its minimum, expected count, level,
 * window and extension fixed; the untestable recorded as confirmed, not
 * forward-testable. The window opens the day after registration.
 */
export function forwardRegistrationDocument(input: {
  readonly power: readonly string[];
  readonly candidates: readonly Powered[];
  readonly testing: HypothesisMandateContent["testing"];
  readonly registeredOn: string;
}): ForwardRegistrationDocument {
  const { forward } = input.testing;
  const alpha = forward.familywise / forward.predictions;
  const windowFrom = addDays(input.registeredOn, 1);
  const testable = input.candidates.filter((candidate) => candidate.power.testable);
  const chosen = chooseForward(testable, forward);
  const registrations: ForwardRegistration[] = chosen
    .map((candidate) => {
      const { power } = candidate;
      const { delta = null, sigma = null, singleShare = null } = power.effect ?? {};
      const effect =
        candidate.family === "premium" && delta !== null && sigma !== null && singleShare !== null
          ? { delta, sigma, singleShare }
          : null;
      return {
        hypothesisId: candidate.hypothesisId,
        claimHash: candidate.claimHash,
        family: candidate.family,
        p0: power.p0,
        p1: power.p1,
        effect,
        alpha,
        power: forward.power,
        designEffect: power.designEffect,
        minimumLots: power.minimumLots ?? 0,
        minimumBuyers: forward.floorBuyers,
        expectedLots: power.expectedLots,
        windowFrom,
        windowTo: addDays(windowFrom, 7 * forward.weeks - 1),
        extendedTo: addDays(windowFrom, 7 * forward.extendedWeeks - 1),
      };
    })
    .sort((a, b) => byText(a.hypothesisId, b.hypothesisId));
  const untestable = input.candidates
    .filter((candidate) => !candidate.power.testable)
    .map((candidate) => candidate.hypothesisId)
    .sort(byText);
  return {
    kind: "forward-registration",
    power: [...input.power].sort(byText),
    registrations,
    untestable,
    outcomes: [
      ...registrations.map((entry) => ({
        hypothesisId: entry.hypothesisId,
        decision: "forward-registered" as const,
      })),
      ...untestable.map((hypothesisId) => ({
        hypothesisId,
        decision: "not-forward-testable" as const,
      })),
    ].sort((a, b) => byText(a.hypothesisId, b.hypothesisId)),
  };
}

/** A registered prediction's score, as the scoring reads it. */
export interface Scored {
  readonly hypothesisId: string;
  readonly registration: ForwardRegistration;
  readonly count: NonNullable<HypothesisTestResult["count"]>;
  /** The score's p-value for its family, or null when it has none. */
  readonly pValue: number | null;
}

export interface ForwardScoringDocument {
  readonly kind: "forward-scoring";
  readonly count: string[];
  readonly score: string[];
  readonly outcomes: (Outcome & { readonly pValue: number })[];
}

/**
 * The forward scoring, once (5.2, 5): incomplete when the minimum lots or
 * buyers were not reached, too many lots lack a count, or the source
 * changed; Holm's procedure over every registered prediction at the
 * family-wise level, incomplete ones entered at p = 1.
 */
export function forwardScoringDocument(input: {
  readonly count: readonly string[];
  readonly score: readonly string[];
  readonly scored: readonly Scored[];
  readonly testing: HypothesisMandateContent["testing"];
}): ForwardScoringDocument {
  const entries = input.scored.map((entry) => {
    const complete =
      entry.count.eligible >= entry.registration.minimumLots &&
      entry.count.buyers >= entry.registration.minimumBuyers &&
      entry.count.missingShare <= input.testing.forward.maxMissingShare &&
      !entry.count.sourceChanged &&
      entry.pValue !== null;
    return {
      hypothesisId: entry.hypothesisId,
      complete,
      pValue: complete ? entry.pValue : 1,
    };
  });
  const rejected = holm(
    entries.map((entry) => ({ id: entry.hypothesisId, pValue: entry.pValue })),
    input.testing.forward.familywise,
  );
  return {
    kind: "forward-scoring",
    count: [...input.count].sort(byText),
    score: [...input.score].sort(byText),
    outcomes: entries
      .map((entry) => {
        const decision: HypothesisDecisionKind = !entry.complete
          ? "incomplete"
          : rejected.has(entry.hypothesisId)
            ? "forward-validated"
            : "forward-failed";
        return { hypothesisId: entry.hypothesisId, pValue: entry.pValue, decision };
      })
      .sort((a, b) => byText(a.hypothesisId, b.hypothesisId)),
  };
}
