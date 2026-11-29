import type {
  ChallengeKind,
  Claim,
  ClaimStatus,
  Contestability,
  CostActivity,
  CostStage,
  Dossier,
  HypothesisDecisionKind,
  HypothesisFamily,
  HypothesisStage,
  TestStage,
} from "@ecosystem/contracts";

import type { Tone } from "../status/model.js";

// Hypothesis research (M5), in the supervisor's words. No label here means
// opportunity, winnable or attractive (docs/M5_SPECIFICATION.md, 5.3): the
// strongest is "Forward-validated", a statement about bid counts.

export const FAMILY_LABELS: Readonly<Record<HypothesisFamily, string>> = {
  "thin-competition": "Thin competition",
  premium: "Price premium",
};

export const HYPOTHESIS_DECISION_LABELS: Readonly<Record<HypothesisDecisionKind, string>> = {
  nominated: "Nominated for the confirmatory batch",
  "refuted-in-exploration": "Refuted in exploration",
  confirmed: "Confirmed on held-out data",
  rejected: "Not confirmed",
  refuted: "Refuted on held-out data",
  "not-forward-testable": "Confirmed; no forward window can test it",
  "forward-registered": "Forward prediction registered",
  "forward-extended": "Forward window extended",
  "forward-validated": "Forward-validated",
  "forward-failed": "Forward test failed",
  incomplete: "Incomplete: neither a pass nor a fail",
};

export const HYPOTHESIS_DECISION_TONES: Readonly<Record<HypothesisDecisionKind, Tone>> = {
  nominated: "unknown",
  "refuted-in-exploration": "bad",
  confirmed: "warning",
  rejected: "bad",
  refuted: "bad",
  "not-forward-testable": "warning",
  "forward-registered": "unknown",
  "forward-extended": "unknown",
  "forward-validated": "good",
  "forward-failed": "bad",
  incomplete: "unknown",
};

export const HYPOTHESIS_STAGE_LABELS: Readonly<Record<HypothesisStage, string>> = {
  exploring: "Exploring: claims are proposed and screened on the exploration window",
  frozen: "Nominations frozen: the confirmatory batch is next",
  confirmed: "Confirmatory batch recorded: forward predictions are next",
  "forward-registered": "Forward predictions registered: each is assessed once its window closes",
  scored: "Forward predictions scored",
};

export const TEST_STAGE_LABELS: Readonly<Record<TestStage, string>> = {
  screen: "Screen (exploration)",
  confirm: "Confirmation (held out)",
  "challenge-exploration": "Challenge (exploration)",
  "challenge-confirmation": "Challenge (held out)",
  "forward-power": "Power check",
  "forward-count": "Forward count",
  "forward-score": "Forward score",
};

/** The stages of the cost per hypothesis (criterion 12, V17). */
export const COST_STAGE_LABELS: Readonly<Record<CostStage, string>> = {
  registered: "Registered",
  nominated: "Nominated",
  confirmed: "Confirmed",
  challenged: "Challenged on held-out data",
  "forward-registered": "Forward prediction registered",
  "forward-scored": "Forward prediction scored",
  "forward-validated": "Forward-validated",
};

export const COST_ACTIVITY_LABELS: Readonly<Record<CostActivity, string>> = {
  "data-exploration": "Exploration window: TED search",
  generation: "Generators' runs",
  screen: "Screen (exploration)",
  "packages-exploration": "Exploration window: daily XML packages",
  "challenge-exploration": "Challenges (exploration)",
  "data-confirmation": "Confirmation window: TED search",
  confirm: "Confirmation (held out)",
  placebo: "Placebo copies",
  "packages-confirmation": "Confirmation window: daily XML packages",
  "challenge-confirmation": "Challenges (held out)",
  "forward-power": "Power checks",
  "data-forward": "Forward window: TED search",
  "packages-forward": "Forward window: daily XML packages",
  "forward-count": "Forward counts",
  "forward-score": "Forward scores",
  other: "Other",
};

export const CHALLENGE_LABELS: Readonly<Record<ChallengeKind, string>> = {
  "xml-rederivation": "Re-derived from the daily XML packages",
  "dominant-buyer": "Without its dominant buyer",
  "clustered-uncertainty": "Buyer-clustered uncertainty",
};

/** A claim's status in its dossier: never a pass while its evidence is incomplete or pending. */
export const CLAIM_STATUS_LABELS: Readonly<Record<ClaimStatus, string>> = {
  "forward-validated": "forward-validated",
  "forward-failed": "forward test failed",
  incomplete: "incomplete, neither a pass nor a fail",
  "forward-pending": "confirmed; forward test under way",
  "confirmed-only": "confirmed only",
  "confirmed-forward-only":
    "passed on held-out data its proposing model may have seen; qualifies only forward",
  "not-forward-testable": "confirmed; no forward window can test it",
  "confirmation-pending": "nominated; not yet tested on held-out data",
  refuted: "refuted",
  rejected: "not confirmed",
  "not-tested": "not tested",
};

export const STRUCTURAL_FLAG_LABELS: Readonly<
  Record<Contestability["structuralFlags"][number], string>
> = {
  "non-open-procedure": "mostly procedures other than open",
  "dominant-supplier": "one supplier wins most of a buyer's lots",
  "no-new-entrants": "almost no supplier new to its buyer",
  "few-buyers": "fewer than five buyers",
};

/** A claim in words: its family and its cells, such as "Thin competition in 722 POL open". */
export function claimText(claim: Claim): string {
  const cells = claim.cells
    .map((cell) => `${cell.cpvGroup} ${cell.country} ${cell.procedure}`)
    .join(", ");
  return `${FAMILY_LABELS[claim.family]} in ${cells}`;
}

const percent = (share: number): string => `${(share * 100).toFixed(1)}%`;

/**
 * A dossier's fixed headline (5.3): the three claims as they stand, always
 * ending with what is not established. Contestability is an indicator only.
 */
export function dossierHeadline(dossier: Dossier): string {
  const { contestability } = dossier;
  const fresh =
    contestability.newSupplierShare === null || contestability.newSupplierInterval === null
      ? "no award with a known buyer and supplier to measure"
      : `suppliers new to their buyer won ${percent(contestability.newSupplierShare)} of awarded lots (95% interval ${percent(contestability.newSupplierInterval[0])} to ${percent(contestability.newSupplierInterval[1])}; indicator)`;
  return [
    `Thin competition: ${CLAIM_STATUS_LABELS[dossier.thinCompetition]}.`,
    `Price premium: ${CLAIM_STATUS_LABELS[dossier.premium]}.`,
    `Contestability: ${fresh}.`,
    `Not established: ${dossier.notEstablished.join(", or ")}.`,
  ].join(" ");
}
