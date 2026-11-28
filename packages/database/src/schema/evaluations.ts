import { EVALUATION_DECISIONS, EVALUATION_RETIREMENT_REASONS } from "@ecosystem/contracts";
import { sql, type AnyColumn } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { agents, strategyVersions } from "./agents.js";
import { experiments } from "./experiments.js";
import { inList } from "./sql.js";

// The evaluation service's records (M3; docs/DATABASE_SCHEMA.md,
// "Evaluations"): qualification and retirement rules, immutable and
// content-hashed, registered by the tables' owner; and the evaluations made
// under them, append-only, each with the document that records what it read
// and decided. Migration 0012 adds the triggers that check each evaluation's
// cited results, the evidence it appends, and the evaluator role.

const sha256Of = (column: AnyColumn) => sql`encode(sha256(convert_to(${column}, 'UTF8')), 'hex')`;
const HEX_64 = "'^[0-9a-f]{64}$'";
const RULE_NAME = "'^[a-z][a-z0-9]*(-[a-z0-9]+)*-v[1-9][0-9]{0,3}$'";

/** A qualification and retirement rule: its canonical JSON and that text's SHA-256. Immutable. */
export const evaluationRules = pgTable(
  "evaluation_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    content: text("content").notNull(),
    contentHash: text("content_hash").notNull(),
    registeredBy: text("registered_by").notNull(),
    registeredAt: timestamp("registered_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("evaluation_rules_name_key").on(table.name),
    uniqueIndex("evaluation_rules_content_hash_key").on(table.contentHash),
    check("evaluation_rules_name_format", sql`${table.name} ~ ${sql.raw(RULE_NAME)}`),
    check("evaluation_rules_content_hash", sql`${table.contentHash} = ${sha256Of(table.content)}`),
  ],
);

/**
 * One evaluation of one agent under one rule. Its document is canonical JSON;
 * the decision hash is that text's SHA-256. The same rule and the same
 * ledger input (the input hash) give one evaluation only.
 */
export const evaluations = pgTable(
  "evaluations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sequence: bigint("sequence", { mode: "number" }).generatedAlwaysAsIdentity().notNull(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agents.id),
    strategyVersionId: uuid("strategy_version_id")
      .notNull()
      .references(() => strategyVersions.id),
    ruleId: uuid("rule_id")
      .notNull()
      .references(() => evaluationRules.id),
    experimentId: uuid("experiment_id").references(() => experiments.id),
    decision: text("decision", { enum: EVALUATION_DECISIONS }).notNull(),
    retirementReason: text("retirement_reason", { enum: EVALUATION_RETIREMENT_REASONS }),
    eligibleRuns: integer("eligible_runs").notNull(),
    inputHash: text("input_hash").notNull(),
    document: text("document").notNull(),
    decisionHash: text("decision_hash").notNull(),
    evaluator: text("evaluator").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("evaluations_sequence_key").on(table.sequence),
    uniqueIndex("evaluations_agent_rule_input_key").on(
      table.agentId,
      table.ruleId,
      table.inputHash,
    ),
    index("evaluations_agent_idx").on(table.agentId),
    check("evaluations_decision_known", sql`${table.decision} in ${inList(EVALUATION_DECISIONS)}`),
    check(
      "evaluations_retirement_reason",
      sql`(${table.decision} = 'retire') = (${table.retirementReason} is not null) and (${table.retirementReason} is null or ${table.retirementReason} in ${inList(EVALUATION_RETIREMENT_REASONS)})`,
    ),
    check("evaluations_eligible_runs", sql`${table.eligibleRuns} >= 0`),
    check("evaluations_input_hash_format", sql`${table.inputHash} ~ ${sql.raw(HEX_64)}`),
    check("evaluations_decision_hash", sql`${table.decisionHash} = ${sha256Of(table.document)}`),
  ],
);
