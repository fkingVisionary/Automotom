// Shared runner for the round-4 review probes (probes-4). Not a probe itself.
//
// T runs every act through the model (perform), the first specification (checkStep, and
// checkDifferential under the reference), and the second oracle with the comparison's
// classification (src/bridge/oracle2.ts check + classify), exactly as the suite's Trace does, but
// importing only from ../../src. It records, per step: the outcome, the first specification's
// violations, the second oracle's findings with the class the comparison gives each, and what is
// left unclassified.
//
// Place in reference-models/p0-013/review/probes-4/ and import from the probes there.
import { perform, approvalActionable, itemLevel, objections } from "../../src/governance/model.ts";
import type { Act, Config, Id, Outcome, State } from "../../src/governance/model.ts";
import { check, classify, step, worldSpec } from "../../src/bridge/oracle2.ts";
import { createOracle } from "../../src/oracle2/oracle.ts";
import type { Oracle } from "../../src/oracle2/interface.ts";
import { checkDifferential } from "../../src/oracle/differential.ts";
import { checkStep } from "../../src/oracle/invariants.ts";
import { A, HUMAN, world, reference, documented, PROFILE } from "../../src/governance/world.ts";

export const SERVICE = { kind: "service" } as const;
export {
  A,
  HUMAN,
  world,
  reference,
  documented,
  PROFILE,
  approvalActionable,
  itemLevel,
  objections,
};

const PREFIX: Record<string, keyof State> = {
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

export interface StepLog {
  act: Act;
  outcome: Outcome;
  spec: string[];
  oracle2: { finding: string; cause: string }[];
}

export class T {
  state: State;
  readonly cfg: Config;
  readonly log: StepLog[] = [];
  private readonly second: Oracle | undefined;
  constructor(cfg: Config, state: State = world()) {
    this.cfg = cfg;
    this.state = state;
    this.second =
      cfg.mechanism.name === "reference" ? createOracle(worldSpec(state), cfg.policy) : undefined;
  }
  do(act: Act): Outcome {
    const r = perform(this.state, this.cfg, act);
    const spec = checkStep(this.state, r.state, this.cfg, act, r.outcome).map(
      (v) => `${v.invariant}: ${v.detail}`,
    );
    if (this.cfg.mechanism.name === "reference")
      for (const v of checkDifferential(r.state, this.cfg))
        spec.push(`${v.invariant}: ${v.detail}`);
    const o2: { finding: string; cause: string }[] = [];
    if (this.second !== undefined) {
      const viewBefore = this.second.view();
      const found = check(
        this.second,
        step(this.log.length, this.state, r.state, act, r.outcome),
        r.state,
        this.cfg,
      );
      const view = found.length > 0 ? this.second.view() : viewBefore;
      for (const f of found)
        o2.push({
          finding: f,
          cause: classify(f, r.state, { act, cfg: this.cfg, view, before: this.state, viewBefore }),
        });
    }
    this.state = r.state;
    this.log.push({ act, outcome: r.outcome, spec, oracle2: o2 });
    return r.outcome;
  }
  last(prefix: string): Id {
    const col = PREFIX[prefix];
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
  /** First-specification violations other than the named consequences of a policy option. */
  specIntegrity(): string[] {
    return this.log.flatMap((l) =>
      l.spec.filter((v) => !v.includes("POLICY:")).map((v) => `${l.act.type}: ${v}`),
    );
  }
  oracle2Unclassified(): string[] {
    return this.log.flatMap((l) =>
      l.oracle2.filter((x) => x.cause === "unclassified").map((x) => `${l.act.type}: ${x.finding}`),
    );
  }
  oracle2Classified(): string[] {
    return this.log.flatMap((l) =>
      l.oracle2
        .filter((x) => x.cause !== "unclassified")
        .map((x) => `${l.act.type} [${x.cause}]: ${x.finding}`),
    );
  }
  /** One line per act: outcome, and what each checker said at that step. */
  report(): string {
    return this.log
      .map((l, k) => {
        const o = l.outcome;
        const out =
          o.kind === "refused"
            ? `refused (${o.reason})`
            : o.kind === "proposed"
              ? `proposed ${o.proposal} removes ${JSON.stringify(o.removes)}`
              : `applied removed ${JSON.stringify(o.removed)}`;
        const actor = l.act.actor.kind === "agent" ? l.act.actor.id : l.act.actor.kind;
        const lines = [`  #${k} ${l.act.type} by ${actor} -> ${out}`];
        for (const v of l.spec.filter((x) => !x.includes("POLICY:")))
          lines.push(`      first spec: ${v}`);
        for (const x of l.oracle2) lines.push(`      oracle2 [${x.cause}]: ${x.finding}`);
        return lines.join("\n");
      })
      .join("\n");
  }
}

/** A triaged opportunity whose gates pass: K2's values cite E(S1), corroborated against E(S2) by V2. */
export function goodOpp(
  t: T,
  o: {
    strongId: string;
    submitter?: string;
    assessor?: string;
    verifier?: string;
    category?: string;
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
  t.do({ type: "triage", actor: HUMAN, opportunity: x });
  t.do({
    type: "attachEvidence",
    actor: A("K2"),
    opportunity: x,
    source: "S1",
    capturedBy: "platform",
  });
  const good = t.last("E");
  t.do({
    type: "attachEvidence",
    actor: A("K3"),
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
      { dimension: "risk", basis: "estimated", amount: 2 },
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

export function show(x: unknown): string {
  return JSON.stringify(x);
}
