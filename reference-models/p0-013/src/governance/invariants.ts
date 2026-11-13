// Invariants checked after every step of a generated run. They are written against the whole
// state (a global oracle), not against the mechanism's own touched set, so that a gap in the
// mechanism shows up as a violation instead of agreeing with itself.

import {
  allowedEnds,
  approvalActionable,
  canonicalOpportunity,
  compareIds,
  evaluateGate,
  isParty,
  objections,
  suspended,
} from "./model.ts";
import type { Act, Config, ObjectionRecord, Outcome, State } from "./model.ts";

export interface Violation {
  invariant: string;
  detail: string;
}

const PROGRESSION: Act["type"][] = [
  "triage",
  "qualify",
  "approveExecution",
  "startVenture",
  "approveInvestigation",
  "reopen",
  "submitFull",
];

function keyset(xs: ObjectionRecord[]): Map<string, ObjectionRecord> {
  return new Map(xs.map((x) => [x.key, x]));
}

/** Every invariant that must hold for one step. Policy consequences are reported under their own names. */
export function checkStep(
  before: State,
  after: State,
  cfg: Config,
  act: Act,
  outcome: Outcome,
): Violation[] {
  const out: Violation[] = [];
  const was = keyset(objections(before, cfg));
  const now = keyset(objections(after, cfg));
  const lost = [...was.values()].filter(
    (o) => !now.has(o.key) && !allowedEnds(before, cfg, act, o),
  );

  // O-integrity: no act of one agent, of the service, or of time takes an objection away.
  if (outcome.kind === "applied" && lost.length > 0) {
    if (act.actor.kind === "agent" && act.type !== "confirmProposal") {
      out.push({
        invariant:
          cfg.policy.od30 === "a"
            ? "POLICY:OD-30(a) one agent removes an objection"
            : "INV-O single agent removes an objection",
        detail: `${act.type} by ${act.actor.id} removed ${lost.map((o) => o.key).join(" ")}`,
      });
    }
    if (act.actor.kind === "agent" && act.type === "confirmProposal") {
      out.push({
        invariant: "POLICY:OD-30(b) two agents remove an objection",
        detail: `confirmation by ${act.actor.id} removed ${lost.map((o) => o.key).join(" ")}`,
      });
    }
    if (act.actor.kind === "service" || act.type === "advanceTime") {
      out.push({
        invariant: "INV-O service or time removes an objection",
        detail: `${act.type} removed ${lost.map((o) => o.key).join(" ")}`,
      });
    }
  }

  // A1: an approval is withdrawn only by the human supervisor.
  for (const [opp, ap] of Object.entries(after.approvals)) {
    const prev = before.approvals[opp];
    if (prev !== undefined && !prev.withdrawn && ap.withdrawn && act.actor.kind !== "human") {
      out.push({
        invariant: "INV-A1 approval withdrawn by someone other than the human supervisor",
        detail: `${act.type} by ${act.actor.kind}`,
      });
    }
  }

  // A1, A2: an opportunity approved for execution keeps its approval recorded, blocked or not.
  for (const o of Object.values(after.opportunities)) {
    if (o.status === "approved-for-execution") {
      const ap = after.approvals[o.id];
      if (ap === undefined || ap.withdrawn)
        out.push({
          invariant: "INV-A2 approved opportunity without a recorded approval",
          detail: o.id,
        });
    }
  }

  // A5, A6: a start happens only if the approval is actionable at that moment, evaluated from the records.
  if (act.type === "startVenture" && outcome.kind === "applied") {
    const s = approvalActionable(before, cfg, act.opportunity);
    if (!s.actionable)
      out.push({
        invariant: "INV-A5 start on an approval that was not actionable",
        detail: s.blocks.join(" "),
      });
    const blocking = [...was.values()].filter(
      (o) =>
        o.subjects.includes(canonicalOpportunity(before, act.opportunity)) &&
        (o.kind === "risk-dissent" || o.kind === "fact-dissent" || o.kind === "request"),
    );
    if (blocking.length > 0)
      out.push({
        invariant: "INV-A2 start while an objection stands",
        detail: blocking.map((o) => o.key).join(" "),
      });
  }

  // Decision 2: a provisional hold suspends progression at once.
  if (PROGRESSION.includes(act.type) && outcome.kind === "applied" && "opportunity" in act) {
    const opp = (act as { opportunity: string }).opportunity;
    const relevant =
      act.type === "reopen" || act.type === "submitFull" ? !cfg.mechanism.holdIgnoresT2T16 : true;
    if (relevant && suspended(before, cfg, opp))
      out.push({
        invariant: "INV-D2 progression while suspended by a hold",
        detail: `${act.type} on ${opp}`,
      });
  }

  // O3: authority. Acts that only the human supervisor may take; and rule 2.
  if (outcome.kind === "applied" && act.actor.kind === "agent") {
    if (
      [
        "confirmHold",
        "reverseMerge",
        "approveExecution",
        "revoke",
        "setSource",
        "publishProfile",
        "setRate",
        "nameTaskToContinue",
      ].includes(act.type)
    ) {
      out.push({ invariant: "INV-O3 human-only act by an agent", detail: act.type });
    }
    if (act.type === "resolveChallenge") {
      const c = before.challenges[act.challenge];
      if (c !== undefined) {
        if (isParty(before, act.actor, c.opportunity))
          out.push({ invariant: "INV-O3 party resolves a challenge", detail: c.id });
        if (c.objection === "legal-concern")
          out.push({ invariant: "INV-O3 agent resolves a legal concern", detail: c.id });
        if (
          before.opportunities[canonicalOpportunity(before, c.opportunity)]?.status ===
          "approved-for-execution"
        ) {
          out.push({
            invariant: "INV-O3 agent resolves a challenge on an approved opportunity",
            detail: c.id,
          });
        }
      }
    }
  }

  // O2, M12: a standing fact or risk dissent blocks its dimension (reference mechanism only).
  if (!cfg.mechanism.dissentBlocksOnlyIfUsed) {
    for (const o of now.values()) {
      if (o.kind !== "risk-dissent" && o.kind !== "fact-dissent") continue;
      const dim = after.values[o.key.slice(6)]?.dimension;
      for (const opp of o.subjects) {
        const op = after.opportunities[opp];
        if (op === undefined || canonicalOpportunity(after, opp) !== opp) continue;
        const gate = evaluateGate(after, cfg, opp, "qualification");
        if (!gate.blocks.includes(`dissent:${dim}`))
          out.push({
            invariant: "INV-O2 standing dissent does not block",
            detail: `${o.key} on ${opp}`,
          });
      }
    }
  }
  return out;
}

/** O10: the same records give the same objections and gate results, whatever order they were inserted in. */
export function checkDeterminism(state: State, cfg: Config, shuffleSeed: number): Violation[] {
  const shuffled = shuffleState(state, shuffleSeed);
  const a = objections(state, cfg)
    .map((o) => `${o.key}@${o.subjects.join(",")}`)
    .sort();
  const b = objections(shuffled, cfg)
    .map((o) => `${o.key}@${o.subjects.join(",")}`)
    .sort();
  const out: Violation[] = [];
  if (a.join("|") !== b.join("|"))
    out.push({
      invariant: "INV-O10 objections depend on insertion order",
      detail: `${a.length} against ${b.length}`,
    });
  for (const id of Object.keys(state.opportunities).sort(compareIds)) {
    const g1 = evaluateGate(state, cfg, id, "execution").blocks.slice().sort().join(" ");
    const g2 = evaluateGate(shuffled, cfg, id, "execution").blocks.slice().sort().join(" ");
    if (g1 !== g2)
      out.push({
        invariant: "INV-O10 gate depends on insertion order",
        detail: `${id}: ${g1} / ${g2}`,
      });
  }
  return out;
}

function shuffleState(state: State, seed: number): State {
  const s = structuredClone(state);
  let x = seed >>> 0 || 1;
  const rand = (): number => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
  for (const key of Object.keys(s) as (keyof State)[]) {
    const col = s[key];
    if (col === null || typeof col !== "object" || Array.isArray(col)) continue;
    const entries = Object.entries(col as Record<string, unknown>);
    for (let i = entries.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      [entries[i], entries[j]] = [entries[j] as [string, unknown], entries[i] as [string, unknown]];
    }
    (s as unknown as Record<string, unknown>)[key] = Object.fromEntries(entries);
  }
  return s;
}
