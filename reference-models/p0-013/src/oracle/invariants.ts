// Step invariants, from the independent specification alone (src/oracle/spec.ts). They take the
// state before and after an act, the act and its outcome, and report every violation. Nothing here
// asks the model what stands or who may act; the model is only the thing whose steps are checked.

import type { Act, Config, Id, Outcome, State, Verification } from "../governance/model.ts";
import {
  blockers,
  canonical,
  key,
  lineage,
  dependentsOf,
  mayEnd,
  opportunityOf,
  party,
  relatedActors,
  level,
  standing,
  substanceApplied,
  valueStands,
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
      // Rule 2 over everything the challenge stands against, through lineage (round 3).
      const o = opportunityOf(s, `challenge:${act.challenge}`);
      if (o !== undefined) out.push(...lineage(s, o));
      if (act.type === "resolveChallenge" && act.refutedItem !== undefined)
        out.push(opportunityOf(s, `item:${act.refutedItem}`));
      break;
    }
    case "placeHold":
      if (act.subject.kind === "opportunity" || act.subject.kind === "submission")
        out.push(opportunityOf(s, `${act.subject.kind}:${act.subject.id}`));
      break;
    case "releaseHold": {
      // Rule 2 (13.5): "place or release a hold on it": every opportunity the hold protects (RV6).
      const h = s.holds[act.hold];
      if (h === undefined) break;
      if (h.subject.kind === "opportunity" || h.subject.kind === "submission") {
        const o = opportunityOf(s, `${h.subject.kind}:${h.subject.id}`);
        if (o !== undefined) out.push(...lineage(s, o));
      } else out.push(...dependentsOf(s, h.subject));
      break;
    }
    case "closeRequest":
      out.push(opportunityOf(s, `request:${act.request}`));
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
  "releaseHold",
  "closeRequest",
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

  const details = {
    type: act.type === "confirmProposal" && act.actor.kind === "human" ? effective.type : act.type,
    challenge: effective.type === "resolveChallenge" ? effective.challenge : undefined,
    resolution: effective.type === "resolveChallenge" ? effective.resolution : undefined,
    refutedItem: effective.type === "resolveChallenge" ? effective.refutedItem : undefined,
    a: effective.type === "merge" ? effective.a : undefined,
    b: effective.type === "merge" ? effective.b : undefined,
    proposerAct:
      proposal === undefined ? undefined : { type: proposal.act.type, actor: proposal.act.actor },
  };

  // O and A: an objection that stood ends only by someone who may end it.
  for (const o of ob) {
    const now = oa.get(o.key);
    if (now === undefined) {
      const e = mayEnd(before, cfg, o, act.actor, details, after);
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
    // Blocking effect (RV5): an objection that still stands but no longer blocks a gate it blocked
    // has had something taken away, as surely as if it had ended (13.5 rule 4: "the category, and so
    // the profile, under which it is measured").
    const lostGates = o.blocks.filter((g) => !now.blocks.includes(g));
    if (lostGates.length > 0) {
      const e = mayEnd(before, cfg, o, act.actor, details, after);
      if (e.allowed) {
        if (e.label !== undefined)
          v(
            e.label,
            `${act.type} by ${key(act.actor)}: ${o.key} no longer blocks ${lostGates.join(",")}`,
          );
      } else
        v(
          `INV-BLOCKS ${e.why}`,
          `${act.type} by ${key(act.actor)}: ${o.key} (${o.kind} -> ${now.kind}) no longer blocks ${lostGates.join(",")}`,
        );
    }
    // Lineage: an objection that still stands protects whatever its earlier subjects became (R1).
    // Where it stops protecting one of them, that is an end for that opportunity, and the same
    // authority applies as to any other end (a reassignment, the reversal of a merge).
    if (o.kind !== "hold" || o.current !== null) {
      for (const p of o.protects) {
        const c = canonical(after, p);
        if (now.protects.includes(c)) continue;
        const e = mayEnd(before, cfg, { ...o, protects: [p] }, act.actor, details, after);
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

  // Round 4 (VERIFICATION_STATE_MACHINE.md): decisions about evidence. A person's decision about an
  // item changes only by a person's later record (9.3 rule 1; RW1). A refutation that an upheld
  // challenge wrote is undone only by someone who may end that challenge (RW2): undoing its substance
  // takes the challenge's effect away as dismissing it would have.
  if (!cfg.mechanism.refutationUndoneByLaterRecord) {
    // History is only added to: no verification record changes or disappears, and no settled
    // resolution of a challenge changes.
    for (const r of Object.values(before.verifications))
      if (JSON.stringify(after.verifications[r.id]) !== JSON.stringify(r))
        v("INV-HISTORY a verification record was changed or removed", r.id);
    for (const c of Object.values(before.challenges))
      if (
        c.resolution !== null &&
        JSON.stringify(after.challenges[c.id]?.resolution) !== JSON.stringify(c.resolution)
      )
        v("INV-HISTORY a settled resolution was changed", c.id);
  }
  if (
    !cfg.mechanism.confirmedProposalIsProposers &&
    act.type === "confirmProposal" &&
    act.actor.kind === "human"
  )
    // RW1: what the human supervisor confirms is their decision, a person's record (9.3 rule 1).
    for (const r of Object.values(after.verifications))
      if (before.verifications[r.id] === undefined && r.by.kind !== "human")
        v(
          "INV-HUMAN-DECISION a record the human supervisor confirmed is not theirs",
          `${r.id} by ${key(r.by)}`,
        );
  // MF-26: what the human supervisor lets take effect of an agent's contribution (an assessment, a
  // submission, evidence, a challenge, a hold, a request) stays the agent's: authorship decides own
  // figures, replacement and parties (10.4, 13.5).
  if (!cfg.mechanism.confirmedProposalIsProposers && act.type === "confirmProposal") {
    const p = before.proposals[act.proposal];
    const contributions = [
      "assess",
      "submit",
      "submitFull",
      "attachEvidence",
      "raiseChallenge",
      "placeHold",
      "openRequest",
    ];
    if (p !== undefined && contributions.includes(p.act.type)) {
      const author = key(p.act.actor);
      const created = <T>(was: Record<string, T>, now: Record<string, T>): T[] =>
        Object.entries(now)
          .filter(([id]) => was[id] === undefined)
          .map(([, x]) => x);
      const wrong = [
        ...created(before.assessments, after.assessments).map((x) => [x.id, x.assessor] as const),
        ...created(before.submissions, after.submissions).map((x) => [x.id, x.submitter] as const),
        ...created(before.items, after.items).map((x) => [x.id, x.submitter] as const),
        ...created(before.challenges, after.challenges).map((x) => [x.id, x.raisedBy] as const),
        ...created(before.holds, after.holds).map((x) => [x.id, x.placedBy] as const),
      ].filter(([, by]) => by.kind !== "service" && key(by) !== author);
      for (const [id, by] of wrong)
        v("INV-AUTHOR a confirmed contribution is recorded as another's", `${id} by ${key(by)}`);
    }
  }
  if (!cfg.mechanism.refutationUndoneByLaterRecord) {
    for (const item of Object.values(before.items)) {
      const was = level(before, cfg, item.id);
      const now = level(after, cfg, item.id);
      const person = (st: State): Verification | undefined =>
        Object.values(st.verifications)
          .filter((r) => r.item === item.id && r.by.kind === "human" && r.result !== "inconclusive")
          .sort((p, q) => p.seq - q.seq)
          .at(-1);
      const pb = person(before);
      const pa = person(after);
      if (pb !== undefined && pa?.id === pb.id) {
        if (pb.result === "refuted" && was === "refuted" && now !== "refuted")
          v(
            "INV-HUMAN-DECISION a person's refutation was undone without a person",
            `${act.type} by ${key(act.actor)}: ${item.id} ${was} -> ${now}`,
          );
        if (pb.result === "confirmed" && was !== "refuted" && now === "refuted")
          v(
            "INV-HUMAN-DECISION a person's confirmation was overridden without a person",
            `${act.type} by ${key(act.actor)}: ${item.id} ${was} -> ${now}`,
          );
      }
      if (was !== "refuted" || now === "refuted") continue;
      for (const r of Object.values(before.verifications)) {
        if (r.item !== item.id || r.result !== "refuted" || r.adjudication === null) continue;
        const c = before.challenges[r.adjudication];
        if (c === undefined || c.objection === "contradiction" || c.resolution?.kind !== "upheld")
          continue;
        const o: OracleObjection = {
          key: `challenge:${c.id}`,
          kind: "challenge",
          origin: c.opportunity,
          current: canonical(before, c.opportunity),
          protects: lineage(before, canonical(before, c.opportunity)),
          provenance: [`item:${item.id}`],
          author: key(c.raisedBy),
          blocks: [],
        };
        const e = mayEnd(before, cfg, o, act.actor, details, after);
        if (e.allowed) {
          if (e.label !== undefined)
            v(e.label, `${act.type} by ${key(act.actor)} undid the substance of ${o.key}`);
        } else
          v(
            `INV-UNDONE ${e.why}`,
            `${act.type} by ${key(act.actor)} undid the substance of ${o.key} (${item.id} reinstated)`,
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
  // A merged record's reopening is the reversal of its merge, which a hold does not refuse (12.5).
  const reversal =
    act.type === "reopen" && before.opportunities[act.opportunity]?.status === "merged";
  if ((act.type === "reopen" || act.type === "submitFull") && "opportunity" in act && !reversal) {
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
    // The author's withdrawal of its own provisional hold is not a removal (10.9's table, 12.5): the
    // reference reads rule 2's "release" as another's release (RD-A7 keeps the question open).
    const ownWithdrawal =
      effective.type === "releaseHold" &&
      (() => {
        const h = before.holds[effective.hold];
        return h !== undefined && !h.confirmed && key(h.placedBy) === key(act.actor);
      })();
    // A confirmer decides, whatever the act: rule 2 over the records the act concerns, those a
    // submission or a retraction names (its strong identifier, its assessment), and every record an
    // objection the proposal takes away protects (round 4, MF-24).
    const proposal = act.type === "confirmProposal" ? before.proposals[act.proposal] : undefined;
    const named =
      proposal === undefined
        ? []
        : [
            ...(effective.type === "submit"
              ? Object.values(before.opportunities)
                  .filter((o) => o.strongId === effective.strongId)
                  .map((o) => canonical(before, o.id))
              : []),
            ...(effective.type === "retract"
              ? [opportunityOf(before, `assessment:${effective.assessment}`)].filter(
                  (x): x is Id => x !== undefined,
                )
              : []),
            ...standing(before, cfg)
              .filter((o) => proposal.removes.includes(o.key))
              .flatMap((o) => o.protects),
          ];
    const ruled =
      (PARTY_RULED.includes(effective.type) || proposal !== undefined) && !ownWithdrawal
        ? [...oppsOfAct(before, effective), ...named]
        : [];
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
  if (act.type === "reopen" && !reversal) {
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

  // T17 (8.5, the table of 12.3; RV10 N8): a merge only of open records before any approval or
  // investigation, neither suspended by a hold.
  if (effective.type === "merge") {
    const MERGEABLE = ["discovered", "submitted", "under-review", "needs-evidence", "qualified"];
    for (const id of [effective.a, effective.b]) {
      const c = canonical(before, id);
      const o = before.opportunities[c];
      if (o !== undefined && !MERGEABLE.includes(o.status))
        v("INV-T17 merge of a record that is not open for merging", `${c} (${o.status})`);
      if (ob.some((x) => x.kind === "hold" && x.blocks.length > 0 && x.protects.includes(c)))
        v("INV-T17 merge while suspended by a hold", c);
      if (
        Object.values(before.investigations).some(
          (i) => i.open && canonical(before, i.opportunity) === c,
        )
      )
        v("INV-T17 merge with an open investigation", c);
      const ap = before.approvals[c];
      if (ap !== undefined && !ap.withdrawn) v("INV-T17 merge of a record with an approval", c);
    }
    // OD-32 (RV10 N20): under (b) a reviewer's merge needs a second party; split at triage, once past it.
    if (act.type === "merge" && act.actor.kind === "agent") {
      const past = [effective.a, effective.b].some(
        (id) => before.opportunities[canonical(before, id)]?.status !== "submitted",
      );
      if (cfg.policy.od32 === "b-second-party" || (cfg.policy.od32 === "split-at-triage" && past))
        v(
          "INV-OD32 a reviewer's merge took effect without a second party",
          `${effective.a}+${effective.b}`,
        );
    }
  }

  // 12.8: while approved for execution, the human supervisor decides the category (RV10 N7).
  if (
    act.actor.kind === "agent" &&
    effective.type === "correctCategory" &&
    before.opportunities[canonical(before, effective.opportunity)]?.status ===
      "approved-for-execution"
  )
    v("INV-O3 an agent corrected the category of an approved opportunity", effective.opportunity);

  // OD-05 and OD-34 at T8 (RV10 N17, N11).
  if (effective.type === "approveInvestigation" && act.actor.kind === "agent") {
    const c = canonical(before, effective.opportunity);
    const ag = before.agents[act.actor.id];
    if (cfg.policy.od05 === "a-never") v("INV-OD05 an agent approved an investigation", c);
    else if (
      ag?.permissions.includes("approve-investigation") !== true ||
      party(before, cfg, act.actor, c)
    )
      v("INV-OD05 an investigation approved by an agent without the permission, or by a party", c);
    if (
      cfg.policy.od34LegalAtT8 === "b-refuses-unless-human" &&
      ob.some(
        (x) =>
          x.key.startsWith("challenge:") &&
          before.challenges[x.key.slice(10)]?.objection === "legal-concern" &&
          x.protects.includes(c),
      )
    )
      v("INV-OD34 an agent approved an investigation over a legal concern", c);
  }

  // OD-33 (RV10 N9): a task does not start while an objection stands against its opportunity.
  if (effective.type === "startTask" && cfg.policy.od33 !== "b-report-only") {
    const inv = before.investigations[effective.investigation];
    if (inv !== undefined) {
      const c = canonical(before, inv.opportunity);
      const named = inv.tasks.some((t) => t.name === effective.name && t.namedToContinue);
      const standingHere = ob.some(
        (x) =>
          (x.kind === "challenge" || x.kind === "request" || x.kind === "hold") &&
          x.blocks.length > 0 &&
          x.protects.includes(c),
      );
      if (standingHere && !(cfg.policy.od33 === "a-suspend-named-tasks-may-continue" && named))
        v(
          "INV-OD33 a task started while an objection stands",
          `${effective.investigation} on ${c}`,
        );
    }
  }

  // OD-34 (c) (RV10 N10): no spending while an objection stands against the running venture.
  if (effective.type === "spend" && cfg.policy.od34AfterStart === "c-suspend-spending") {
    const c = canonical(before, effective.opportunity);
    if (
      ob.some(
        (x) =>
          x.protects.includes(c) &&
          (x.kind === "challenge" ||
            x.kind === "request" ||
            x.kind === "hold" ||
            x.kind === "risk-dissent" ||
            x.kind === "fact-dissent") &&
          (x.blocks.length > 0 || x.kind === "challenge"),
      )
    )
      v("INV-OD34 spending while an objection stands against the venture", c);
  }

  // RV3: the model's record of a resolution says what it changed; what it says must be true, and an
  // upheld challenge it left out of the comparison must have had its substance applied.
  if (effective.type === "resolveChallenge") {
    const entry = after.audit.at(-1);
    const c = before.challenges[effective.challenge];
    if (entry === undefined || entry.challenge !== effective.challenge || entry.seq !== before.seq)
      v("INV-AUDIT a resolution without its record", effective.challenge);
    else if (c !== undefined) {
      for (const ref of entry.substance) {
        const [k, id, how] = ref.split(":") as [string, string, string | undefined];
        const holds =
          k === "item"
            ? // Round 4: a contradiction upheld for a confirmation reinstates the item.
              how === "reinstated"
              ? level(before, cfg, id) === "refuted" && level(after, cfg, id) !== "refuted"
              : level(after, cfg, id) === "refuted"
            : k === "value"
              ? !valueStands(after, cfg, id)
              : k === "opportunity"
                ? before.opportunities[id]?.status !== after.opportunities[id]?.status
                : false;
        if (!holds)
          v(
            "INV-AUDIT a resolution's recorded substance did not happen",
            `${effective.challenge}: ${ref}`,
          );
      }
      if (
        entry.excluded.includes(`challenge:${effective.challenge}`) &&
        !substanceApplied(before, after, cfg, c, effective.refutedItem)
      )
        v(
          "INV-AUDIT an upheld challenge left out of the comparison without its substance",
          effective.challenge,
        );
    }
  }

  // Round 3, from the second oracle: nothing from a blocked source is accepted (9.5); a confirmation
  // of blocking is of an open challenge proposed as blocking (10.7); a reassignment moves a
  // submission, and not while an investigation is open or an approval stands (8.5, 12.9 point 7).
  if (effective.type === "attachEvidence" && before.sources[effective.source]?.blocked === true)
    v("INV-SOURCE evidence accepted from a blocked source", effective.source);
  if (effective.type === "confirmBlocking") {
    const c = before.challenges[effective.challenge];
    if (c !== undefined && (c.resolution !== null || c.withdrawn || c.severity !== "blocking"))
      v(
        "INV-CONFIRM a confirmation of blocking of a challenge that is closed or was not proposed as blocking",
        c.id,
      );
  }
  if (effective.type === "reassign") {
    const from = opportunityOf(before, `submission:${effective.submission}`);
    const to = canonical(before, effective.to);
    if (from === to) v("INV-REASSIGN a reassignment that moves nothing", effective.submission);
    for (const o of [from, to]) {
      if (o === undefined) continue;
      if (
        Object.values(before.investigations).some(
          (i) => i.open && canonical(before, i.opportunity) === o,
        )
      )
        v("INV-REASSIGN a reassignment while an investigation is open", o);
      const ap = before.approvals[o];
      if (ap !== undefined && !ap.withdrawn)
        v("INV-REASSIGN a reassignment of an approved record", o);
    }
  }
  if (
    effective.type === "reopen" &&
    before.opportunities[effective.opportunity]?.status === "merged"
  ) {
    const m = Object.values(before.merges).find(
      (x) => x.merged === effective.opportunity && !x.reversed,
    );
    const now = m === undefined ? undefined : after.merges[m.id];
    if (act.actor.kind !== "human")
      v("INV-T16 an agent reopened a merged record", effective.opportunity);
    if (m !== undefined && now?.reversed !== true)
      v("INV-T16 a merged record reopened without its merge reversed", effective.opportunity);
  }

  // 8.5 (R9): a strong identifier stays with the record that holds it, through merges.
  if (act.type === "submit") {
    const added = Object.keys(after.submissions).filter((k) => before.submissions[k] === undefined);
    for (const sub of added) {
      const target = opportunityOf(after, `submission:${sub}`) as Id;
      // Within the category tree of the submission (8.3; round 3).
      const tree = (cat: Id): Id => {
        let c: Id = cat;
        for (let g = 0; g < 64; g += 1) {
          const p = before.categories[c]?.parent ?? null;
          if (p === null) break;
          c = p;
        }
        return c;
      };
      const holders = [
        ...new Set(
          Object.values(before.opportunities)
            .filter((o) => o.strongId === act.strongId)
            .map((o) => canonical(before, o.id))
            .filter((h) => tree(before.opportunities[h]?.category ?? "") === tree(act.category)),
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
