// Generated runs: random sequences of acts from every kind of actor, with the invariants checked
// after each step. Every run is reproducible from its seed, and a failing run is shrunk to a
// shorter sequence that still fails the same invariant.

import {
  agent,
  canonicalOf,
  canonicalOpportunity,
  compareIds,
  HUMAN,
  perform,
  SERVICE,
} from "./model.ts";
import type { Act, Actor, Config, Id, State, ValueInput } from "./model.ts";
import { checkDeterminism, checkStep } from "./invariants.ts";
import { checkDifferential } from "../oracle/differential.ts";
import type { Violation } from "./invariants.ts";
import { POLICY_SPACE } from "./policy.ts";
import type { Mechanism, Policy } from "./policy.ts";
import { PROFILE, world } from "./world.ts";

export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;
  constructor(seed: number) {
    this.a = 0x9e3779b9;
    this.b = 0x243f6a88;
    this.c = 0xb7e15162;
    this.d = seed >>> 0;
    for (let i = 0; i < 15; i += 1) this.next();
  }
  /** sfc32. */
  next(): number {
    this.a >>>= 0;
    this.b >>>= 0;
    this.c >>>= 0;
    this.d >>>= 0;
    const t = (this.a + this.b) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.d = (this.d + 1) | 0;
    const r = (t + this.d) | 0;
    this.c = (this.c + r) | 0;
    return (r >>> 0) / 4294967296;
  }
  int(n: number): number {
    return Math.floor(this.next() * n);
  }
  pick<T>(xs: readonly T[]): T {
    if (xs.length === 0) throw new Error("empty");
    return xs[this.int(xs.length)] as T;
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
}

export function samplePolicy(rng: Rng): Policy {
  const out: Record<string, unknown> = {};
  for (const [k, values] of Object.entries(POLICY_SPACE))
    out[k] = rng.pick(values as readonly unknown[]);
  return out as unknown as Policy;
}

const AGENTS = ["V1", "V2", "V3", "V4", "R", "R2", "K1", "K2", "K3", "P", "P1", "P2", "ES"];
const STRONG = ["b1", "b2", "b3", "b4"];
const SOURCES = ["S1", "S2", "S3", "U"];

const ids = (state: State, col: keyof State): Id[] =>
  Object.keys(state[col] as Record<Id, unknown>).sort(compareIds);

function someActor(rng: Rng): Actor {
  const r = rng.next();
  if (r < 0.1) return HUMAN;
  if (r < 0.15) return SERVICE;
  return agent(rng.pick(AGENTS));
}

function openOpps(state: State): Id[] {
  return Object.values(state.opportunities)
    .filter((o) => !["rejected", "expired", "merged"].includes(o.status))
    .map((o) => o.id)
    .sort(compareIds);
}

function valueInputs(rng: Rng, state: State, opp: Id): ValueInput[] {
  const items = ids(state, "items").filter((i) =>
    rng.chance(0.85)
      ? canonicalOf(state, { kind: "item", id: i }) === canonicalOpportunity(state, opp)
      : true,
  );
  const cite = (): { item: Id; stance: "supports" | "contradicts" }[] =>
    items.length === 0
      ? []
      : [{ item: rng.pick(items), stance: rng.chance(0.9) ? "supports" : "contradicts" }];
  const out: ValueInput[] = [];
  const n = 1 + rng.int(3);
  for (let k = 0; k < n; k += 1) {
    const dim = rng.pick(["revenue", "risk", "demand", "profit", "revenue", "demand"]);
    switch (dim) {
      case "revenue": {
        const basis = rng.chance(0.7) ? "measured" : "estimated";
        out.push({
          dimension: "revenue",
          basis,
          amount: 90 + rng.int(40),
          currency: rng.chance(0.1) ? "EUR" : undefined,
          cites: basis === "measured" ? cite() : [],
          ...(basis === "estimated" ? { low: 80 + rng.int(20), high: 110 + rng.int(20) } : {}),
        } as ValueInput);
        break;
      }
      case "risk":
        out.push({ dimension: "risk", basis: "estimated", amount: 1 + rng.int(5) });
        break;
      case "demand":
        out.push({
          dimension: "demand",
          basis: rng.chance(0.6) ? "measured" : "estimated",
          amount: 40 + rng.int(50),
          cites: cite(),
        });
        break;
      case "profit": {
        if (rng.chance(0.5)) {
          const reward = 500 + rng.int(2000);
          const probability = rng.pick([0.05, 0.1, 0.2]);
          const cost = 50 + rng.int(150);
          const base = out.length;
          out.push({ dimension: "reward", basis: "measured", amount: reward, cites: cite() });
          out.push({ dimension: "probability", basis: "estimated", amount: probability });
          out.push({ dimension: "cost", basis: "measured", amount: cost, cites: cite() });
          out.push({
            dimension: "profit",
            basis: "derived",
            // Now and then a figure that does not equal its calculation, which must not stand.
            amount: rng.chance(0.1)
              ? reward * probability - cost - 25
              : reward * probability - cost,
            inputIndexes: [base, base + 1, base + 2],
            formula: "expected-profit",
          });
        } else {
          out.push({
            dimension: "profit",
            basis: "measured",
            amount: -20 + rng.int(80),
            cites: cite(),
          });
        }
        break;
      }
    }
  }
  return out.map((v) =>
    v.basis === "measured" && (v.cites ?? []).length === 0
      ? { ...v, basis: "estimated" as const, cites: [] }
      : v,
  );
}

/** One random act, drawn from what exists in the state. */
export function randomAct(rng: Rng, state: State): Act {
  const opps = openOpps(state);
  const anyOpp = (): Id =>
    opps.length > 0 ? rng.pick(opps) : rng.pick(ids(state, "opportunities"));
  const kind = rng.int(40);
  if (opps.length === 0 || kind < 3)
    return {
      type: "submit",
      actor: agent(rng.pick(["K1", "K2", "K3", "P", "P1"])),
      strongId: rng.pick(STRONG),
      category: rng.chance(0.85) ? "CAT" : rng.pick(["LOOSE", "SUB", "SUBBANNED"]),
      kind: rng.chance(0.85) ? "full" : "lead",
    };
  const opp = anyOpp();
  const items = ids(state, "items");
  const values = ids(state, "values");
  const challenges = ids(state, "challenges");
  const holds = ids(state, "holds");
  const proposals = ids(state, "proposals").filter((p) => state.proposals[p]?.status === "pending");
  switch (kind) {
    case 3:
    case 4:
    case 5: {
      const subs = ids(state, "submissions").filter(
        (s) =>
          canonicalOf(state, { kind: "submission", id: s }) === canonicalOpportunity(state, opp),
      );
      return {
        type: "attachEvidence",
        actor: agent(rng.pick(["K1", "K2", "K3", "P", "P1", "P2"])),
        opportunity: opp,
        source: rng.pick(SOURCES),
        capturedBy: rng.chance(0.7) ? "platform" : "contributor",
        ...(rng.chance(0.08) ? { rate: { currency: "EUR", usd: rng.pick([1.0, 1.1, 1.2]) } } : {}),
        ...(subs.length > 0 && rng.chance(0.3) ? { submission: rng.pick(subs) } : {}),
        // Round 4: a computation or extract, worked out from items already on record (9.2).
        ...(items.length > 0 && rng.chance(0.15)
          ? { derivedFrom: [rng.pick(items), ...(rng.chance(0.3) ? [rng.pick(items)] : [])] }
          : {}),
      };
    }
    case 6:
    case 7:
    case 8:
      return {
        type: "assess",
        actor: agent(rng.pick(["K1", "K2", "K3", "P", "P1", "P2"])),
        opportunity: opp,
        blind: rng.chance(0.8),
        values: valueInputs(rng, state, opp),
        assumptionCount: rng.int(2),
      };
    case 9:
      return {
        type: "retract",
        actor: someActor(rng),
        assessment: rng.pick(ids(state, "assessments").concat(["none"])),
      };
    case 10:
    case 11:
    case 12: {
      if (items.length === 0) return { type: "advanceTime", actor: SERVICE, days: 1 };
      const platform = items.filter((i) => state.items[i]?.capturedBy === "platform");
      return {
        type: "verify",
        actor: rng.chance(0.2) ? HUMAN : agent(rng.pick(["V1", "V2", "V3", "V4", "P1", "P2"])),
        item: rng.pick(items),
        result: rng.chance(0.55) ? "confirmed" : "refuted",
        check: rng.chance(0.6) ? "independent-source" : "examination",
        ...(platform.length > 0 ? { corroborating: rng.pick(platform) } : {}),
      };
    }
    case 13:
    case 14: {
      // Round 3: a quarter of challenges go to any record, closed ones included, so that a challenge
      // on a closed predecessor of an approved successor is reached (RV2).
      const on = rng.chance(0.25) ? rng.pick(ids(state, "opportunities")) : opp;
      const targets: Act & { type: "raiseChallenge" } = {
        type: "raiseChallenge",
        actor: someActor(rng),
        opportunity: on,
        target:
          rng.chance(0.3) || values.length === 0
            ? { kind: "opportunity", id: on }
            : rng.chance(0.5) && items.length > 0
              ? { kind: "item", id: rng.pick(items) }
              : rng.chance(0.7)
                ? { kind: "value", id: rng.pick(values) }
                : { kind: "assumption", id: rng.pick(ids(state, "assumptions").concat(["U0"])) },
        objection: rng.pick([
          "factual-error",
          "out-of-date",
          "legal-concern",
          "situation-gone",
          "duplicate",
          "factual-error",
        ] as const),
        severity: rng.pick(["note", "material", "blocking", "blocking"] as const),
      };
      return targets;
    }
    case 15:
      return {
        type: "confirmBlocking",
        actor: someActor(rng),
        challenge: rng.pick(challenges.concat(["none"])),
      };
    case 16:
    case 17:
    case 18: {
      const c = rng.pick(challenges.concat(["none"]));
      const ch = state.challenges[c];
      const refuted =
        ch?.sides !== null && ch?.sides !== undefined
          ? ch.sides
              .map((s) => s.split(":"))
              .filter((x) => x[0] === "value")
              .map((x) => state.values[x[1] as Id]?.cites[0]?.item)
              .filter((x): x is Id => x !== undefined)
          : [];
      return {
        type: "resolveChallenge",
        actor: someActor(rng),
        challenge: c,
        resolution: rng.chance(0.5) ? "upheld" : "dismissed",
        ...(refuted.length > 0 ? { refutedItem: rng.pick(refuted) } : {}),
      };
    }
    case 19:
      return {
        type: "withdrawChallenge",
        actor: someActor(rng),
        challenge: rng.pick(challenges.concat(["none"])),
      };
    case 20:
      return { type: "openRequest", actor: someActor(rng), opportunity: opp };
    case 21:
      return {
        type: "closeRequest",
        actor: someActor(rng),
        request: rng.pick(ids(state, "requests").concat(["none"])),
      };
    case 22:
    case 23: {
      const r = rng.next();
      const subs = ids(state, "submissions");
      const subject =
        r < 0.4
          ? { kind: "opportunity" as const, id: opp }
          : r < 0.6 && subs.length > 0
            ? { kind: "submission" as const, id: rng.pick(subs) }
            : r < 0.8
              ? { kind: "source" as const, id: rng.pick(SOURCES) }
              : { kind: "agent" as const, id: rng.pick(AGENTS) };
      return { type: "placeHold", actor: someActor(rng), subject };
    }
    case 24:
      return {
        type: "confirmHold",
        actor: rng.chance(0.7) ? HUMAN : someActor(rng),
        hold: rng.pick(holds.concat(["none"])),
      };
    case 25:
      return { type: "releaseHold", actor: someActor(rng), hold: rng.pick(holds.concat(["none"])) };
    case 26: {
      const subs = ids(state, "submissions");
      if (subs.length === 0 || opps.length < 2)
        return { type: "advanceTime", actor: SERVICE, days: 1 };
      return {
        type: "reassign",
        actor: rng.chance(0.4) ? HUMAN : agent(rng.pick(["R", "R2"])),
        submission: rng.pick(subs),
        to: rng.pick(opps),
      };
    }
    case 27:
      if (opps.length < 2) return { type: "advanceTime", actor: SERVICE, days: 1 };
      return {
        type: "merge",
        actor: rng.chance(0.4) ? HUMAN : agent(rng.pick(["R", "R2"])),
        a: rng.pick(opps),
        b: rng.pick(opps),
      };
    case 28:
      return {
        type: "reverseMerge",
        actor: rng.chance(0.8) ? HUMAN : someActor(rng),
        merge: rng.pick(ids(state, "merges").concat(["none"])),
      };
    case 29:
      return {
        type: "correctCategory",
        actor: rng.chance(0.5) ? HUMAN : agent(rng.pick(["R", "R2"])),
        opportunity: opp,
        category: rng.pick(["CAT", "LOOSE", "BANNED", "SUB", "SUBBANNED"]),
      };
    case 30:
      return {
        type: "triage",
        actor: rng.chance(0.6) ? HUMAN : agent(rng.pick(["R", "R2"])),
        opportunity: opp,
      };
    case 31:
      return { type: "qualify", actor: SERVICE, opportunity: opp };
    case 32:
      return {
        type: "approveExecution",
        actor: HUMAN,
        opportunity: opp,
        ...(rng.chance(0.3) ? { validUntil: state.now + 5 } : {}),
      };
    case 33:
      return { type: "startVenture", actor: SERVICE, opportunity: opp };
    case 34:
      return rng.chance(0.5)
        ? { type: "revoke", actor: rng.chance(0.8) ? HUMAN : someActor(rng), opportunity: opp }
        : {
            type: "reopen",
            actor: rng.chance(0.5) ? HUMAN : agent("R"),
            opportunity: rng.pick(ids(state, "opportunities")),
          };
    case 35:
      return rng.chance(0.5)
        ? {
            type: "reject",
            actor: rng.chance(0.3) ? HUMAN : agent(rng.pick(["R", "R2"])),
            opportunity: opp,
          }
        : { type: "expire", actor: rng.chance(0.5) ? SERVICE : agent("R"), opportunity: opp };
    case 36: {
      const invs = ids(state, "investigations");
      const r = rng.next();
      if (r < 0.3 || invs.length === 0)
        return {
          type: "approveInvestigation",
          actor: rng.chance(0.5) ? HUMAN : agent("ES"),
          opportunity: opp,
        };
      const inv = rng.pick(invs);
      if (r < 0.6)
        return {
          type: "startTask",
          actor: SERVICE,
          investigation: inv,
          name: rng.pick(["t1", "t2"]),
        };
      if (r < 0.8)
        return {
          type: "nameTaskToContinue",
          actor: HUMAN,
          investigation: inv,
          name: rng.pick(["t1", "t2"]),
        };
      return {
        type: "closeInvestigation",
        actor: rng.chance(0.5) ? HUMAN : agent("R"),
        investigation: inv,
      };
    }
    case 37:
      return rng.chance(0.5)
        ? {
            type: "revalidate",
            actor: SERVICE,
            opportunity: opp,
            situationGone: rng.chance(0.5),
            againstItem: items.length > 0 ? rng.pick(items) : "none",
          }
        : { type: "spend", actor: SERVICE, opportunity: opp, amount: 10 };
    case 38:
      if (proposals.length === 0)
        return { type: "advanceTime", actor: SERVICE, days: 1 + rng.int(6) };
      return {
        type: "confirmProposal",
        actor: rng.chance(0.5)
          ? HUMAN
          : agent(rng.pick(["V1", "V2", "V3", "V4", "R", "R2", "P1", "P2", "K3"])),
        proposal: rng.pick(proposals),
      };
    default: {
      const r = rng.next();
      if (r < 0.6) return { type: "advanceTime", actor: SERVICE, days: 1 + rng.int(6) };
      if (r < 0.8)
        return {
          type: "setSource",
          actor: HUMAN,
          source: rng.pick(SOURCES),
          rated: rng.chance(0.8),
          blocked: rng.chance(0.15),
        };
      if (r < 0.88)
        return { type: "setRate", actor: HUMAN, currency: "EUR", usd: rng.pick([1.0, 1.1, 1.2]) };
      if (r < 0.94) {
        const discovered = Object.values(state.opportunities)
          .filter((o) => o.status === "discovered")
          .map((o) => o.id)
          .sort(compareIds);
        if (discovered.length > 0)
          return {
            type: "submitFull",
            actor: agent(rng.pick(["K1", "K2", "K3", "P"])),
            opportunity: rng.pick(discovered),
          };
      }
      return {
        type: "publishProfile",
        actor: rng.chance(0.9) ? HUMAN : someActor(rng),
        category: rng.pick(["CAT", "LOOSE"]),
        profile: {
          ...PROFILE,
          ...(rng.chance(0.3) ? { riskDimensions: [] } : {}),
          thresholds: PROFILE.thresholds.map((t) =>
            t.dimension === "revenue"
              ? { ...t, value: rng.pick([95, 105, 115]) }
              : t.dimension === "risk"
                ? { ...t, value: rng.pick([2, 3, 4]) }
                : t,
          ),
        },
      };
    }
  }
}

/**
 * A starting sequence that takes one opportunity through qualification, and sometimes through
 * approval for execution, so that generated runs reach the later gates. Purely acts: a run is replayed
 * from its acts alone.
 */
export function startingActs(rng: Rng, cfg: Config): Act[] {
  const acts: Act[] = [];
  let state = world();
  const run = (act: Act): void => {
    acts.push(act);
    state = perform(state, cfg, act).state;
  };
  const latest = (col: "opportunities" | "items" | "values"): Id => ids(state, col).at(-1) as Id;
  const count = rng.chance(0.3) ? 0 : rng.chance(0.7) ? 1 : 2;
  for (let k = 0; k < count; k += 1) {
    run({
      type: "submit",
      actor: agent(k === 0 ? "K1" : "K3"),
      strongId: `q${k}`,
      category: "CAT",
      kind: "full",
    });
    const x = latest("opportunities");
    run({ type: "triage", actor: HUMAN, opportunity: x });
    run({
      type: "attachEvidence",
      actor: agent("K2"),
      opportunity: x,
      source: "S1",
      capturedBy: "platform",
    });
    const good = latest("items");
    run({
      type: "attachEvidence",
      actor: agent(k === 0 ? "K3" : "K1"),
      opportunity: x,
      source: "S2",
      capturedBy: "platform",
    });
    const corroborating = latest("items");
    run({
      type: "verify",
      actor: agent(rng.pick(["V2", "V4"])),
      item: good,
      result: "confirmed",
      check: "independent-source",
      corroborating,
    });
    run({
      type: "assess",
      actor: agent("K2"),
      opportunity: x,
      blind: true,
      values: [
        {
          dimension: "revenue",
          basis: "measured",
          amount: 115 + rng.int(15),
          cites: [{ item: good, stance: "supports" }],
        },
        { dimension: "risk", basis: "estimated", amount: 1 + rng.int(2) },
        {
          dimension: "profit",
          basis: "measured",
          amount: 20 + rng.int(40),
          cites: [{ item: good, stance: "supports" }],
        },
        {
          dimension: "demand",
          basis: "measured",
          amount: 70 + rng.int(20),
          cites: [{ item: good, stance: "supports" }],
        },
      ],
    });
    run({ type: "qualify", actor: SERVICE, opportunity: x });
    if (rng.chance(0.6)) run({ type: "approveExecution", actor: HUMAN, opportunity: x });
  }
  // Lineage (R1, R9): a record with an objection is closed and resubmitted, possibly over several
  // generations, and the successor is merged into another record, or another record into it.
  if (rng.chance(0.5)) {
    const strongId = rng.pick(STRONG);
    const objection = (opp: Id): void => {
      const r = rng.next();
      if (r < 0.4)
        run({
          type: "raiseChallenge",
          actor: agent(rng.pick(["V1", "V4"])),
          opportunity: opp,
          target: { kind: "opportunity", id: opp },
          objection: "factual-error",
          severity: "blocking",
        });
      else if (r < 0.7) run({ type: "openRequest", actor: agent("R2"), opportunity: opp });
      else
        run({ type: "placeHold", actor: agent("V1"), subject: { kind: "opportunity", id: opp } });
    };
    run({ type: "submit", actor: agent("K3"), strongId, category: "CAT", kind: "full" });
    let z = latest("opportunities");
    run({ type: "triage", actor: HUMAN, opportunity: z });
    objection(z);
    for (let g = 0; g < 1 + rng.int(3); g += 1) {
      run({
        type: rng.chance(0.5) ? "reject" : "expire",
        actor: rng.chance(0.5) ? HUMAN : agent("R"),
        opportunity: z,
      });
      run({
        type: "submit",
        actor: agent(rng.pick(["K2", "K3"])),
        strongId,
        category: "CAT",
        kind: "full",
      });
      z = latest("opportunities");
      run({ type: "triage", actor: HUMAN, opportunity: z });
    }
    const other = ids(state, "opportunities").find(
      (o) =>
        o !== z && ["under-review", "submitted"].includes(state.opportunities[o]?.status ?? ""),
    );
    if (other !== undefined)
      run({ type: "merge", actor: rng.chance(0.5) ? HUMAN : agent("R2"), a: other, b: z });
  }
  // Round 3, directed: paths that random acts did not reach in round 2.
  // RV4: a predecessor with an objection is closed, a successor is created and closed, then the
  // predecessor is reopened and merged into an earlier record while the successor exists.
  if (rng.chance(0.35)) {
    run({ type: "submit", actor: agent("K1"), strongId: "w0", category: "CAT", kind: "full" });
    const w = latest("opportunities");
    run({ type: "triage", actor: HUMAN, opportunity: w });
    run({ type: "advanceTime", actor: SERVICE, days: 1 });
    run({ type: "submit", actor: agent("K3"), strongId: "x0", category: "CAT", kind: "full" });
    const x = latest("opportunities");
    run({ type: "triage", actor: HUMAN, opportunity: x });
    run({
      type: "raiseChallenge",
      actor: agent("V1"),
      opportunity: x,
      target: { kind: "opportunity", id: x },
      objection: "factual-error",
      severity: "blocking",
    });
    run({ type: "reject", actor: agent("R"), opportunity: x });
    run({ type: "submit", actor: agent("K3"), strongId: "x0", category: "CAT", kind: "full" });
    const z = latest("opportunities");
    run({ type: "triage", actor: HUMAN, opportunity: z });
    run({ type: "reject", actor: agent("R"), opportunity: z });
    run({ type: "reopen", actor: agent("R2"), opportunity: x });
    run({ type: "merge", actor: rng.chance(0.5) ? HUMAN : agent("R2"), a: w, b: x });
    if (rng.chance(0.5)) run({ type: "reopen", actor: HUMAN, opportunity: z });
  }
  // RV2: an approved successor, and a challenge on its closed predecessor.
  if (rng.chance(0.35)) {
    const sid = "z0";
    run({ type: "submit", actor: agent("K3"), strongId: sid, category: "CAT", kind: "full" });
    const z = latest("opportunities");
    run({ type: "triage", actor: HUMAN, opportunity: z });
    run({ type: "reject", actor: agent("R"), opportunity: z });
    run({ type: "submit", actor: agent("K3"), strongId: sid, category: "CAT", kind: "full" });
    const w = latest("opportunities");
    run({ type: "triage", actor: HUMAN, opportunity: w });
    run({
      type: "attachEvidence",
      actor: agent("K2"),
      opportunity: w,
      source: "S1",
      capturedBy: "platform",
    });
    const good = latest("items");
    run({
      type: "attachEvidence",
      actor: agent("K1"),
      opportunity: w,
      source: "S2",
      capturedBy: "platform",
    });
    const corroborating = latest("items");
    run({
      type: "verify",
      actor: agent("V4"),
      item: good,
      result: "confirmed",
      check: "independent-source",
      corroborating,
    });
    run({
      type: "assess",
      actor: agent("K2"),
      opportunity: w,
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
    run({ type: "qualify", actor: SERVICE, opportunity: w });
    run({ type: "approveExecution", actor: HUMAN, opportunity: w });
    run({
      type: "raiseChallenge",
      actor: agent("V1"),
      opportunity: z,
      target: { kind: "opportunity", id: z },
      objection: rng.pick(["factual-error", "situation-gone"] as const),
      severity: "blocking",
    });
  }
  // N15: an approval whose period of validity ends before the start is attempted.
  if (rng.chance(0.3)) {
    const w = ids(state, "opportunities")
      .filter((o) => state.opportunities[o]?.status === "qualified")
      .at(-1);
    if (w !== undefined) {
      run({ type: "approveExecution", actor: HUMAN, opportunity: w, validUntil: state.now + 1 });
      run({ type: "advanceTime", actor: SERVICE, days: 2 });
      run({ type: "startVenture", actor: SERVICE, opportunity: w });
    }
  }
  // RV5: a risk dissent, and a profile under which the same value would be only an estimate.
  if (rng.chance(0.3)) {
    run({ type: "submit", actor: agent("K1"), strongId: "c0", category: "CAT", kind: "full" });
    const c = latest("opportunities");
    run({ type: "triage", actor: HUMAN, opportunity: c });
    run({
      type: "assess",
      actor: agent("P1"),
      opportunity: c,
      blind: true,
      values: [{ dimension: "risk", basis: "estimated", amount: 4 }],
    });
    run({
      type: "publishProfile",
      actor: HUMAN,
      category: "LOOSE",
      profile: { ...PROFILE, riskDimensions: [] },
    });
    run({ type: "correctCategory", actor: agent("R"), opportunity: c, category: "LOOSE" });
  }
  // RV6: a hold on an agent that submitted an opportunity, or on that opportunity.
  if (rng.chance(0.25)) {
    run({ type: "submit", actor: agent("P1"), strongId: "p0", category: "CAT", kind: "full" });
    const y = latest("opportunities");
    run({ type: "triage", actor: HUMAN, opportunity: y });
    run({
      type: "placeHold",
      actor: agent("V1"),
      subject: rng.chance(0.5) ? { kind: "agent", id: "P1" } : { kind: "opportunity", id: y },
    });
  }
  // RV7: a blocking possible duplicate against a record still in triage.
  if (rng.chance(0.25)) {
    run({ type: "submit", actor: agent("K1"), strongId: "d0", category: "CAT", kind: "full" });
    const a = latest("opportunities");
    run({ type: "triage", actor: HUMAN, opportunity: a });
    run({ type: "advanceTime", actor: SERVICE, days: 1 });
    // The identifier in another category tree: the service raises the possible duplicate (8.3).
    run({ type: "submit", actor: agent("K2"), strongId: "d0", category: "LOOSE", kind: "full" });
    void a;
  }
  return acts;
}

export interface RunResult {
  seed: number;
  policy: Policy;
  mechanism: Mechanism["name"];
  steps: number;
  applied: number;
  violations: (Violation & { step: number })[];
  acts: Act[];
}

/** Replays a fixed sequence of acts and returns the violations, step by step. */
export function replay(
  cfg: Config,
  acts: Act[],
  seed: number,
  determinismEvery = 10,
): RunResult["violations"] {
  let state = world();
  const out: RunResult["violations"] = [];
  acts.forEach((act, step) => {
    let r;
    try {
      r = perform(state, cfg, act);
    } catch (e) {
      out.push({ step, invariant: "INV-CRASH the model threw", detail: (e as Error).message });
      return;
    }
    for (const v of checkStep(state, r.state, cfg, act, r.outcome)) out.push({ ...v, step });
    if (cfg.mechanism.name === "reference")
      for (const v of checkDifferential(r.state, cfg)) out.push({ ...v, step });
    if (determinismEvery > 0 && step % determinismEvery === 0)
      for (const v of checkDeterminism(r.state, cfg, seed + step)) out.push({ ...v, step });
    state = r.state;
  });
  return out;
}

export function generatedRun(
  mechanism: Mechanism,
  seed: number,
  steps: number,
  policy?: Policy,
): RunResult {
  const rng = new Rng(seed);
  const pol = policy ?? samplePolicy(rng);
  const cfg: Config = { mechanism, policy: pol };
  const start = startingActs(rng, cfg);
  let state = world();
  const acts: Act[] = [];
  const violations: RunResult["violations"] = [];
  let applied = 0;
  for (let step = 0; step < steps + start.length; step += 1) {
    const act = step < start.length ? (start[step] as Act) : randomAct(rng, state);
    acts.push(act);
    let r;
    try {
      r = perform(state, cfg, act);
    } catch (e) {
      violations.push({
        step,
        invariant: "INV-CRASH the model threw",
        detail: (e as Error).message,
      });
      break;
    }
    if (r.outcome.kind === "applied") applied += 1;
    for (const v of checkStep(state, r.state, cfg, act, r.outcome)) violations.push({ ...v, step });
    if (cfg.mechanism.name === "reference")
      for (const v of checkDifferential(r.state, cfg)) violations.push({ ...v, step });
    if (step % 10 === 0)
      for (const v of checkDeterminism(r.state, cfg, seed + step)) violations.push({ ...v, step });
    state = r.state;
  }
  return { seed, policy: pol, mechanism: mechanism.name, steps, applied, violations, acts };
}

/** Shrinks a failing sequence by removing acts while the same invariant still fails. */
export function shrink(cfg: Config, acts: Act[], invariant: string, seed: number): Act[] {
  let current = acts.slice(
    0,
    Math.max(
      ...replay(cfg, acts, seed, 0)
        .filter((v) => v.invariant === invariant)
        .map((v) => v.step),
    ) + 1,
  );
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = current.length - 1; i >= 0; i -= 1) {
      const candidate = current.filter((_, j) => j !== i);
      if (replay(cfg, candidate, seed, 0).some((v) => v.invariant === invariant)) {
        current = candidate;
        changed = true;
      }
    }
  }
  return current;
}
