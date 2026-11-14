// Policies and mechanisms of the reference model.
//
// A *policy* is a choice that belongs to the human supervisor: an open decision
// of section 19 of docs/OPPORTUNITY_DISCOVERY.md, or a reading of their
// decisions that they have not yet confirmed. The model never picks one as
// approved. It runs under any combination, so that the consequences of each can
// be shown.
//
// A *mechanism* is how the rules are executed. "documented" reproduces the
// design as committed in 471f0b3, so that the findings of its review can be
// reproduced. "reference" is the mechanism this model proposes; it is a
// proposal for the supervisor, not an approved rule.

export interface Policy {
  /** OD-30: what it takes for an agent's act that removes an objection to take effect. */
  od30: "a" | "b" | "c";
  /** OD-30, its recommendation: whether the release of another agent's provisional hold stays with a person under (b). */
  od30HoldRelease: "same-as-od30" | "person";
  /** OD-31: who confirms a category at triage. */
  od31: "a-person" | "b-reviewer";
  /** OD-32: whether a merge that removes no objection needs a second party. */
  od32: "a-one-reviewer" | "split-at-triage" | "b-second-party";
  /** OD-33: whether a blocking objection suspends an open investigation. */
  od33: "a-suspend" | "a-suspend-named-tasks-may-continue" | "b-report-only";
  /**
   * OD-34, in the three parts its recommendation names (R14): who ends an approved investigation
   * (by closing it, or by rejecting or expiring the opportunity); whether a legal concern refuses T8;
   * whether a blocking objection suspends the spending of a running venture.
   */
  od34EndInvestigation: "a-reviewer-or-closure" | "b-human-or-approver";
  od34LegalAtT8: "a-does-not-refuse" | "b-refuses-unless-human";
  od34AfterStart: "a-report-only" | "c-suspend-spending";
  /**
   * OD-11 (R7): what makes two agents related. (a) ancestors and descendants; (b) also agents that
   * share an ancestor; (c) also agents on the same model or provider. Not settled: every option runs.
   */
  od11: "a-lineal" | "b-shared-ancestor" | "c-shared-model";
  /**
   * OD-11, its second question (R7): how related estimators are counted. "components": estimators
   * connected through the relation count as one; "largest-unrelated-set": the largest set of pairwise
   * unrelated estimators counts, and the median is the least favourable over such sets. No
   * recommendation exists.
   */
  od11Counting: "components" | "largest-unrelated-set";
  /**
   * A reading the documents leave open (R12): 10.9 calls a risk "at or above the ceiling" a dissent,
   * 11.4 lets a value pass "not above the profile's ceiling". Applies to every maximum threshold.
   */
  ceilingBreach: "at-or-above" | "above";
  /**
   * A reading the documents leave open (R6): whether a confirmed hold on an agent takes the
   * verification records it wrote out of the scores, as it does its assessments.
   */
  confirmedHoldOnVerifier: "verifications-out-of-scores" | "verifications-still-count";
  /** OD-12: who may raise evidence to `verified`. */
  od12: "a-person-only" | "b-authorised-auditor";
  /** OD-05: whether the economic supervisor may approve an investigation (T8) alone. */
  od05: "a-never" | "b-within-limits";
  /** OD-08 and review finding H4: where the exchange rate of a breach test comes from. */
  rateSource: "rate-evidence" | "rate-recorded-with-value" | "reference-data";
  /** Review finding H4: which point of an estimate's range a threshold tests. */
  estimateTestPoint: "central" | "conservative";
  /** Review finding H4: which profile "the profile in force" is. */
  profileInForce: "current-for-category" | "assessment-version";
  /** Reading 1 of the governance integrity round: independent estimates may outvote an estimated dissent. */
  estimatesMayOutvoteEstimatedDissent: boolean;
  /** Reading 2: a measured or derived value does not displace a standing estimated dissent (it conflicts instead). */
  factDoesNotDisplaceEstimatedDissent: boolean;
  /** Reading of rule 1 that this model raises: whether "own figures" excludes only support, or dissents too. */
  ownFigures: "support-only" | "all-values";
  /** Review finding M2: whether a contributor's situation-gone challenge blocks at once. */
  contributorSituationGone: "blocks-at-once" | "needs-confirmation";
  /** Open item F-14: whether the service records its own situation-gone finding even when one is open. */
  serviceRecordsOwnFindingAlways: boolean;
}

export interface Mechanism {
  name: "documented" | "reference";
  /** C1: a held refutation is kept among the verification records, where "verifiers disagree" sees it. */
  heldRefutationInRecords: boolean;
  /** C1: disagreement between verifiers lowers an item to `claimed`, below its platform capture. */
  disagreementDropsToClaimed: boolean;
  /** H1: confirmations are never compared under rule 4. */
  confirmationsExemptFromComparison: boolean;
  /** C2 and C5: a dissent blocks only when it is the value that aggregation uses. */
  dissentBlocksOnlyIfUsed: boolean;
  /** C2: values that agree within the tolerance are used at the highest verification level. */
  toleranceUsesHighestLevel: boolean;
  /** C5: derived values are recomputed from aggregated inputs. */
  derivedRecomputedFromAggregates: boolean;
  /** C3: the upheld challenge is excluded from the comparison even if the service raised it. */
  upheldServiceChallengeExcluded: boolean;
  /** C4: an act touches only the canonical opportunities of the records it writes. */
  touchedOnlyWrittenRecords: boolean;
  /** C4: citations and challenge targets may lie on another opportunity. */
  crossOpportunityReferencesAllowed: boolean;
  /** C6: related agents are left out of the standing predicate. */
  relatedLeftOutOfPredicate: boolean;
  /** C7: a successor created for a closed predecessor starts with no objections. */
  successorStartsClean: boolean;
  /** M4: T11 requires the same inputs as the snapshot of T10. */
  startRequiresSameInputs: boolean;
  /** M5: stale values are left out before conflicts are detected. */
  staleLeftOutBeforeConflicts: boolean;
  /** Conflicts need the same verification level (10.6 before e4713b3; kept for M5 contrast: false in both). */
  conflictNeedsSameLevel: boolean;
  /** M10: any reviewer may merge before triage. */
  anyReviewerMergesBeforeTriage: boolean;
  /** M12: standing ignores the blind rule, blocked sources and holds on a dissent's source. */
  standingIgnoresAggregationConditions: boolean;
  /** M13: an opportunity depends on a source or agent only through counted records. */
  dependenceOnlyThroughCountedRecords: boolean;
  /** M15: the service closes a request it opened when its evidence arrives at the required level. */
  serviceClosesOwnRequestOnEvidence: boolean;
  /** L5: a provisional hold does not refuse T2 or T16. */
  holdIgnoresT2T16: boolean;
  /**
   * MF-1 (found by this model's generated runs): the comparison of 10.9 covers only objections on the
   * opportunities an act touches, so an objection with no opportunity as its subject, such as a
   * provisional hold on an agent or a source that is party to nothing yet, is outside it.
   */
  comparisonOnlyOverTouchedOpportunities: boolean;
  /**
   * R3 (review of this model): the service may withdraw a challenge it raised, as an author may.
   * The reference refuses it: the service's findings end only by a person (M15's correction).
   */
  serviceMayWithdrawOwn: boolean;
  /**
   * R10 (review of this model): an upheld resolution may name as refuted any item, on any opportunity.
   * The reference allows only an item in the challenge's own support.
   */
  refutedItemAnywhere: boolean;
  /**
   * H4 (generated runs): a value whose breach cannot be decided, for want of a rate, is no dissent, so
   * a rate that ages out takes the dissent away with the passing of time. The reference keeps it
   * standing (fail closed) and the gate cannot pass on it.
   */
  undecidedBreachIsNoDissent: boolean;
  /**
   * MF-2 (generated runs): under OD-08's recommendation that a rate is evidence, rate evidence on any
   * opportunity sets the rate for values on every other, so one agent's evidence can decide another
   * opportunity's dissent outside its comparison and its locks. The reference counts only rate
   * evidence of the value's own opportunity.
   */
  rateEvidenceFromAnyOpportunity: boolean;
  /**
   * RW1, RW2 (third review): a later verification record by an agent can undo a refutation in
   * effect (9.3 rule 2: "and none has confirmed it since"), so a confirmation reverses a refutation
   * that an upheld challenge or the human supervisor's confirmation wrote. The reference keeps a
   * refutation in effect until a decision reverses it (a person's record, or an upheld contradiction
   * under rule 4), and records a contradicting finding as a contradiction for review.
   */
  refutationUndoneByLaterRecord: boolean;
  /**
   * RW1: the records a confirmed proposal writes are the proposer's, so a refutation that the human
   * supervisor confirmed is an agent's record, which a person's record does not protect (9.3 rule 1).
   * The reference writes them as the confirmer's decision, naming the proposer.
   */
  confirmedProposalIsProposers: boolean;
  /**
   * RW1 (its conflict variant): a conflict between two values that was ever raised is never raised
   * again, even after the item its resolution refuted is reinstated. The reference raises it again
   * once the decision that ended it no longer holds.
   */
  resolvedConflictNeverReturns: boolean;
  /**
   * RW3: rule 2 for confirming a proposal and for verifying an item looks only at the record's own
   * opportunity. The reference looks through lineage, and for a verification also at every
   * opportunity protected by an objection whose support includes the item.
   */
  partyCheckedOnOwnRecordOnly: boolean;
  /**
   * Evidence lineage (9.2): a computation's level ignores its parent items. The reference gives a
   * computation at most the level of its weakest parent, and none while a parent is refuted.
   */
  computationIgnoresParents: boolean;
  /**
   * MF-19 (round 4, found by the second oracle on the round-4 generated runs): a contributor is a
   * party only to where its contribution is placed now, so a reassignment can take its party status
   * away. 13.5: a party is one that "has contributed anything to it". The reference keeps every
   * opportunity a contribution was ever placed on.
   */
  partyByCurrentPlacementOnly: boolean;
  /**
   * 12.8 as written: once what blocked an approval is resolved, it is actionable again, whoever
   * resolved it. The reference (round 4, the supervisor's round-4 requirement and the second
   * oracle's A39): while an opportunity is approved for execution, an agent's act that makes its
   * failing approval actionable again is the human supervisor's to confirm.
   */
  agentsRestoreExecution: boolean;
}

export const DOCUMENTED: Mechanism = {
  name: "documented",
  heldRefutationInRecords: true,
  disagreementDropsToClaimed: true,
  confirmationsExemptFromComparison: true,
  dissentBlocksOnlyIfUsed: true,
  toleranceUsesHighestLevel: true,
  derivedRecomputedFromAggregates: true,
  upheldServiceChallengeExcluded: true,
  touchedOnlyWrittenRecords: true,
  crossOpportunityReferencesAllowed: true,
  relatedLeftOutOfPredicate: true,
  successorStartsClean: true,
  startRequiresSameInputs: true,
  staleLeftOutBeforeConflicts: true,
  conflictNeedsSameLevel: false,
  anyReviewerMergesBeforeTriage: true,
  standingIgnoresAggregationConditions: true,
  dependenceOnlyThroughCountedRecords: true,
  serviceClosesOwnRequestOnEvidence: true,
  holdIgnoresT2T16: true,
  comparisonOnlyOverTouchedOpportunities: true,
  undecidedBreachIsNoDissent: true,
  rateEvidenceFromAnyOpportunity: true,
  serviceMayWithdrawOwn: true,
  refutedItemAnywhere: true,
  refutationUndoneByLaterRecord: true,
  confirmedProposalIsProposers: true,
  resolvedConflictNeverReturns: true,
  partyCheckedOnOwnRecordOnly: true,
  computationIgnoresParents: true,
  partyByCurrentPlacementOnly: true,
  agentsRestoreExecution: true,
};

export const REFERENCE: Mechanism = {
  name: "reference",
  heldRefutationInRecords: false,
  disagreementDropsToClaimed: false,
  confirmationsExemptFromComparison: false,
  dissentBlocksOnlyIfUsed: false,
  toleranceUsesHighestLevel: false,
  derivedRecomputedFromAggregates: false,
  upheldServiceChallengeExcluded: false,
  touchedOnlyWrittenRecords: false,
  crossOpportunityReferencesAllowed: false,
  relatedLeftOutOfPredicate: false,
  successorStartsClean: false,
  startRequiresSameInputs: false,
  staleLeftOutBeforeConflicts: false,
  conflictNeedsSameLevel: false,
  anyReviewerMergesBeforeTriage: false,
  standingIgnoresAggregationConditions: false,
  dependenceOnlyThroughCountedRecords: false,
  serviceClosesOwnRequestOnEvidence: false,
  holdIgnoresT2T16: false,
  comparisonOnlyOverTouchedOpportunities: false,
  undecidedBreachIsNoDissent: false,
  rateEvidenceFromAnyOpportunity: false,
  serviceMayWithdrawOwn: false,
  refutedItemAnywhere: false,
  refutationUndoneByLaterRecord: false,
  confirmedProposalIsProposers: false,
  resolvedConflictNeverReturns: false,
  partyCheckedOnOwnRecordOnly: false,
  computationIgnoresParents: false,
  partyByCurrentPlacementOnly: false,
  agentsRestoreExecution: false,
};

/**
 * A convenience profile, not a decision: section 19's recommendation where one exists, the reading the
 * documents assume where they assume one, and otherwise a value marked below as having no
 * recommendation. The generated runs sample every option of every field; the scenarios run the
 * options that matter. Nothing here is approved.
 */
export const RECOMMENDED: Policy = {
  od30: "c",
  od30HoldRelease: "person",
  od31: "a-person",
  od32: "split-at-triage",
  od33: "a-suspend-named-tasks-may-continue",
  // OD-34's recommendation, part by part.
  od34EndInvestigation: "a-reviewer-or-closure",
  od34LegalAtT8: "b-refuses-unless-human",
  od34AfterStart: "c-suspend-spending",
  // OD-11 is not settled; (a) is what the document assumes. The counting rule has no recommendation.
  od11: "a-lineal",
  od11Counting: "components",
  // No recommendation: 10.9's wording, which fails closed.
  ceilingBreach: "at-or-above",
  // No recommendation: the reading that fails closed.
  confirmedHoldOnVerifier: "verifications-out-of-scores",
  od12: "a-person-only",
  od05: "a-never",
  rateSource: "rate-evidence",
  estimateTestPoint: "central",
  profileInForce: "current-for-category",
  estimatesMayOutvoteEstimatedDissent: true,
  factDoesNotDisplaceEstimatedDissent: true,
  ownFigures: "all-values",
  contributorSituationGone: "blocks-at-once",
  // F-14's proposed correction (R14); the option that leaves F-14 open is still run.
  serviceRecordsOwnFindingAlways: true,
};

/** Every value of every policy field, for exhaustive or sampled runs. */
export const POLICY_SPACE: { [K in keyof Policy]: readonly Policy[K][] } = {
  od30: ["a", "b", "c"],
  od30HoldRelease: ["same-as-od30", "person"],
  od31: ["a-person", "b-reviewer"],
  od32: ["a-one-reviewer", "split-at-triage", "b-second-party"],
  od33: ["a-suspend", "a-suspend-named-tasks-may-continue", "b-report-only"],
  od34EndInvestigation: ["a-reviewer-or-closure", "b-human-or-approver"],
  od34LegalAtT8: ["a-does-not-refuse", "b-refuses-unless-human"],
  od34AfterStart: ["a-report-only", "c-suspend-spending"],
  od11: ["a-lineal", "b-shared-ancestor", "c-shared-model"],
  od11Counting: ["components", "largest-unrelated-set"],
  ceilingBreach: ["at-or-above", "above"],
  confirmedHoldOnVerifier: ["verifications-out-of-scores", "verifications-still-count"],
  od12: ["a-person-only", "b-authorised-auditor"],
  od05: ["a-never", "b-within-limits"],
  rateSource: ["rate-evidence", "rate-recorded-with-value", "reference-data"],
  estimateTestPoint: ["central", "conservative"],
  profileInForce: ["current-for-category", "assessment-version"],
  estimatesMayOutvoteEstimatedDissent: [true, false],
  factDoesNotDisplaceEstimatedDissent: [true, false],
  ownFigures: ["support-only", "all-values"],
  contributorSituationGone: ["blocks-at-once", "needs-confirmation"],
  serviceRecordsOwnFindingAlways: [true, false],
};

/**
 * Policies under which the separation of duties is meant to hold for a single agent:
 * every option except OD-30 (a), which by definition lets one agent remove an objection.
 */
export function separatesOneAgent(policy: Policy): boolean {
  return policy.od30 !== "a";
}
