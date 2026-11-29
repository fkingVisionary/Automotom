import { createHash } from "node:crypto";

import {
  canonicalJson,
  experimentSpecificationSchema,
  proposalsResultSchema,
} from "@ecosystem/contracts";
import { schema, type Database } from "@ecosystem/database";
import { and, eq } from "drizzle-orm";

import { HypothesisError, refusalOf, sqlStateOf } from "./errors.js";
import { heldResults } from "./held.js";

// The registry (5.1, 1): the loop registers each claim a generator's
// counted, verified run proposed, by its canonical form's hash, before any
// test reads it. A claim already registered is linked, not counted again;
// anything new spends the mandate's budget H for good. The database checks
// every rule (migration 0019): the proposal, the freeze, H, the parents.

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

export interface Registration {
  /** Claims registered now. */
  readonly registered: number;
  /** Claims already registered under the mandate: linked, never counted twice. */
  readonly linked: number;
  /** Claims the budget refused: H was spent. */
  readonly refused: number;
}

/**
 * Registers a generator's proposals under its mandate: as the loop's login
 * (the API's), from the run's held result.
 */
export async function registerProposals(
  database: Database,
  experimentId: string,
): Promise<Registration> {
  const [experiment] = await database
    .select({
      specification: schema.experiments.specification,
      units: schema.experiments.unitCount,
    })
    .from(schema.experiments)
    .where(eq(schema.experiments.id, experimentId));
  if (experiment === undefined) {
    throw new HypothesisError("not-found", "No experiment has this id.");
  }
  const specification = experimentSpecificationSchema.parse(JSON.parse(experiment.specification));
  if (specification.methodology !== "hypothesis-generate-v1") {
    throw new HypothesisError("invalid", "Claims are registered from a generator's run.");
  }
  const [content] = await heldResults(database, experimentId, 1);
  if (content === null || content === undefined) {
    throw new HypothesisError("conflict", "The run's result is not counted and verified yet.");
  }
  const result = proposalsResultSchema.parse(content);
  const mandateId = specification.mandate.id;
  const agentId = specification.members[0]?.agentId ?? "";
  const [member] = await database
    .select({ id: schema.mandateMembers.id, generation: schema.mandateMembers.generation })
    .from(schema.mandateMembers)
    .where(
      and(
        eq(schema.mandateMembers.mandateId, mandateId),
        eq(schema.mandateMembers.agentId, agentId),
      ),
    );
  if (member === undefined) {
    throw new HypothesisError("not-found", "The run's agent is not a mandate member.");
  }
  let registered = 0;
  let linked = 0;
  let refused = 0;
  for (const proposal of result.proposals) {
    const claim = canonicalJson(proposal.claim);
    const claimHash = sha256(claim);
    const [existing] = await database
      .select({ id: schema.hypotheses.id })
      .from(schema.hypotheses)
      .where(
        and(eq(schema.hypotheses.mandateId, mandateId), eq(schema.hypotheses.claimHash, claimHash)),
      );
    if (existing !== undefined) {
      linked += 1;
      continue;
    }
    try {
      await database.insert(schema.hypotheses).values({
        mandateId,
        // The database sets the ordinal, the information set, forward-only and who registered it.
        ordinal: 0,
        family: proposal.claim.family,
        claim,
        claimHash,
        proposerMemberId: member.id,
        generation: member.generation,
        proposalExperimentId: experimentId,
        information: {},
        parents: proposal.parents,
        forwardOnly: false,
        rationale: proposal.rationale,
        registeredBy: "",
      });
      registered += 1;
    } catch (error) {
      const state = sqlStateOf(error);
      if (state === "EH001") {
        refused += 1;
        continue;
      }
      if (state === "23505") {
        // Registered concurrently by another step: linked.
        linked += 1;
        continue;
      }
      throw refusalOf(error);
    }
  }
  return { registered, linked, refused };
}
