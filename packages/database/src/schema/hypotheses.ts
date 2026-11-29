import {
  HYPOTHESIS_BATCH_KINDS,
  HYPOTHESIS_DECISIONS,
  HYPOTHESIS_FAMILIES,
} from "@ecosystem/contracts";
import { sql, type AnyColumn } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { experiments } from "./experiments.js";
import { mandateMembers, researchMandates } from "./mandates.js";
import { inList } from "./sql.js";

// Hypothesis research (M5; docs/DATABASE_SCHEMA.md, "Hypothesis research";
// docs/M5_SPECIFICATION.md). A hypothesis is a typed claim registered under
// a mandate by its canonical form's hash, before any test reads data; its
// decisions are appended by an evaluation login, one way only; the batches
// are the one confirmatory batch, the forward registration and the forward
// scoring of a mandate; the confirmation windows are spent once, across
// mandates. Migration 0019 adds the triggers that hold every stage to the
// mandate's one testing budget and to the information each role may read.

const sha256Of = (column: AnyColumn) => sql`encode(sha256(convert_to(${column}, 'UTF8')), 'hex')`;

/** A registered claim, immutable: its canonical JSON, hash, proposer and information set. */
export const hypotheses = pgTable(
  "hypotheses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sequence: bigint("sequence", { mode: "number" }).generatedAlwaysAsIdentity().notNull(),
    mandateId: uuid("mandate_id")
      .notNull()
      .references(() => researchMandates.id),
    /** Its place in the mandate's registrations, 1 to H: the budget it spent. */
    ordinal: integer("ordinal").notNull(),
    family: text("family", { enum: HYPOTHESIS_FAMILIES }).notNull(),
    /** The claim's canonical JSON. */
    claim: text("claim").notNull(),
    claimHash: text("claim_hash").notNull(),
    proposerMemberId: uuid("proposer_member_id")
      .notNull()
      .references(() => mandateMembers.id),
    generation: integer("generation").notNull(),
    /** The generator's run whose counted, verified result proposed it. */
    proposalExperimentId: uuid("proposal_experiment_id")
      .notNull()
      .references(() => experiments.id),
    /** What its proposer was shown: the run's data and earlier results (5.1). */
    information: jsonb("information").notNull(),
    /** The earlier claims it refines, all among those its proposer was shown. */
    parents: jsonb("parents").notNull(),
    /** A model's claim whose training may cover the confirmation window: it qualifies only forward. */
    forwardOnly: boolean("forward_only").notNull(),
    /** The proposer's reason: untrusted text, shown, never acted on. */
    rationale: text("rationale").notNull(),
    registeredBy: text("registered_by").notNull(),
    registeredAt: timestamp("registered_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("hypotheses_sequence_key").on(table.sequence),
    uniqueIndex("hypotheses_mandate_claim_key").on(table.mandateId, table.claimHash),
    uniqueIndex("hypotheses_mandate_ordinal_key").on(table.mandateId, table.ordinal),
    check("hypotheses_family_known", sql`${table.family} in ${inList(HYPOTHESIS_FAMILIES)}`),
    check("hypotheses_claim_hash", sql`${table.claimHash} = ${sha256Of(table.claim)}`),
    check("hypotheses_ordinal", sql`${table.ordinal} >= 1`),
    check("hypotheses_generation", sql`${table.generation} >= 0`),
    check("hypotheses_rationale_length", sql`length(${table.rationale}) between 0 and 400`),
  ],
);

/** A mandate's batch of one kind: what an evaluation login decided at once, for all its claims. */
export const hypothesisBatches = pgTable(
  "hypothesis_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sequence: bigint("sequence", { mode: "number" }).generatedAlwaysAsIdentity().notNull(),
    mandateId: uuid("mandate_id")
      .notNull()
      .references(() => researchMandates.id),
    kind: text("kind", { enum: HYPOTHESIS_BATCH_KINDS }).notNull(),
    /** Its canonical JSON: the cited results and what the database recomputes from them. */
    document: text("document").notNull(),
    documentHash: text("document_hash").notNull(),
    evaluator: text("evaluator").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("hypothesis_batches_sequence_key").on(table.sequence),
    uniqueIndex("hypothesis_batches_mandate_kind_key").on(table.mandateId, table.kind),
    check("hypothesis_batches_kind_known", sql`${table.kind} in ${inList(HYPOTHESIS_BATCH_KINDS)}`),
    check(
      "hypothesis_batches_document_hash",
      sql`${table.documentHash} = ${sha256Of(table.document)}`,
    ),
  ],
);

/** One decision on one hypothesis, append-only: a stage it reached, once. */
export const hypothesisDecisions = pgTable(
  "hypothesis_decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sequence: bigint("sequence", { mode: "number" }).generatedAlwaysAsIdentity().notNull(),
    mandateId: uuid("mandate_id")
      .notNull()
      .references(() => researchMandates.id),
    hypothesisId: uuid("hypothesis_id")
      .notNull()
      .references(() => hypotheses.id),
    kind: text("kind", { enum: HYPOTHESIS_DECISIONS }).notNull(),
    batchId: uuid("batch_id").references(() => hypothesisBatches.id),
    /** Its canonical JSON: the cited results and figures the decision rests on. */
    document: text("document").notNull(),
    documentHash: text("document_hash").notNull(),
    /** The mandate's counters at that moment, set by the database (5.1). */
    counters: jsonb("counters").notNull(),
    evaluator: text("evaluator").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("hypothesis_decisions_sequence_key").on(table.sequence),
    uniqueIndex("hypothesis_decisions_hypothesis_kind_key").on(table.hypothesisId, table.kind),
    index("hypothesis_decisions_mandate_idx").on(table.mandateId),
    check("hypothesis_decisions_kind_known", sql`${table.kind} in ${inList(HYPOTHESIS_DECISIONS)}`),
    check(
      "hypothesis_decisions_document_hash",
      sql`${table.documentHash} = ${sha256Of(table.document)}`,
    ),
  ],
);

/**
 * A confirmation window, claimed by the mandate that will confirm on it when
 * the owner activates it, and never again: no two mandates' windows overlap
 * (an exclusion constraint, migration 0019), so a new mandate or version
 * cannot reset the testing budget on the same data (5.1).
 */
export const confirmationWindows = pgTable(
  "confirmation_windows",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    mandateId: uuid("mandate_id")
      .notNull()
      .references(() => researchMandates.id),
    windowFrom: date("window_from").notNull(),
    windowTo: date("window_to").notNull(),
    claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("confirmation_windows_mandate_key").on(table.mandateId),
    check("confirmation_windows_order", sql`${table.windowFrom} <= ${table.windowTo}`),
  ],
);
