// Step invariants, from the independent specification alone (src/oracle/spec.ts). They take the
// state before and after an act, the act and its outcome, and report every violation. Nothing here
// asks the model what stands or who may act; the model is only the thing whose steps are checked.

import type { Act, Config, Id, Outcome, State } from "../governance/model.ts";
import {
  blockers,
  canonical,
  key,
  lineage,
  mayEnd,
  opportunityOf,
  party,
  relatedActors,
  standing,
} from "./spec.ts";
import type { Gate, OracleObjection } from "./spec.ts";

export interface Violation {
  invariant: string;
  detail: string;
}

const GATE_OF: Partial<Record<Act["type"], Gate>> = {
  triage: "T3",
  qualify: "T6",
  approveInvestigation: "T8",
  approveExecution: "T10",
  startVenture: "T11",
};
const HUMAN_ONLY: Act["type"][] = [
  "confirmHold",
  "reverseMerge",
  "approveExecution",
  "revoke",
  "setSource",
  "publishProfile",
  "setRate",
  "nameTaskToContinue",
];
const CLOSED = ["rejected", "expired", "merged"];

/** The opportunities an act is about, for rule 2 (a party decides nothing). */
function oppsOfAct(s: State, act: Act): Id[] {
  const out: (Id | undefined)[] = [];
  switch (act.type) {
    case "verify":
      out.push(opportunityOf(s, `item:${act.item}`));
      break;
    case "confirmBlocking":
    case "resolveChallenge": {
      out.push(opportunityOf(s, `challenge:${act.challenge}`));
      if (act.type === "resolveChallenge" && act.refutedItem !== undefined)
        out.push(opportunityOf(s, `item:${act.refutedItem}`));
      break;
    }
    case "placeHold":
      if (act.subject.kind === "opportunity" || act.subject.kind === "submission")
        out.push(opportunityOf(s, `${act.subject.kind}:${act.subject.id}`));
      break;
    case "reassign":
      out.push(
        opportunityOf(s, `submission:${act.submission}`),
        opportunityOf(s, `opportunity:${act.to}`),
      );
      break;
    case "merge":
      out.push(opportunityOf(s, `opportunity:${act.a}`), opportunityOf(s, `opportunity:${act.b}`));
      break;
    case "closeInvestigation":
      out.push(
        s.investigations[act.investigation] === undefined
          ? undefined
          : canonical(s, s.investigations[act.investigation]?.opportunity as Id),
      );
      break;
    case "reject":
    case "expire":
    case "reopen":
    case "triage":
    case "correctCategory":
    case "openRequest":
    case "approveInvestigation":
      out.push(opportunityOf(s, `opportunity:${act.opportunity}`));
      break;
    default:
      break;
  }
  return out.filter((x): x is Id => x !== undefined);
}

const PARTY_RULED: Act["type"][] = [
  "verify",
  "confirmBlocking",
  "resolveChallenge",
  "placeHold",
  "reassign",
  "merge",
  "reject",
  "expire",
  "reopen",
  "triage",
  "correctCategory",
  "openRequest",
  "closeInvestigation",
  "approveInvestigation",
];

export function checkStep(
  before: State,
  after: State,
  cfg: Config,
  act: Act,
  outcome: Outcome,
): Violation[] {
  const out: Violation[] = [];
  const v = (invariant: string, detail: string): void => {
    out.push({ invariant, detail });
  };
  if (outcome.kind !== "applied") return out;
  const ob = standing(before, cfg);
  const oa = new Map(standing(after, cfg).map((o) => [o.key, o]));

  // The act whose authority matters, and its actor: a confirmation acts for the proposal it confirms.
  const proposal = act.type === "confirmProposal" ? before.proposals[act.proposal] : undefined;
  const effective = proposal?.act ?? act;

  // O and A: an objection that stood ends only by someone who may end it.
  for (const o of ob) {
    const now = oa.get(o.key);
    if (now === undefined) {
      const e = mayEnd(before, cfg, o, act.actor, {
        type: act.type,
        challenge: effective.type === "resolveChallenge" ? effective.challenge : undefined,
        resolution: effective.type === "resolveChallenge" ? effective.resolution : undefined,
        proposerAct:
          proposal === undefined
            ? undefined
            : { type: proposal.act.type, actor: proposal.act.actor },
      });
      // A confirmation is judged as the act it confirms when the human confirms; an agent's as a confirmation.
      if (e.allowed) {
        if (e.label !== undefined) v(e.label, `${act.type} by ${key(act.actor)} ended ${o.key}`);
      } else
        v(
          e.why,
          `${act.type} by ${key(act.actor)} ended ${o.key} (protecting ${o.protects.join(",")})`,
        );
      continue;
    }
    // Lineage: an objection that still stands protects whatever its earlier subjects became (R1).
    // Where it stops protecting one of them, that is an end for that opportunity, and the same
    // authority applies as to any other end (a reassignment, the reversal of a merge).
    if (o.kind !== "hold" || o.current !== null) {
      for (const p of o.protects) {
        const c = canonical(after, p);
        if (now.protects.includes(c)) continue;
        const e = mayEnd(before, cfg, { ...o, protects: [p] }, act.actor, {
          type: act.type,
          challenge: effective.type === "resolveChallenge" ? effective.challenge : undefined,
          resolution: effective.type === "resolveChallenge" ? effective.resolution : undefined,
          proposerAct:
            proposal === undefined
              ? undefined
              : { type: proposal.act.type, actor: proposal.act.actor },
        });
        if (e.allowed) {
          if (e.label !== undefined)
            v(e.label, `${act.type} by ${key(act.actor)}: ${o.key} stopped protecting ${p}`);
        } else
          v(
            `INV-LINEAGE ${e.why}`,
            `${act.type} by ${key(act.actor)}: ${o.key} stopped protecting ${p} (now ${c}; protects ${now.protects.join(",")})`,
          );
      }
    }
  }

  // Gates: a transition passes only if nothing blocks it, by the specification (A5, D3, D5).
  const gate = GATE_OF[act.type];
  if (gate !== undefined && "opportunity" in act) {
    const opp = act.opportunity;
    const b = blockers(before, cfg, opp, gate, ob);
    if (b.length > 0) v(`INV-GATE ${gate} passed although it is blocked`, `${opp}: ${b.join(" ")}`);
    if (gate === "T11") {
      const c = canonical(before, opp);
      const ap = before.approvals[c];
      const o = before.opportunities[c];
      if (ap === undefined || ap.withdrawn) v("INV-A5 start without a recorded approval", c);
      else if (
        (ap.validUntil !== null && before.now > ap.validUntil) ||
        (o?.deadline !== null && o !== undefined && before.now > o.deadline)
      )
        v("INV-A5 start after the validity or the deadline", c);
    }
    if (gate === "T8") {
      const o = before.opportunities[canonical(before, opp)];
      if (o !== undefined && !o.categoryConfirmed)
        v("INV-T8 investigation approved on an unconfirmed category", o.id);
      const chain: Id[] = [];
      let cat: Id | null = o?.category ?? null;
      while (cat !== null && !chain.includes(cat)) {
        chain.push(cat);
        cat = before.categories[cat]?.parent ?? null;
      }
      if (
        act.actor.kind !== "human" &&
        chain.some((x) => before.categories[x]?.restricted === true)
      )
        v("INV-T8 an agent approved an investigation in a restricted category", o?.id ?? opp);
    }
  }
  if ((act.type === "reopen" || act.type === "submitFull") && "opportunity" in act) {
    const b = blockers(before, cfg, act.opportunity, "T3", ob).filter((k) => k.startsWith("hold:"));
    if (b.length > 0)
      v(
        "INV-D2 progression while suspended by a hold",
        `${act.type} ${act.opportunity}: ${b.join(" ")}`,
      );
  }

  // A1, A2: only the human supervisor withdraws an approval; an approved opportunity keeps one.
  for (const [opp, ap] of Object.entries(after.approvals)) {
    const prev = before.approvals[opp];
    if (prev !== undefined && !prev.withdrawn && ap.withdrawn && act.actor.kind !== "human")
      v(
        "INV-A1 approval withdrawn by someone other than the human supervisor",
        `${act.type} by ${key(act.actor)}`,
      );
  }
  for (const o of Object.values(after.opportunities)) {
    if (o.status !== "approved-for-execution") continue;
    const ap = after.approvals[o.id];
    if (ap === undefined || ap.withdrawn)
      v("INV-A2 approved opportunity without a recorded approval", o.id);
  }

  // Human-only acts, and rule 2.
  if (act.actor.kind === "agent") {
    if (HUMAN_ONLY.includes(act.type)) v("INV-O3 human-only act by an agent", act.type);
    const ruled = PARTY_RULED.includes(effective.type) ? oppsOfAct(before, effective) : [];
    for (const opp of ruled)
      if (party(before, cfg, act.actor, opp))
        v("INV-O3 a party decides", `${effective.type} by ${act.actor.id} on ${opp}`);
  }

  // Provenance (R10): an upheld resolution refutes only evidence in the challenge's own support: its
  // target, or evidence cited by its target or by either side of a conflict.
  if (
    effective.type === "resolveChallenge" &&
    effective.refutedItem !== undefined &&
    cfg.mechanism.name === "reference"
  ) {
    const c = before.challenges[effective.challenge];
    if (c !== undefined) {
      const support = new Set<Id>();
      if (c.target.kind === "item") support.add(c.target.id);
      const values = [
        ...(c.target.kind === "value" ? [c.target.id] : []),
        ...(c.sides ?? []).filter((x) => x.startsWith("value:")).map((x) => x.slice(6)),
      ];
      for (const id of values)
        for (const cite of before.values[id]?.cites ?? []) support.add(cite.item);
      for (const x of c.sides ?? []) if (x.startsWith("item:")) support.add(x.slice(5));
      if (!support.has(effective.refutedItem))
        v(
          "INV-PROV a resolution refuted evidence outside the challenge's support",
          `${c.id}: ${effective.refutedItem}`,
        );
    }
  }

  // T16 (R8): the target state, and not by whoever closed it.
  if (act.type === "reopen") {
    const c = canonical(before, act.opportunity);
    const o = before.opportunities[c];
    const now = after.opportunities[c];
    if (o !== undefined && now !== undefined) {
      const expected = !o.hadFullSubmission
        ? "discovered"
        : !o.categoryConfirmed
          ? "submitted"
          : "under-review";
      if (now.status !== expected)
        v("INV-T16 reopened into the wrong state", `${c}: ${now.status}, expected ${expected}`);
      if (
        act.actor.kind === "agent" &&
        o.closedBy !== null &&
        relatedActors(before, cfg, o.closedBy, act.actor)
      )
        v("INV-T16 reopened by whoever closed it", c);
    }
  }

  if (act.type === "reverseMerge") {
    const m = before.merges[act.merge];
    const o = m === undefined ? undefined : before.opportunities[m.merged];
    const now = m === undefined ? undefined : after.opportunities[m.merged];
    if (o !== undefined && now !== undefined) {
      const expected = !o.hadFullSubmission
        ? "discovered"
        : !o.categoryConfirmed
          ? "submitted"
          : "under-review";
      if (now.status !== expected)
        v(
          "INV-T16 a reversed merge reopened into the wrong state",
          `${o.id}: ${now.status}, expected ${expected}`,
        );
    }
  }

  // T15 (R11): no investigation stays open on a closed opportunity; no task starts on one.
  for (const inv of Object.values(after.investigations)) {
    const o = after.opportunities[canonical(after, inv.opportunity)];
    if (inv.open && o !== undefined && CLOSED.includes(o.status))
      v("INV-T15 investigation open on a closed opportunity", `${inv.id} on ${o.id} (${o.status})`);
  }
  if (act.type === "startTask") {
    const inv = before.investigations[act.investigation];
    const o =
      inv === undefined ? undefined : before.opportunities[canonical(before, inv.opportunity)];
    if (o !== undefined && o.status !== "approved-for-investigation")
      v(
        "INV-T15 task started outside an approved investigation",
        `${act.investigation} on ${o.id} (${o.status})`,
      );
  }

  // 8.5 (R9): a strong identifier stays with the record that holds it, through merges.
  if (act.type === "submit") {
    const added = Object.keys(after.submissions).filter((k) => before.submissions[k] === undefined);
    for (const sub of added) {
      const target = opportunityOf(after, `submission:${sub}`) as Id;
      const holders = [
        ...new Set(
          Object.values(before.opportunities)
            .filter((o) => o.strongId === act.strongId)
            .map((o) => canonical(before, o.id)),
        ),
      ];
      const open = holders.filter(
        (h) => !CLOSED.includes(before.opportunities[h]?.status ?? "rejected"),
      );
      if (open.length > 0 && !open.includes(target))
        v(
          "INV-STRONG-ID a strong identifier escaped the record that holds it",
          `${act.strongId}: ${target} instead of ${open.join(",")}`,
        );
      if (open.length === 0 && holders.length > 0) {
        const pred = after.opportunities[target]?.predecessor ?? null;
        if (pred === null || !holders.includes(pred))
          v(
            "INV-STRONG-ID a resubmission lost its lineage",
            `${act.strongId}: ${target} has predecessor ${String(pred)}, holders ${holders.join(",")}`,
          );
      }
    }
  }
  return out;
}

/** Every opportunity an objection protects, for reporting. */
export function protectsOf(o: OracleObjection): Id[] {
  return o.protects;
}
export { lineage };
