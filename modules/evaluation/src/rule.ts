import { createHash } from "node:crypto";

import {
  canonicalJson,
  qualificationRuleSchema,
  type QualificationRule,
} from "@ecosystem/contracts";
import { PLATFORM_ENGINE_VERSION } from "@ecosystem/research";

import { EvaluationError } from "./errors.js";

// Qualification and retirement rules (M3): parsed strictly, identified by the
// SHA-256 of their canonical JSON, and checked for internal consistency
// before anyone may register one. Pure.

export const sha256 = (text: string): string =>
  createHash("sha256").update(text, "utf8").digest("hex");

/** A rule's identity: the SHA-256 of its canonical JSON. */
export function ruleHash(rule: QualificationRule): string {
  return sha256(canonicalJson(rule));
}

/** P(X >= k) for X ~ Binomial(n, p), summed exactly in order from the top. */
export function binomialUpperTail(n: number, p: number, k: number): number {
  if (k <= 0) {
    return 1;
  }
  if (k > n) {
    return 0;
  }
  // log C(n, j) + j log p + (n - j) log(1 - p), summed from j = n down to k.
  let total = 0;
  for (let j = n; j >= k; j -= 1) {
    let logChoose = 0;
    for (let i = 1; i <= j; i += 1) {
      logChoose += Math.log(n - j + i) - Math.log(i);
    }
    total += Math.exp(logChoose + j * Math.log(p) + (n - j) * Math.log1p(-p));
  }
  return total;
}

/**
 * The fewest loss-budget breaches in n runs that reject "the breach rate is
 * at most the acceptable rate" at level alpha: the smallest k with
 * P(X >= k) <= alpha under the acceptable rate.
 */
export function lossBudgetCriticalCount(n: number, acceptableRate: number, alpha: number): number {
  for (let k = 0; k <= n; k += 1) {
    if (binomialUpperTail(n, acceptableRate, k) <= alpha) {
      return k;
    }
  }
  return n + 1;
}

/**
 * Parses a rule and checks that it is one this platform can apply: its own
 * fields agree (the retirement count is the binomial critical value it
 * states), and it pins this engine, so that every result it rests on can be
 * reproduced on evaluation.
 */
export function parseRule(value: unknown): QualificationRule {
  const parsed = qualificationRuleSchema.safeParse(value);
  if (!parsed.success) {
    throw new EvaluationError("invalid", "The rule is not one the evaluation service can apply.");
  }
  const rule = parsed.data;
  const { acceptableRate, alpha, retireAtBreaches } = rule.lossBudget;
  if (lossBudgetCriticalCount(rule.experiment.runs, acceptableRate, alpha) !== retireAtBreaches) {
    throw new EvaluationError(
      "invalid",
      "The rule's loss-budget retirement count is not the binomial critical value of its own rate, level and sample.",
    );
  }
  if (rule.experiment.engineVersion !== PLATFORM_ENGINE_VERSION) {
    throw new EvaluationError(
      "invalid",
      "The rule pins another engine version: its results could not be reproduced on evaluation.",
    );
  }
  return rule;
}

/**
 * The prefix of the seed namespace of the experiment a rule prescribes for an
 * agent. The namespace ends in a salt the service draws when it creates the
 * experiment, so no one can know its runs before it exists.
 */
export function prescribedNamespacePrefix(rule: QualificationRule, agentId: string): string {
  return `eae/${rule.name}/${agentId}/`;
}

/** A prescription's salt: 16 lower-case hexadecimal digits (64 bits). */
export const PRESCRIPTION_SALT = /^[0-9a-f]{16}$/;

/** The seed namespace of a prescription with this salt. */
export function prescribedNamespace(
  rule: QualificationRule,
  agentId: string,
  salt: string,
): string {
  if (!PRESCRIPTION_SALT.test(salt)) {
    throw new RangeError("A prescription's salt is 16 hexadecimal digits.");
  }
  return `${prescribedNamespacePrefix(rule, agentId)}${salt}`;
}

/** The slug of the experiment a rule prescribes for an agent. */
export function prescribedSlug(ruleContentHash: string, agentOrdinal: number): string {
  return `eae-${ruleContentHash.slice(0, 12)}-agent-${String(agentOrdinal)}`;
}
