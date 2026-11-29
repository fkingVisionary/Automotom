import { schema, type Database } from "@ecosystem/database";
import type { Logger } from "@ecosystem/logging";
import { asc, sql } from "drizzle-orm";

import {
  claimsOf,
  extendShortWindows,
  nominateAndFreeze,
  recordConfirmation,
  recordForwardRegistration,
  recordForwardScoring,
  recordIncompleteAtEnd,
  recordRefutations,
} from "./decisions.js";
import {
  explorationOf,
  readHypothesisState,
  unitsVerified,
  type HypothesisState,
} from "./steward.js";

// The evaluation login's pass over hypothesis mandates (M5): what can be
// decided is, in order, each only when its evidence is complete: exploration
// refutations; the nominations and their freeze; the confirmatory batch;
// confirmation refutations and the forward registration; the counts-only
// extension; the forward scoring. A mandate that ended has what it left
// undecided recorded as incomplete. The database recomputes every decision.

export interface HypothesisPassTally {
  decided: number;
  waiting: number;
  refused: number;
}

const tests = (state: HypothesisState, stage: string) =>
  state.experiments.filter(
    (experiment) =>
      experiment.specification.methodology === "hypothesis-test-v1" &&
      experiment.specification.stage === stage,
  );

const verified = (state: HypothesisState, stage: string): boolean => {
  const experiments = tests(state, stage);
  return (
    experiments.length > 0 && experiments.every((experiment) => unitsVerified(state, experiment))
  );
};

/** One step of the evaluation login on one hypothesis mandate: returns how many decisions it recorded. */
export async function hypothesisEvaluationStep(
  database: Database,
  mandateId: string,
  logger: Logger,
): Promise<number> {
  const state = await readHypothesisState(database, mandateId, { jobs: false });
  if (state === undefined) {
    return 0;
  }
  if (state.status !== "active") {
    if (state.status === "paused") {
      return 0;
    }
    return recordIncompleteAtEnd(database, mandateId);
  }
  let decided = 0;
  if (!state.frozen) {
    decided += await recordRefutations(database, mandateId, "challenge-exploration");
    const exploration = await explorationOf(
      database,
      (await readHypothesisState(database, mandateId, { jobs: false })) ?? state,
    );
    if (exploration.complete) {
      const { nominated } = await nominateAndFreeze(database, mandateId);
      decided += nominated["thin-competition"] + nominated.premium;
      logger.info({ mandateId, nominated }, "Nominations were frozen.");
    }
    return decided;
  }
  if (!state.batches.has("confirmation")) {
    if (verified(state, "confirm") && verified(state, "placebo")) {
      const batch = await recordConfirmation(database, mandateId);
      logger.info(
        {
          mandateId,
          calibrated: batch.calibrated,
          placeboWithDiscovery: batch.placeboWithDiscovery,
        },
        "The confirmatory batch was recorded.",
      );
      decided += batch.outcomes.length;
    }
    return decided;
  }
  if (!state.batches.has("forward-registration")) {
    decided += await recordRefutations(database, mandateId, "challenge-confirmation");
    const confirmed = (await claimsOf(database, mandateId)).filter(
      (claim) => claim.latest === "confirmed",
    );
    const kinds = state.content.testing.challenges.kinds;
    const challenged = tests(state, "challenge-confirmation");
    const covered = (id: string, kind: string): boolean =>
      challenged.some(
        (experiment) =>
          experiment.specification.methodology === "hypothesis-test-v1" &&
          experiment.specification.members[0]?.strategy.kind === "hypothesis-challenger-v1" &&
          experiment.specification.members[0].strategy.parameters.challenge === kind &&
          experiment.specification.claims.some((claim) => claim.hypothesisId === id) &&
          unitsVerified(state, experiment),
      );
    if (
      confirmed.length > 0 &&
      verified(state, "forward-power") &&
      confirmed.every((claim) => kinds.every((kind) => covered(claim.id, kind)))
    ) {
      const registration = await recordForwardRegistration(database, mandateId);
      logger.info(
        { mandateId, registered: registration.registrations.length },
        "The forward predictions were registered.",
      );
      decided += registration.outcomes.length;
    }
    return decided;
  }
  if (!state.batches.has("forward-scoring")) {
    if (verified(state, "forward-count")) {
      decided += await extendShortWindows(database, mandateId);
    }
    if (verified(state, "forward-score")) {
      const scoring = await recordForwardScoring(database, mandateId);
      logger.info(
        { mandateId, scored: scoring.outcomes.length },
        "The forward predictions were scored.",
      );
      decided += scoring.outcomes.length;
    }
  }
  return decided;
}

/** Every hypothesis mandate whose claims may still be decided: in force, or ended with work left. */
async function hypothesisMandates(database: Database): Promise<string[]> {
  const rows = await database
    .select({ id: schema.researchMandates.id })
    .from(schema.researchMandates)
    .where(
      sql`(${schema.researchMandates.content}::jsonb) ->> 'kind' = 'hypothesis-research-v1'
          and (${schema.researchMandates.status} = 'active'
               or exists (select 1 from public.hypotheses h
                           where h.mandate_id = ${schema.researchMandates.id}
                             and public.hypothesis_latest(h.id) in ('nominated', 'forward-registered', 'forward-extended')))`,
    )
    .orderBy(asc(schema.researchMandates.registeredAt));
  return rows.map((row) => row.id);
}

/** One pass of the evaluation login over every hypothesis mandate. */
export async function hypothesisEvaluationPass(
  database: Database,
  logger: Logger,
): Promise<HypothesisPassTally> {
  const tally: HypothesisPassTally = { decided: 0, waiting: 0, refused: 0 };
  for (const mandateId of await hypothesisMandates(database)) {
    try {
      const decided = await hypothesisEvaluationStep(database, mandateId, logger);
      if (decided > 0) {
        tally.decided += decided;
      } else {
        tally.waiting += 1;
      }
    } catch (error) {
      tally.refused += 1;
      logger.warn({ mandateId, err: error }, "A hypothesis decision was refused.");
    }
  }
  return tally;
}
