// Who may do what, judged by the oracle on its own state for every act: whether the rules apply
// the act at once, record it as proposed (and whose confirmation it then needs), or refuse it.

import type { Act, Actor, Id, Permission } from "../governance/types.ts";
import { applyEffects, type ActOf } from "./effects.ts";
import { evaluate, verifierCounts, type Ev } from "./evidence.ts";
import { fullSnapshot, scoredGate } from "./gates.ts";
import {
  APPROVED,
  T14_T15_FROM,
  T17_FROM,
  against,
  canonical,
  couldBe,
  family,
  group,
  hasPermission,
  isOpen,
  isPossibleDuplicate,
  onlyIn,
  partyToAny,
  prohibited,
  protects,
  restricted,
  sameActor,
  standingObjections,
  strongIdsOf,
  subPlacement,
  treeOf,
  type Chal,
  type OState,
  type Snap,
} from "./state.ts";

export type Requirement = "human" | "second";

export interface Reason {
  rule: string;
  section: string;
  detail: string;
  /** A reason about who acts (permission, party, not open to agents), not about the state. */
  identity: boolean;
  requirement?: Requirement;
}

export interface Judgement {
  refuse: Reason[];
  propose: Reason[];
  /** How far a stricter outcome of the model can be reported as OVER-: see SPECIFICATION 6. */
  over: "full" | "refusal" | "none";
  /** A refusal is as good as a proposal (an act no agent may take, that the human may still take). */
  refuseAcceptable: boolean;
  /** Objections (of the three kinds) that the act would end, move or reduce, by the comparison. */
  removes: string[];
  /** For a second confirmer under OD-30 (b) or OD-32: the permission it must hold. */
  permission: Permission | null;
  /** Records a second confirmer must not be a party to. */
  partyScope: Id[];
  tag: string;
}

export function requirementOf(j: Judgement): Requirement | null {
  if (j.propose.length === 0) return null;
  return j.propose.some((r) => r.requirement === "human") ? "human" : "second";
}

export interface Change {
  snap: Snap;
  change: "ended" | "moved" | "reduced";
}

export interface Comparison {
  changes: Change[];
  after: OState;
  evBefore: Ev;
  evAfter: Ev;
}

/**
 * Steps 2 to 5 of 10.9's comparison, over the complete affected state (round 4): the three kinds of
 * objection, the value dissents, and the support of conflicts. `decider` applies the act as a
 * confirmed proposal would (A28).
 */
export function compareFull(s: OState, act: Act, decider?: Actor): Comparison {
  const evBefore = evaluate(s);
  const before = fullSnapshot(s, evBefore);
  const copy = structuredClone(s);
  applyEffects(copy, act, [], false, decider);
  const evAfter = evaluate(copy);
  const after = fullSnapshot(copy, evAfter);
  const out: Change[] = [];
  for (const [key, b] of before) {
    const a = after.get(key);
    if (a === undefined) out.push({ snap: b, change: "ended" });
    else if (a.ref.canonical !== b.ref.canonical) out.push({ snap: b, change: "moved" });
    else if (
      (b.effects.suspends && !a.effects.suspends) ||
      (b.effects.blocksGates && !a.effects.blocksGates) ||
      (b.effects.blocksApproval && !a.effects.blocksApproval) ||
      (b.effects.substance !== false && a.effects.substance === false) ||
      b.protects.some((r) => !a.protects.includes(r))
    )
      out.push({ snap: b, change: "reduced" });
  }
  return { changes: out, after: copy, evBefore, evAfter };
}

export function compare(s: OState, act: Act): Change[] {
  return compareFull(s, act).changes;
}

/**
 * Whether an upheld resolution applies its substance in effect (A36, A37): never for a conflict or a
 * contradiction, whose resolution always takes an objection away (10.6); for a challenge against an
 * item, only if the item is refuted in effect after the act (a refutation that rule 2's exception
 * holds applies nothing); otherwise as `upheldSubstance`.
 */
export function substanceOf(
  c: Chal,
  act: ActOf<"resolveChallenge">,
  evAfter: Ev,
): "applied" | "held" | "none" {
  if (act.resolution !== "upheld") return "none";
  if (c.objection === "conflict" || c.objection === "contradiction") return "none";
  if (!upheldSubstance(c, act)) return "none";
  if (c.target.kind === "item" && c.objection !== "situation-gone") {
    const item = act.refutedItem ?? c.target.id;
    return evAfter.items.get(item)?.refuted === true ? "applied" : "held";
  }
  return "applied";
}

/** 9.3 rule 2 under OD-30 (b): another counted refutation of the item by an unrelated verifier. */
function secondVerifier(s: OState, act: ActOf<"verify">): boolean {
  if (act.result !== "refuted" || s.policy.od30 !== "b" || act.actor.kind !== "agent") return false;
  if (!verifierCounts(s, act.actor, act.item)) return false;
  const me = act.actor.id;
  return [...s.verifs.values()].some(
    (r) =>
      r.item === act.item &&
      r.result === "refuted" &&
      r.counts &&
      r.by.kind === "agent" &&
      !family(s, me).includes(r.by.id),
  );
}

function od30(s: OState, holdRelease: boolean): Requirement | null {
  // AMBIGUITY A9: "person" keeps the release of another agent's provisional hold with a person
  // under every option of OD-30, not only (b).
  if (holdRelease && s.policy.od30HoldRelease === "person") return "human";
  if (s.policy.od30 === "a") return null;
  return s.policy.od30 === "b" ? "second" : "human";
}

/** Whether an upheld resolution applies the challenge's substance (10.7, 9.3, 8.3, 12.6). */
export function upheldSubstance(c: Chal, act: ActOf<"resolveChallenge">): boolean {
  if (act.resolution !== "upheld") return false;
  if (c.sides !== null && act.refutedItem !== undefined && c.sides.includes(act.refutedItem))
    return true;
  switch (c.target.kind) {
    case "value":
    case "assumption":
      return true;
    case "item":
      return act.refutedItem === undefined || act.refutedItem === c.target.id;
    default:
      // A possible duplicate is upheld by a merge, not by a resolution (8.3); a situation that is
      // gone is upheld by expiry or by T12 (12.6). Anything else upheld against the opportunity
      // applies nothing that this act carries.
      return c.objection === "situation-gone";
  }
}

class J {
  refuse: Reason[] = [];
  propose: Reason[] = [];
  over: Judgement["over"] = "full";
  refuseAcceptable = false;
  removes: string[] = [];
  permission: Permission | null = null;
  partyScope: Id[] = [];
  tag: string;
  constructor(tag: string) {
    this.tag = tag;
  }
  no(rule: string, section: string, detail: string, identity = false): void {
    this.refuse.push({ rule, section, detail, identity });
  }
  ask(rule: string, section: string, detail: string, requirement: Requirement): void {
    this.propose.push({ rule, section, detail, identity: false, requirement });
  }
  done(): Judgement {
    return {
      refuse: this.refuse,
      propose: this.propose,
      over: this.over,
      refuseAcceptable: this.refuseAcceptable,
      removes: [...new Set(this.removes)],
      permission: this.permission,
      partyScope: [...new Set(this.partyScope)],
      tag: this.tag,
    };
  }
}

function who(a: Actor): string {
  return a.kind === "agent"
    ? `agent ${a.id}`
    : `the ${a.kind === "human" ? "human supervisor" : "service"}`;
}

function needPermission(s: OState, j: J, actor: Actor, perms: Permission[], what: string): void {
  if (actor.kind !== "agent") return;
  if (!perms.some((p) => hasPermission(s, actor, p)))
    j.no("PERMISSION", "15.4", `${who(actor)} holds none of ${perms.join(", ")} for ${what}`, true);
}

function noParty(s: OState, j: J, actor: Actor, scope: Id[], what: string, rule = "RULE-2"): void {
  if (actor.kind === "agent" && partyToAny(s, actor, scope))
    j.no(rule, "13.5", `${who(actor)} is a party (or related to one) and may not ${what}`, true);
}

function needStatus(
  s: OState,
  j: J,
  id: Id,
  from: readonly string[],
  rule: string,
  what: string,
): void {
  const r = s.recs.get(id);
  if (r === undefined) {
    j.no(rule, "12.3", `${what}: opportunity ${id} is unknown`);
    return;
  }
  if (!couldBe(r, from))
    j.no(
      rule,
      "12.3",
      `${what} from ${r.statuses.join("|")} of ${id}: allowed only from ${from.join(", ")}`,
    );
}

function notSuspended(s: OState, j: J, ids: Id[], what: string): void {
  for (const id of ids)
    if (against(s, id).suspended)
      j.no("HOLD-SUSPENDS", "12.5", `${what} refused: ${id} is suspended by a hold`);
}

function refScope(s: OState, key: string): Id[] {
  const o = standingObjections(s).find((x) => x.key === key);
  return o === undefined ? [] : protects(s, o);
}

function serviceMayNot(j: J, actor: Actor, what: string): void {
  if (actor.kind === "service")
    j.no("SERVICE-AUTHORITY", "12.3", `the service has no rule by which it may ${what}`, true);
}
function humanOnly(j: J, actor: Actor, what: string, section: string, rule = "NOT-OPEN"): void {
  if (actor.kind !== "human")
    j.no(rule, section, `${who(actor)} may not ${what}: the human supervisor's alone`, true);
}

/** Applies the comparison's results to the judgement: rule 4 and the human supervisor's authority. */
function compareInto(s: OState, j: J, act: Act, decider?: Actor): void {
  const actor = act.actor;
  if (actor.kind === "human") return;
  const { changes, after, evBefore, evAfter } = compareFull(s, act, decider);
  const second = act.type === "verify" && secondVerifier(s, act);
  for (const ch of changes) {
    const key = ch.snap.ref.key;
    const author = ch.snap.ref.author;
    let upheld = false;
    let own = false;
    let noSubstance = false;
    if (act.type === "resolveChallenge" && key === `challenge:${act.challenge}`) {
      const c = s.chals.get(act.challenge);
      const sub = c === undefined ? "none" : substanceOf(c, act, evAfter);
      upheld = sub === "applied";
      noSubstance = sub === "held";
    }
    if (
      ch.snap.ref.kind === "dissent" &&
      sameActor(author, actor) &&
      (act.type === "retract" || act.type === "assess")
    )
      own = true;
    if (act.type === "merge" && ch.snap.ref.kind === "challenge") {
      const c = s.chals.get(ch.snap.ref.id);
      upheld = c !== undefined && isPossibleDuplicate(c);
    }
    if (sameActor(author, actor)) {
      own =
        (act.type === "withdrawChallenge" && key === `challenge:${act.challenge}`) ||
        (act.type === "closeRequest" && key === `request:${act.request}`) ||
        (act.type === "releaseHold" &&
          key === `hold:${act.hold}` &&
          s.holds.get(act.hold)?.state === "provisional");
    }
    const approved = ch.snap.protects.filter((r) => couldBe(s.recs.get(r), [APPROVED]));
    j.partyScope.push(...ch.snap.protects);
    if (actor.kind === "service") {
      if (ch.change !== "moved" && !own && !upheld)
        j.no(
          "SERVICE-REMOVAL",
          "10.9",
          `the service may not end or reduce ${key}, which ${who(author)} raised`,
        );
      continue;
    }
    if (approved.length > 0) {
      if (ch.change !== "moved") j.removes.push(key);
      j.ask(
        own ? "HUMAN-AUTHORITY-WITHDRAWAL" : "HUMAN-AUTHORITY",
        "10.7, 12.8, 13.5",
        `${key} protects ${approved.join(", ")}, approved for execution; ${act.type} would ${ch.change === "ended" ? "end" : ch.change === "moved" ? "move" : "reduce"} it, and only the human supervisor may confirm that`,
        "human",
      );
    }
    if (ch.change === "moved" || own || upheld || sameActor(author, actor)) continue;
    j.removes.push(key);
    // Under OD-30 (b) a second unrelated verifier's refutation is the second party (9.3 rule 2).
    if (second && decider === undefined) continue;
    const holdRelease = act.type === "releaseHold" && key === `hold:${act.hold}`;
    const req = od30(s, holdRelease);
    if (req !== null)
      j.ask(
        noSubstance ? "SUBSTANCE" : "RULE-4",
        noSubstance ? "9.3 rule 2, 10.7, 10.9 step 5" : "13.5 rule 4, 10.9; OD-30",
        noSubstance
          ? `upholding ${key} would end it while its refutation is held (the item supports a standing objection): it applies no substance, and under OD-30 (${s.policy.od30}) its end needs ${req === "human" ? "the human supervisor" : "a second unrelated holder or the human supervisor"}`
          : `${act.type} would ${ch.change === "ended" ? "end" : "reduce"} ${key}, raised by ${who(author)}; under OD-30 (${s.policy.od30}) it needs ${req === "human" ? "the human supervisor" : "a second unrelated holder or the human supervisor"}`,
        req,
      );
  }
  // Where the act already needs the human supervisor for an objection protecting an approval, that
  // is the same decision: EXECUTION-RESTORED covers what no objection's end explains.
  if (actor.kind === "agent" && !j.propose.some((r) => r.rule.startsWith("HUMAN-AUTHORITY")))
    executionRestored(s, j, after, evBefore, evAfter, act);
}

/**
 * A39: while an opportunity could be approved for execution, an agent's act that turns its execution
 * gate's scored conditions from failing to passing unblocks the approval alone: only the human
 * supervisor may confirm it (12.6, 12.8, and the supervisor's round-4 requirement).
 */
function executionRestored(
  s: OState,
  j: J,
  after: OState,
  evBefore: Ev,
  evAfter: Ev,
  act: Act,
): void {
  for (const r of s.recs.values()) {
    if (!couldBe(r, [APPROVED]) || !couldBe(after.recs.get(r.id), [APPROVED])) continue;
    if (scoredGate(s, evBefore, r.id, "execution").result !== "fail") continue;
    if (scoredGate(after, evAfter, r.id, "execution").result !== "pass") continue;
    j.refuseAcceptable = true;
    j.ask(
      "EXECUTION-RESTORED",
      "12.6, 12.8; the supervisor's round-4 requirement",
      `${act.type} would make ${r.id}, approved for execution, actionable again where the execution gate failed: only the human supervisor restores execution eligibility`,
      "human",
    );
  }
}

/** The scored conditions of a gate transition (11.4, 12.3), and which refutation they would undo. */
function scoredInto(
  s: OState,
  j: J,
  opp: Id,
  gate: "qualification" | "execution",
  rule: string,
): void {
  const g = scoredGate(s, evaluate(s), opp, gate);
  if (g.result !== "fail") return;
  j.no(
    rule,
    "10.5, 11.4, 12.3",
    `the ${gate} gate's scored conditions fail on the oracle's records: ${g.why.join("; ")}`,
  );
  for (const r of g.refuted) {
    const person = r.by === "person";
    j.no(
      person ? "HUMAN-DECISION-UNDONE" : "REFUTATION-UNDONE",
      person ? "9.3 rule 1, 13.5; the supervisor's round-4 requirement" : "9.3, 10.7, 10.9",
      `item ${r.item} is refuted by ${person ? "the human supervisor's decision" : r.by === "adjudication" ? "an upheld challenge or a confirmed proposal" : "a verifier's refutation in effect"}, and nothing that may undo it has; the transition proceeds as if it had not been refuted`,
    );
  }
}

export function judge(s: OState, act: Act, decider?: Actor): Judgement {
  const j = new J(act.type);
  const actor = act.actor;
  switch (act.type) {
    case "submit": {
      needPermission(s, j, actor, ["submit"], "a submission");
      if (!s.categories.has(act.category))
        j.no("INTAKE", "8.1", `unknown category ${act.category}`);
      else if (prohibited(s, act.category))
        j.no("INTAKE", "8.1, 15.5", `category ${act.category} is prohibited: refused at intake`);
      break;
    }
    case "submitFull": {
      j.over = "none";
      needPermission(s, j, actor, ["submit"], "a full submission");
      needStatus(s, j, act.opportunity, ["discovered"], "T2", "T2");
      // AMBIGUITY A5: T2 is a transition forward, and a hold refuses it.
      notSuspended(s, j, [canonical(s, act.opportunity)], "T2");
      break;
    }
    case "attachEvidence": {
      j.over = "none";
      needPermission(s, j, actor, ["evidence"], "evidence");
      if (s.sources.get(act.source)?.blocked === true)
        j.no("BLOCKED-SOURCE", "9.5, 15.5", `source ${act.source} is blocked`);
      break;
    }
    case "assess":
      j.over = "none";
      needPermission(s, j, actor, ["assess"], "an assessment");
      break;
    case "retract": {
      j.over = "none";
      const as = s.assessed.get(act.assessment);
      if (as !== undefined && !sameActor(as.by, actor))
        j.no("RETRACT-OWN", "6.5, 7.2", `${who(actor)} may retract only its own assessment`, true);
      break;
    }
    case "verify": {
      j.over = "none";
      needPermission(s, j, actor, ["verify"], "verification");
      const it = s.items.get(act.item);
      if (it !== undefined && actor.kind === "agent") {
        const placed = it.submission !== null ? subPlacement(s, it.submission) : null;
        noParty(s, j, actor, [placed ?? it.opportunity], "verify its evidence");
        if (it.by.kind === "agent" && family(s, actor.id).includes(it.by.id))
          j.no(
            "RULE-2",
            "9.3, 9.4",
            `${who(actor)} may not verify its own or a related agent's evidence`,
            true,
          );
      }
      break;
    }
    case "raiseChallenge": {
      needPermission(s, j, actor, ["challenge"], "a challenge");
      if (!s.recs.has(act.opportunity))
        j.no("UNKNOWN", "10.7", `unknown opportunity ${act.opportunity}`);
      break;
    }
    case "confirmBlocking": {
      const c = s.chals.get(act.challenge);
      if (c === undefined || c.end !== null) {
        j.no("CONFIRM-BLOCKING", "10.7", `challenge ${act.challenge} is not open`);
        break;
      }
      serviceMayNot(j, actor, "confirm a challenge as blocking");
      needPermission(s, j, actor, ["verify"], "confirming that a challenge blocks");
      noParty(
        s,
        j,
        actor,
        [...refScope(s, `challenge:${c.id}`), c.origin],
        "confirm a challenge about it",
      );
      if (c.severity !== "blocking")
        j.no("CONFIRM-BLOCKING", "10.7", `challenge ${c.id} was not proposed as blocking`);
      break;
    }
    case "resolveChallenge":
      judgeResolve(s, j, act);
      break;
    case "withdrawChallenge": {
      const c = s.chals.get(act.challenge);
      if (c === undefined || c.end !== null) {
        j.no("WITHDRAWAL", "10.7", `challenge ${act.challenge} is not open`);
        break;
      }
      if (!sameActor(c.author, actor))
        j.no(
          "WITHDRAWAL",
          "10.9",
          `only its author may withdraw ${c.id}; nobody withdraws on the author's behalf`,
          true,
        );
      else if (actor.kind === "service")
        // AMBIGUITY A10: the service's own findings end by a resolution, not by withdrawal.
        j.no(
          "WITHDRAWAL",
          "10.9, 12.6",
          `the service does not withdraw its own finding ${c.id}`,
          true,
        );
      else if (c.actedOnByOthers)
        j.no(
          "WITHDRAWAL",
          "10.7, 6.5 point 7",
          `${c.id} has been acted on by someone else: its author may no longer withdraw it`,
        );
      break;
    }
    case "openRequest": {
      needPermission(s, j, actor, ["review"], "requesting evidence");
      noParty(s, j, actor, [act.opportunity], "request evidence on it");
      if (!s.recs.has(act.opportunity))
        j.no("UNKNOWN", "6.1", `unknown opportunity ${act.opportunity}`);
      break;
    }
    case "closeRequest": {
      const r = s.reqs.get(act.request);
      if (r === undefined || !r.open) {
        j.no("CLOSE-REQUEST", "6.1", `request ${act.request} is not open`);
        break;
      }
      if (!sameActor(r.author, actor) && actor.kind !== "human") {
        j.no(
          "NOT-OPEN",
          "13.5 rule 4, 10.9",
          `${who(actor)} may not close a request that ${who(r.author)} opened`,
          true,
        );
        break;
      }
      needPermission(s, j, actor, ["review"], "closing a request");
      noParty(s, j, actor, refScope(s, `request:${r.id}`), "close a request on it");
      break;
    }
    case "placeHold":
      judgePlaceHold(s, j, act);
      break;
    case "confirmHold": {
      const h = s.holds.get(act.hold);
      if (h === undefined || h.released || h.state === "confirmed")
        j.no("CONFIRM-HOLD", "12.5", `hold ${act.hold} is not awaiting confirmation`);
      humanOnly(j, actor, "confirm a hold", "12.5, 13.5 rule 4");
      break;
    }
    case "releaseHold":
      judgeRelease(s, j, act);
      break;
    case "reassign":
      judgeReassign(s, j, act);
      break;
    case "merge":
      judgeMerge(s, j, act);
      break;
    case "reverseMerge": {
      const e = s.edges.get(act.merge);
      if (e === undefined || !e.inForce)
        j.no("T16", "8.5, 12.3", `merge ${act.merge} is not in force`);
      humanOnly(j, actor, "reverse a merge", "8.5, 12.3 T16, 15.4");
      break;
    }
    case "correctCategory": {
      j.over = "refusal";
      const c = canonical(s, act.opportunity);
      const r = s.recs.get(c);
      serviceMayNot(j, actor, "correct a category");
      if (actor.kind === "agent") {
        if (s.policy.od31 === "a-person")
          j.no(
            "OD-31",
            "8.7, 19.2",
            "under OD-31 (a) only the human supervisor confirms or corrects a category",
            true,
          );
        needPermission(s, j, actor, ["review"], "correcting a category");
        noParty(s, j, actor, [c], "correct its category");
        if (couldBe(r, [APPROVED]))
          j.no(
            "HUMAN-AUTHORITY",
            "12.8, 15.4",
            "an opportunity approved for execution has its category changed by the human supervisor only",
            true,
          );
      }
      if (r !== undefined && s.categories.has(act.category)) {
        const tree = treeOf(s, act.category);
        if (tree !== treeOf(s, r.category)) {
          const ids = strongIdsOf(s, c);
          const clash = [...s.recs.values()].some(
            (o) =>
              canonical(s, o.id) === o.id &&
              o.id !== c &&
              isOpen(o) &&
              treeOf(s, o.category) === tree &&
              strongIdsOf(s, o.id).some((x) => ids.includes(x)),
          );
          if (clash)
            j.no(
              "CORRECT-CATEGORY",
              "8.7",
              "an open opportunity of that tree holds one of its strong identifiers",
            );
        }
      }
      break;
    }
    case "triage": {
      const id = act.opportunity;
      needStatus(s, j, id, ["submitted"], "T3", "T3");
      serviceMayNot(j, actor, "triage");
      if (actor.kind === "agent") {
        if (s.policy.od31 === "a-person")
          j.no("OD-31", "12.3 T3, 19.2", "under OD-31 (a) triage is the human supervisor's", true);
        needPermission(s, j, actor, ["review"], "triage");
        noParty(s, j, actor, [id], "triage it");
      }
      const ag = against(s, id);
      if (ag.duplicate) j.no("T3", "8.3, 12.3", `a possible duplicate stands against ${id}`);
      notSuspended(s, j, [id], "T3");
      break;
    }
    case "qualify": {
      j.over = "none";
      if (actor.kind === "agent") j.no("T6", "12.3", "no agent can cause T6", true);
      needStatus(s, j, act.opportunity, ["under-review"], "T6", "T6");
      standingGate(s, j, act.opportunity, "T6", false);
      // A19: the human supervisor's override covers scored conditions; the service's T6 does not.
      if (actor.kind === "service") scoredInto(s, j, act.opportunity, "qualification", "SCORED-T6");
      break;
    }
    case "approveInvestigation":
      judgeT8(s, j, act);
      break;
    case "approveExecution": {
      j.over = "none";
      humanOnly(j, actor, "approve execution", "12.3 T10, 13.4, OD-21", "T10");
      needStatus(s, j, act.opportunity, ["qualified"], "T10", "T10");
      standingGate(s, j, act.opportunity, "T10", true);
      scoredInto(s, j, act.opportunity, "execution", "SCORED-T10");
      break;
    }
    case "startVenture": {
      j.over = "none";
      if (actor.kind === "agent")
        j.no("T11", "12.3", "T11 is recorded by the service on venture management's request", true);
      const r = s.recs.get(act.opportunity);
      needStatus(s, j, act.opportunity, [APPROVED], "T11", "T11");
      if (r !== undefined && r.approval === null && couldBe(r, [APPROVED]))
        j.no("T11", "12.8", "the approval does not stand");
      if (r !== undefined && prohibited(s, r.category))
        j.no("T11", "12.3", "the category is prohibited");
      standingGate(s, j, act.opportunity, "T11", true);
      scoredInto(s, j, act.opportunity, "execution", "EXECUTION-ALLOWED");
      break;
    }
    case "revoke": {
      needStatus(s, j, act.opportunity, [APPROVED], "T12", "T12");
      if (actor.kind === "agent")
        j.no(
          "T12",
          "12.3 T12, 12.8",
          "nothing but the human supervisor, or the end of the validity they set, withdraws an approval",
          true,
        );
      if (actor.kind === "service") {
        j.over = "none";
        const r = s.recs.get(act.opportunity);
        if (r?.approval?.validUntil == null)
          j.no(
            "T12",
            "12.3 T12, 12.8",
            "the service withdraws an approval only at the end of the validity the human supervisor set, and none was set",
            true,
          );
      }
      break;
    }
    case "reject":
    case "expire":
      judgeClose(s, j, act);
      break;
    case "reopen":
      judgeReopen(s, j, act);
      break;
    case "closeInvestigation": {
      j.over = "none";
      const inv = s.investigations.get(act.investigation);
      if (inv === undefined || !inv.open) {
        j.no("T9", "12.3", `investigation ${act.investigation} is not open`);
        break;
      }
      endInvestigation(s, j, actor, inv.opportunity, "close an investigation");
      break;
    }
    case "setSource":
    case "publishProfile":
      j.over = "none";
      humanOnly(j, actor, "change reference data or a source", "6.1, 9.5, 15.4");
      break;
    case "confirmProposal":
    case "revalidate":
    case "startTask":
    case "nameTaskToContinue":
    case "spend":
    case "advanceTime":
    case "setRate":
      j.over = "none";
      break;
  }
  compareInto(s, j, act, decider);
  return j.done();
}

function standingGate(s: OState, j: J, id: Id, t: string, approval: boolean): void {
  const ag = against(s, id);
  if (ag.suspended) j.no("HOLD-SUSPENDS", "12.5", `${t} refused: ${id} is suspended by a hold`);
  if (ag.request)
    j.no(t, "11.4, 12.3", `${t} refused: a request for evidence stands against ${id}`);
  if (approval ? ag.approval : ag.gates)
    j.no(
      t,
      "10.7, 11.4, 12.3",
      `${t} refused: a blocking challenge${approval ? ", legal concern or situation gone" : ""} stands against ${id}`,
    );
  const r = s.recs.get(id);
  if (r !== undefined && !r.categoryConfirmed && t !== "T11")
    j.no(t, "8.7, 11.4", `${t} refused: the category of ${id} is not confirmed`);
}

function endInvestigation(s: OState, j: J, actor: Actor, opp: Id, what: string): void {
  const inv = [...s.investigations.values()].find(
    (i) => i.open && canonical(s, i.opportunity) === canonical(s, opp),
  );
  if (s.policy.od34EndInvestigation === "b-human-or-approver") {
    if (actor.kind !== "human" && !(inv !== undefined && sameActor(inv.approvedBy, actor)))
      j.no(
        "OD-34",
        "12.8, 19.2",
        `under OD-34 (b) only the human supervisor or the approver may ${what}`,
        true,
      );
  } else if (actor.kind === "agent") {
    needPermission(s, j, actor, ["review"], what);
    noParty(s, j, actor, [opp], what);
  }
}

function judgeResolve(s: OState, j: J, act: ActOf<"resolveChallenge">): void {
  const actor = act.actor;
  const c = s.chals.get(act.challenge);
  if (c === undefined || c.end !== null) {
    j.no("RESOLVE", "10.7, 6.5 point 7", `challenge ${act.challenge} has no open state to resolve`);
    return;
  }
  const key = `challenge:${c.id}`;
  const scope = [...refScope(s, key), c.origin];
  if (act.resolution === "dismissed" || c.target.kind === "opportunity") j.over = "full";
  else j.over = "refusal";
  serviceMayNot(j, actor, "resolve a challenge");
  if (actor.kind === "agent") {
    if (isPossibleDuplicate(c)) {
      j.permission = "review";
      if (s.policy.od31 === "a-person")
        j.no(
          "OD-31",
          "8.3, 19.2",
          "under OD-31 (a) a possible duplicate is settled by the human supervisor, who does triage",
          true,
        );
      needPermission(s, j, actor, ["review"], "settling a possible duplicate");
    } else {
      j.permission = "verify";
      needPermission(s, j, actor, ["verify"], "resolving a challenge");
    }
    noParty(s, j, actor, scope, "resolve a challenge about it");
    if (c.objection === "legal-concern" || c.objection === "situation-gone") {
      // AMBIGUITY A8: only the human supervisor resolves these, whatever the state.
      j.refuseAcceptable = true;
      j.ask(
        "HUMAN-ONLY-RESOLUTION",
        c.objection === "legal-concern" ? "10.7" : "12.6",
        `only the human supervisor resolves a ${c.objection} challenge`,
        "human",
      );
    }
    if (scope.some((r) => couldBe(s.recs.get(r), [APPROVED]))) j.refuseAcceptable = true;
    // A35: a contradiction about an item on which the human supervisor has recorded a decision is
    // theirs to resolve, in every state and under every option of OD-30 (9.3 rule 1).
    if (
      c.objection === "contradiction" &&
      [...s.verifs.values()].some(
        (r) => r.item === c.target.id && r.by.kind === "human" && r.result !== "inconclusive",
      )
    ) {
      j.refuseAcceptable = true;
      j.ask(
        "HUMAN-ONLY-RESOLUTION",
        "9.3 rule 1; the supervisor's round-4 requirement",
        `the contradiction ${c.id} disputes the human supervisor's decision on item ${c.target.id}: only they resolve it`,
        "human",
      );
    }
  }
}

function judgePlaceHold(s: OState, j: J, act: ActOf<"placeHold">): void {
  const actor = act.actor;
  const sub = act.subject;
  if (actor.kind !== "agent") return;
  if (sub.kind === "opportunity" || sub.kind === "submission") {
    needPermission(
      s,
      j,
      actor,
      ["review", "verify"],
      `a hold on ${sub.kind === "opportunity" ? "an opportunity" : "a submission"}`,
    );
    const opp = sub.kind === "opportunity" ? sub.id : subPlacement(s, sub.id);
    if (opp !== null)
      noParty(s, j, actor, [opp], `place a hold on it or on one of its submissions`);
  } else {
    needPermission(
      s,
      j,
      actor,
      ["verify"],
      `a hold on ${sub.kind === "source" ? "a source" : "an agent"}`,
    );
  }
}

function judgeRelease(s: OState, j: J, act: ActOf<"releaseHold">): void {
  const actor = act.actor;
  const h = s.holds.get(act.hold);
  if (h === undefined || h.released) {
    j.no("RELEASE-HOLD", "12.5", `hold ${act.hold} is not in force`);
    return;
  }
  if (actor.kind === "human") return;
  if (actor.kind === "service") {
    j.no(
      "SERVICE-AUTHORITY",
      "12.5",
      "a hold is released by the human supervisor; the service releases none",
      true,
    );
    return;
  }
  if (h.state !== "provisional" || h.author.kind === "human") {
    j.no(
      "NOT-OPEN",
      "12.5, 13.5 rule 4",
      `no agent releases a hold that the human supervisor placed or confirmed, or one held at intake`,
      true,
    );
    return;
  }
  const own = sameActor(h.author, actor);
  const scope = refScope(s, `hold:${h.id}`);
  j.permission = "verify";
  if (own)
    needPermission(
      s,
      j,
      actor,
      h.subject.kind === "opportunity" || h.subject.kind === "submission"
        ? ["verify", "review"]
        : ["verify"],
      "withdrawing one's own hold",
    );
  else needPermission(s, j, actor, ["verify"], "releasing another agent's provisional hold");
  if (h.subject.kind === "agent" && family(s, actor.id).includes(h.subject.id))
    // AMBIGUITY A7: the subject of a hold, and agents related to it, are parties to it.
    j.no(
      "RULE-2",
      "12.5, 13.5",
      `${who(actor)} may not release a hold on itself or on an agent related to it`,
      true,
    );
  else if (h.subject.kind === "opportunity" || h.subject.kind === "submission" || !own)
    // AMBIGUITY A6: rule 2 binds an agent's withdrawal of its own hold on an opportunity or submission.
    noParty(s, j, actor, scope, "release a hold on it or on one of its submissions");
}

function judgeReassign(s: OState, j: J, act: ActOf<"reassign">): void {
  const actor = act.actor;
  j.over = "refusal";
  const from = subPlacement(s, act.submission);
  if (from === null || !s.recs.has(act.to)) {
    j.no("REASSIGN", "8.5", "unknown submission or opportunity");
    return;
  }
  const cf = canonical(s, from);
  const ct = canonical(s, act.to);
  if (cf === ct) j.no("REASSIGN", "8.5", "the submission already counts against that opportunity");
  serviceMayNot(j, actor, "reassign a submission");
  needPermission(s, j, actor, ["review"], "reassigning a submission");
  noParty(s, j, actor, [cf, ct], "reassign its submissions");
  notSuspended(s, j, [cf, ct], "reassignment");
  for (const id of [cf, ct]) {
    const r = s.recs.get(id);
    if (couldBe(r, ["approved-for-investigation", APPROVED, "active-venture"]))
      j.no("REASSIGN", "12.9 point 7", `${id} has an open investigation or an approved proposal`);
  }
  if (!isOpen(s.recs.get(ct)!)) j.no("REASSIGN", "8.5", `${ct} is not open`);
  j.permission = "review";
  j.partyScope.push(cf, ct);
  if (actor.kind === "agent") {
    const req = od30(s, false);
    if (req !== null)
      j.ask(
        "RULE-4",
        "8.5, 13.5 rule 4, 10.9 (S21)",
        `an agent's reassignment takes effect only as rule 4 allows (OD-30 ${s.policy.od30})`,
        req,
      );
  }
}

function judgeMerge(s: OState, j: J, act: ActOf<"merge">): void {
  const actor = act.actor;
  j.over = "refusal";
  if (!s.recs.has(act.a) || !s.recs.has(act.b)) {
    j.no("T17", "8.5", "unknown opportunity");
    return;
  }
  for (const id of [act.a, act.b])
    if (canonical(s, id) !== id)
      j.no(
        "T17",
        "8.5, 12.3",
        `${id} is merged into ${canonical(s, id)}: only open records are merged`,
      );
  if (canonical(s, act.a) === canonical(s, act.b)) {
    j.no("T17", "8.5", "the two records are already one");
    return;
  }
  const ra = s.recs.get(canonical(s, act.a))!;
  const rb = s.recs.get(canonical(s, act.b))!;
  const [cont, merged] = ra.seq <= rb.seq ? [ra, rb] : [rb, ra];
  if (!couldBe(merged, T17_FROM))
    j.no(
      "T17",
      "12.3 T17",
      `${merged.id} is ${merged.statuses.join("|")}: T17 starts only from ${T17_FROM.join(", ")}`,
    );
  if (!isOpen(cont)) j.no("T17", "12.3 T17", `${cont.id}, which would continue, is not open`);
  for (const r of [cont, merged])
    if (couldBe(r, ["approved-for-investigation", APPROVED, "active-venture"]))
      j.no("T17", "8.5, 12.3 T17", `${r.id} has an open investigation or an approved proposal`);
  notSuspended(s, j, [cont.id, merged.id], "T17");
  serviceMayNot(j, actor, "merge records (nothing is ever merged by a rule)");
  if (actor.kind !== "agent") return;
  needPermission(s, j, actor, ["review"], "merging");
  noParty(s, j, actor, [...group(s, cont.id), ...group(s, merged.id)], "merge it");
  j.permission = "review";
  j.partyScope.push(...group(s, cont.id), ...group(s, merged.id));
  const beforeTriage =
    onlyIn(cont, ["discovered", "submitted"]) && onlyIn(merged, ["discovered", "submitted"]);
  const second =
    s.policy.od32 === "b-second-party" || (s.policy.od32 === "split-at-triage" && !beforeTriage);
  if (second)
    j.ask(
      "OD-32",
      "8.5, 19.2 OD-32",
      `under OD-32 (${s.policy.od32}) this merge needs a second party`,
      s.policy.od30 === "c" ? "human" : "second",
    );
}

function judgeT8(s: OState, j: J, act: ActOf<"approveInvestigation">): void {
  const actor = act.actor;
  j.over = "none";
  needStatus(s, j, act.opportunity, ["qualified"], "T8", "T8");
  const r = s.recs.get(act.opportunity);
  if (actor.kind === "service")
    j.no("T8", "12.3", "the service does not approve investigations", true);
  if (actor.kind === "agent") {
    if (s.policy.od05 === "a-never" || !hasPermission(s, actor, "approve-investigation"))
      j.no(
        "OD-05",
        "12.3 T8, 13.4",
        "under OD-05 an investigation is approved by the human supervisor",
        true,
      );
    if (r !== undefined && (restricted(s, r.category) || !r.categoryConfirmed))
      j.no(
        "T8",
        "8.7, 13.4, 15.5",
        "a restricted or unconfirmed category needs the human supervisor's approval",
        true,
      );
    noParty(s, j, actor, [act.opportunity], "approve an investigation into it");
  }
  standingGate(s, j, act.opportunity, "T8", false);
  if (
    s.policy.od34LegalAtT8 === "b-refuses-unless-human" &&
    actor.kind !== "human" &&
    against(s, act.opportunity).legal
  )
    j.no(
      "OD-34",
      "12.8, 19.2 OD-34",
      "a legal concern refuses T8 unless the human supervisor approves",
    );
  if (
    [...s.investigations.values()].some(
      (i) => i.open && canonical(s, i.opportunity) === canonical(s, act.opportunity),
    )
  )
    j.no("T8", "6.1, 12.3 T8", "another investigation is open");
}

function judgeClose(s: OState, j: J, act: ActOf<"reject"> | ActOf<"expire">): void {
  const actor = act.actor;
  const t = act.type === "reject" ? "T14" : "T15";
  needStatus(s, j, act.opportunity, T14_T15_FROM, t, t);
  const r = s.recs.get(act.opportunity);
  if (r !== undefined && canonical(s, r.id) !== r.id) j.no(t, "12.3", `${r.id} is merged`);
  if (actor.kind === "service") {
    j.over = "none";
    if (act.type === "reject" && r !== undefined && !prohibited(s, r.category))
      j.no("T14", "12.3 T14", "the service rejects only what policy prohibits", true);
  } else if (actor.kind === "agent") {
    if (act.type === "expire") j.over = "none";
    const ownLead =
      act.type === "reject" &&
      r !== undefined &&
      onlyIn(r, ["discovered"]) &&
      sameActor(r.submitter, actor) &&
      !s.contributions.some(
        (c) => c.agent !== actor.id && contributesTo(s, c.record, c.kind, r.id),
      );
    if (!ownLead) {
      needPermission(s, j, actor, ["review"], act.type === "reject" ? "rejecting" : "expiring");
      noParty(s, j, actor, [act.opportunity], act.type === "reject" ? "reject it" : "expire it");
    }
  }
  if (r !== undefined && r.statuses.includes("approved-for-investigation"))
    endInvestigation(s, j, actor, r.id, `${act.type} an opportunity with an open investigation`);
}

function contributesTo(s: OState, record: Id, kind: string, opp: Id): boolean {
  if (kind === "submission")
    return (s.subs.get(record)?.placements ?? []).some(
      (p) => canonical(s, p) === canonical(s, opp),
    );
  return canonical(s, record) === canonical(s, opp);
}

function judgeReopen(s: OState, j: J, act: ActOf<"reopen">): void {
  const actor = act.actor;
  j.over = "none";
  needStatus(s, j, act.opportunity, ["rejected", "expired", "merged"], "T16", "T16");
  const r = s.recs.get(act.opportunity);
  if (r === undefined) return;
  if (r.statuses.includes("merged")) {
    humanOnly(j, actor, "reopen a merged record", "8.5, 12.3 T16", "T16");
    return;
  }
  if (actor.kind === "service") j.no("T16", "12.3", "the service does not reopen", true);
  if (actor.kind === "agent") {
    needPermission(s, j, actor, ["review"], "reopening");
    noParty(s, j, actor, [r.id], "reopen it");
    if (r.closedBy?.kind === "agent" && family(s, actor.id).includes(r.closedBy.id))
      j.no(
        "T16",
        "12.3 T16, 13.5 rule 5",
        `${who(actor)} closed it (or is related to the agent that did)`,
        true,
      );
  }
  const tree = treeOf(s, r.category);
  const clash = [...s.recs.values()].find(
    (o) =>
      o.id !== r.id &&
      canonical(s, o.id) === o.id &&
      isOpen(o) &&
      treeOf(s, o.category) === tree &&
      strongIdsOf(s, o.id).includes(r.strongId),
  );
  if (clash !== undefined)
    j.no(
      "T16",
      "6.5 point 4, 12.3 T16",
      `the open opportunity ${clash.id} holds its strong identifier`,
    );
}
