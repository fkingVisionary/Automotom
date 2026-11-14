// Test helpers: a run that checks every step with the independent specification (src/oracle/) and,
// under the reference mechanism, compares the model's objections with the specification's.

import { perform } from "../../src/governance/model.ts";
import type { Act, Config, Id, Outcome, State } from "../../src/governance/model.ts";
import { check, classify, step, worldSpec } from "../../src/bridge/oracle2.ts";
import { createOracle } from "../../src/oracle2/oracle.ts";
import type { Oracle } from "../../src/oracle2/interface.ts";
import { checkDifferential } from "../../src/oracle/differential.ts";
import { checkStep } from "../../src/oracle/invariants.ts";
import { blockers, standing } from "../../src/oracle/spec.ts";
import type { Gate } from "../../src/oracle/spec.ts";
import { A, HUMAN, world } from "../../src/governance/world.ts";

export const SERVICE = { kind: "service" } as const;
export { A, HUMAN };

const COLLECTIONS: Record<string, keyof State> = {
  O: "opportunities",
  S: "submissions",
  E: "items",
  R: "verifications",
  A: "assessments",
  V: "values",
  U: "assumptions",
  C: "challenges",
  Q: "requests",
  H: "holds",
  M: "merges",
  I: "investigations",
  P: "proposals",
};

export class Trace {
  state: State;
  readonly cfg: Config;
  readonly steps: { act: Act; outcome: Outcome }[] = [];
  readonly violations: string[] = [];
  /** What the second oracle reports that no known cause explains (src/bridge/oracle2.ts, classify). */
  readonly oracle2: string[] = [];
  /** Every disagreement with the second oracle, by its cause. */
  readonly oracle2Known: Map<string, number> = new Map();
  private readonly second: Oracle | undefined;
  constructor(cfg: Config, state: State = world()) {
    this.cfg = cfg;
    this.state = state;
    // The second oracle follows every step under the reference mechanism.
    this.second =
      cfg.mechanism.name === "reference" ? createOracle(worldSpec(state), cfg.policy) : undefined;
  }
  do(act: Act): Outcome {
    const r = perform(this.state, this.cfg, act);
    for (const v of checkStep(this.state, r.state, this.cfg, act, r.outcome))
      this.violations.push(`${act.type}: ${v.invariant}: ${v.detail}`);
    if (this.cfg.mechanism.name === "reference")
      for (const v of checkDifferential(r.state, this.cfg))
        this.violations.push(`${act.type}: ${v.invariant}: ${v.detail}`);
    if (this.second !== undefined) {
      const viewBefore = this.second.view();
      const found = check(
        this.second,
        step(this.steps.length, this.state, r.state, act, r.outcome),
        r.state,
        this.cfg,
      );
      const view = found.length > 0 ? this.second.view() : viewBefore;
      for (const f of found) {
        const cause = classify(f, r.state, {
          act,
          cfg: this.cfg,
          view,
          before: this.state,
          viewBefore,
        });
        if (cause === "unclassified") {
          this.oracle2.push(`${act.type}: ${f}`);
          this.violations.push(`${act.type}: ORACLE2-UNCLASSIFIED ${f}`);
        } else this.oracle2Known.set(cause, (this.oracle2Known.get(cause) ?? 0) + 1);
      }
    }
    this.state = r.state;
    this.steps.push({ act, outcome: r.outcome });
    return r.outcome;
  }
  last(prefix: string): Id {
    const col = COLLECTIONS[prefix];
    if (col === undefined) throw new Error(`unknown prefix ${prefix}`);
    const ids = Object.keys(this.state[col] as Record<Id, unknown>).filter((id) =>
      new RegExp(`^${prefix}\\d+$`).test(id),
    );
    const id = ids
      .sort((a, b) => Number(a.slice(prefix.length)) - Number(b.slice(prefix.length)))
      .pop();
    if (id === undefined) throw new Error(`no ${prefix}`);
    return id;
  }
  /** Violations other than the named consequences of a policy option. */
  integrity(): string[] {
    return this.violations.filter((v) => !v.includes("POLICY:"));
  }
  /** What blocks a gate, by the independent specification. */
  specBlockers(opp: Id, gate: Gate): string[] {
    return blockers(this.state, this.cfg, opp, gate);
  }
  specProtects(objectionKey: string): Id[] | undefined {
    return standing(this.state, this.cfg).find((o) => o.key === objectionKey)?.protects;
  }
  trace(): string {
    return this.steps
      .map(
        ({ act, outcome }) =>
          `${act.type} -> ${outcome.kind}${outcome.kind === "refused" ? ` (${outcome.reason})` : ""}`,
      )
      .join("\n");
  }
}

/** A triaged opportunity whose qualification gate passes, its values by K2 citing a corroborated capture. */
export function goodOpp(
  t: Trace,
  o: {
    strongId: string;
    submitter?: string;
    assessor?: string;
    ev1?: string;
    ev2?: string;
    verifier?: string;
    triage?: boolean;
    category?: string;
    risk?: number;
  },
): { x: Id; good: Id; corr: Id } {
  t.do({
    type: "submit",
    actor: A(o.submitter ?? "K1"),
    strongId: o.strongId,
    category: o.category ?? "CAT",
    kind: "full",
  });
  const x = t.last("O");
  if (o.triage !== false) t.do({ type: "triage", actor: HUMAN, opportunity: x });
  t.do({
    type: "attachEvidence",
    actor: A(o.ev1 ?? "K2"),
    opportunity: x,
    source: "S1",
    capturedBy: "platform",
  });
  const good = t.last("E");
  t.do({
    type: "attachEvidence",
    actor: A(o.ev2 ?? "K3"),
    opportunity: x,
    source: "S2",
    capturedBy: "platform",
  });
  const corr = t.last("E");
  t.do({
    type: "verify",
    actor: A(o.verifier ?? "V2"),
    item: good,
    result: "confirmed",
    check: "independent-source",
    corroborating: corr,
  });
  t.do({
    type: "assess",
    actor: A(o.assessor ?? "K2"),
    opportunity: x,
    blind: true,
    values: [
      {
        dimension: "revenue",
        basis: "measured",
        amount: 120,
        cites: [{ item: good, stance: "supports" }],
      },
      { dimension: "risk", basis: "estimated", amount: o.risk ?? 2 },
      {
        dimension: "profit",
        basis: "measured",
        amount: 40,
        cites: [{ item: good, stance: "supports" }],
      },
      {
        dimension: "demand",
        basis: "measured",
        amount: 80,
        cites: [{ item: good, stance: "supports" }],
      },
    ],
  });
  return { x, good, corr };
}

/** goodOpp, then qualified and approved for execution by the human supervisor. */
export function approvedOpp(t: Trace, strongId = "bX"): { x: Id; good: Id; corr: Id } {
  const r = goodOpp(t, { strongId });
  t.do({ type: "qualify", actor: SERVICE, opportunity: r.x });
  t.do({ type: "approveExecution", actor: HUMAN, opportunity: r.x });
  return r;
}
