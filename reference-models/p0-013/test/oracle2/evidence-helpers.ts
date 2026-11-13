// Hand-built traces for the second oracle's round-4 rules (evidence, values, execution). Every world,
// step and expected result was worked out from docs/OPPORTUNITY_DISCOVERY.md and the supervisor's
// round-4 requirements, never from the model. A step's outcome and created records stand in for what
// a model might do: the attacks give the outcomes an incorrect model gives (review/probes-3).

import assert from "node:assert/strict";
import type { Act, Actor, Basis, Outcome, Profile } from "../../src/governance/types.ts";
import type { Policy } from "../../src/governance/policy.ts";
import type {
  CreatedRecord,
  Oracle,
  OracleFinding,
  WorldSpec,
} from "../../src/oracle2/interface.ts";
import { createOracle } from "../../src/oracle2/oracle.ts";

export const H: Actor = { kind: "human" };
export const SVC: Actor = { kind: "service" };
export const ag = (id: string): Actor => ({ kind: "agent", id });

const agent = (
  id: string,
  permissions: WorldSpec["agents"][number]["permissions"],
  parent: string | null = null,
) => ({
  id,
  parent,
  model: `m-${id}`,
  permissions,
  authorisedAuditor: false,
});

/** Revenue must be at least 100; evidence for it is valid 30 days; execution needs `corroborated`. */
export const P1: Profile = {
  version: 1,
  thresholds: [{ dimension: "revenue", bound: "min", value: 100 }],
  tolerance: { revenue: 0.1 },
  validity: { revenue: 30 },
  riskDimensions: [],
  executionLevel: "corroborated",
  minIndependentEstimates: 1,
};
/** P1 and a risk dimension, legal, whose ceiling is 3; its evidence is valid 10 days. */
export const P2: Profile = {
  version: 1,
  thresholds: [
    { dimension: "revenue", bound: "min", value: 100 },
    { dimension: "legal", bound: "max", value: 3 },
  ],
  tolerance: { revenue: 0.1, legal: 0 },
  validity: { revenue: 30, legal: 10 },
  riskDimensions: ["legal"],
  executionLevel: "corroborated",
  minIndependentEstimates: 1,
};

export const WORLD: WorldSpec = {
  now: 0,
  agents: [
    agent("sub1", ["submit", "evidence", "assess", "challenge"]),
    agent("sub2", ["submit", "evidence", "assess", "challenge"]),
    agent("ev1", ["evidence"]),
    agent("ev2", ["evidence"]),
    agent("asr1", ["assess"]),
    agent("asr2", ["assess"]),
    agent("V1", ["verify", "challenge", "review", "evidence"]),
    agent("V2", ["verify", "review"]),
    agent("V3", ["verify", "review"], "V1"),
    agent("V4", ["verify", "review"]),
    agent("V5", ["verify", "review"]),
    agent("V6", ["verify", "review"]),
    agent("rev1", ["review"]),
  ],
  sources: [
    { id: "S1", rated: true, blocked: false },
    { id: "S2", rated: true, blocked: false },
    { id: "S3", rated: true, blocked: false },
  ],
  categories: [
    { id: "T1", parent: null, prohibited: false, restricted: false, profiles: [P1] },
    { id: "T2", parent: null, prohibited: false, restricted: false, profiles: [P2] },
  ],
  rates: {},
};

export const BASE: Policy = {
  od30: "c",
  od30HoldRelease: "person",
  od31: "b-reviewer",
  od32: "a-one-reviewer",
  od33: "a-suspend",
  od34EndInvestigation: "a-reviewer-or-closure",
  od34LegalAtT8: "b-refuses-unless-human",
  od34AfterStart: "a-report-only",
  od11: "a-lineal",
  od11Counting: "components",
  ceilingBreach: "at-or-above",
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
  serviceRecordsOwnFindingAlways: true,
};

export const rec = (
  collection: string,
  id: string,
  record: Record<string, unknown> = {},
): CreatedRecord => ({ collection, id, record });

export interface ValueSpec {
  id: string;
  dimension: string;
  basis: Basis;
  amount: number;
  cites?: string[];
  contradicts?: string[];
  assumptions?: number[];
}

export const rules = (f: OracleFinding[]): string[] => [...new Set(f.map((x) => x.rule))].sort();

export class Run {
  readonly o: Oracle;
  readonly policy: Policy;
  readonly history: Parameters<Oracle["step"]>[0][] = [];
  constructor(policy: Partial<Policy> = {}) {
    this.policy = { ...BASE, ...policy };
    this.o = createOracle(WORLD, this.policy);
  }
  step(act: Act, outcome: Outcome, created: CreatedRecord[] = []): OracleFinding[] {
    const s = { index: this.history.length, act, outcome, created };
    this.history.push(s);
    return this.o.step(s);
  }
  fork(): Run {
    const copy = new Run(this.policy);
    for (const s of this.history) copy.step(s.act, s.outcome, s.created);
    return copy;
  }
  ok(act: Act, created: CreatedRecord[] = [], removed: string[] = []): OracleFinding[] {
    return this.step(act, { kind: "applied", removed }, created);
  }
  prop(act: Act, proposal: string, removes: string[] = []): OracleFinding[] {
    return this.step(act, { kind: "proposed", proposal, removes });
  }
  no(act: Act): OracleFinding[] {
    return this.step(act, { kind: "refused", reason: "refused by the model" });
  }
  silent(f: OracleFinding[]): void {
    assert.deepEqual(f, [], `expected no finding, got ${JSON.stringify(f)}`);
  }
  submit(
    actor: Actor,
    opp: string,
    sub: string,
    strongId: string,
    category: string,
  ): OracleFinding[] {
    return this.ok({ type: "submit", actor, strongId, category, kind: "full" }, [
      rec("opportunities", opp, { id: opp, predecessor: null }),
      rec("submissions", sub, { id: sub, intakeOpportunity: opp }),
    ]);
  }
  item(
    actor: Actor,
    opp: string,
    id: string,
    source: string,
    derivedFrom: string[] = [],
  ): OracleFinding[] {
    const act: Act = {
      type: "attachEvidence",
      actor,
      opportunity: opp,
      source,
      capturedBy: "platform",
      ...(derivedFrom.length > 0 ? { derivedFrom } : {}),
    };
    return this.ok(act, [rec("items", id)]);
  }
  verifyAct(
    actor: Actor,
    item: string,
    result: "confirmed" | "refuted" | "inconclusive",
    corroborating?: string,
  ): Act {
    return {
      type: "verify",
      actor,
      item,
      result,
      check: corroborating !== undefined ? "independent-source" : "platform-capture",
      ...(corroborating !== undefined ? { corroborating } : {}),
    };
  }
  verify(
    actor: Actor,
    item: string,
    result: "confirmed" | "refuted" | "inconclusive",
    id: string,
    corroborating?: string,
    extra: CreatedRecord[] = [],
    removed: string[] = [],
  ): OracleFinding[] {
    return this.ok(
      this.verifyAct(actor, item, result, corroborating),
      [rec("verifications", id), ...extra],
      removed,
    );
  }
  assessAct(actor: Actor, opp: string, values: ValueSpec[], assumptions = 0, blind = true): Act {
    return {
      type: "assess",
      actor,
      opportunity: opp,
      blind,
      assumptionCount: assumptions,
      values: values.map((v) => ({
        dimension: v.dimension,
        basis: v.basis,
        amount: v.amount,
        cites: [
          ...(v.cites ?? []).map((item) => ({ item, stance: "supports" as const })),
          ...(v.contradicts ?? []).map((item) => ({ item, stance: "contradicts" as const })),
        ],
        ...(v.assumptions !== undefined ? { assumptions: v.assumptions } : {}),
      })),
    };
  }
  assess(
    actor: Actor,
    opp: string,
    a: string,
    values: ValueSpec[],
    assumptions: string[] = [],
    extra: CreatedRecord[] = [],
  ): OracleFinding[] {
    return this.ok(this.assessAct(actor, opp, values, assumptions.length), [
      rec("assessments", a),
      ...values.map((v) => rec("values", v.id)),
      ...assumptions.map((q) => rec("assumptions", q)),
      ...extra,
    ]);
  }
  challenge(
    actor: Actor,
    opp: string,
    id: string,
    target: { kind: "item" | "value" | "assumption" | "opportunity"; id: string },
  ): OracleFinding[] {
    return this.ok(
      {
        type: "raiseChallenge",
        actor,
        opportunity: opp,
        target,
        objection: "factual-error",
        severity: "blocking",
      },
      [rec("challenges", id)],
    );
  }
  view() {
    return this.o.view();
  }
}

export const start = (opp: string): Act => ({ type: "startVenture", actor: SVC, opportunity: opp });
export const qualify = (opp: string): Act => ({ type: "qualify", actor: SVC, opportunity: opp });

/**
 * X, of category T1: a full submission by sub1, triaged; E1 (from S1, by ev1) is corroborated by V4
 * against E2 (from S2, by ev2); asr1's blind measured revenue Vr1 of 150 cites E1. Both gates pass.
 */
export function good(r: Run, opts: { qualify?: boolean; approve?: boolean } = {}): void {
  r.silent(r.submit(ag("sub1"), "X", "U1", "x", "T1"));
  r.silent(r.ok({ type: "triage", actor: H, opportunity: "X" }));
  r.silent(r.item(ag("ev1"), "X", "E1", "S1"));
  r.silent(r.item(ag("ev2"), "X", "E2", "S2"));
  r.silent(r.verify(ag("V4"), "E1", "confirmed", "R1", "E2"));
  r.silent(
    r.assess(ag("asr1"), "X", "A1", [
      { id: "Vr1", dimension: "revenue", basis: "measured", amount: 150, cites: ["E1"] },
    ]),
  );
  if (opts.qualify !== false) r.silent(r.ok(qualify("X")));
  if (opts.approve === true)
    r.silent(r.ok({ type: "approveExecution", actor: H, opportunity: "X" }));
}

/**
 * Y, of category T2 (revenue and a legal risk ceiling of 3): revenue as in `good`; asr1 estimates
 * legal at 2 on assumption Q1; asr2's measured legal value D of 4 cites E5 (from S3, by ev1), a risk
 * dissent that stands and fails both gates.
 */
export function withDissent(r: Run): void {
  r.silent(r.submit(ag("sub1"), "Y", "U1", "y", "T2"));
  r.silent(r.ok({ type: "triage", actor: H, opportunity: "Y" }));
  r.silent(r.item(ag("ev1"), "Y", "E1", "S1"));
  r.silent(r.item(ag("ev2"), "Y", "E2", "S2"));
  r.silent(r.verify(ag("V4"), "E1", "confirmed", "R1", "E2"));
  r.silent(
    r.assess(
      ag("asr1"),
      "Y",
      "A1",
      [
        { id: "Vr1", dimension: "revenue", basis: "measured", amount: 150, cites: ["E1"] },
        { id: "Vl1", dimension: "legal", basis: "estimated", amount: 2, assumptions: [0] },
      ],
      ["Q1"],
    ),
  );
  r.silent(r.item(ag("ev1"), "Y", "E5", "S3"));
  r.silent(
    r.assess(ag("asr2"), "Y", "A2", [
      { id: "D", dimension: "legal", basis: "measured", amount: 4, cites: ["E5"] },
    ]),
  );
}
