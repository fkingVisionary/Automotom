// The second oracle: an independent reading of docs/OPPORTUNITY_DISCOVERY.md (SPECIFICATION.md).
// It keeps its own state (state.ts), applies acts by the documents' rules (effects.ts), judges who
// may do what (judge.ts), and reports where the model's outcome departs from that judgement.

import type { Act, Id, Outcome, Permission } from "../governance/types.ts";
import type {
  CreatedRecord,
  Oracle,
  OracleFactory,
  OracleFinding,
  OracleView,
  Step,
} from "./interface.ts";
import { applyEffects, intakeDecision, newChallenge, widen, type ActOf } from "./effects.ts";
import { dissentRefs, evaluate, itemUsable, rank, verifierCounts } from "./evidence.ts";
import {
  executionOf,
  fullSnapshot,
  scoredGate,
  uncoveredConflicts,
  valueSupport,
} from "./gates.ts";
import { judge, requirementOf, type Judgement, type Requirement } from "./judge.ts";
import {
  APPROVED,
  accumulate,
  canonical,
  hasPermission,
  initialState,
  partyToAny,
  protects,
  related,
  sameActor,
  standingObjections,
  subPlacement,
  type Chal,
  type OState,
  type Snap,
} from "./state.ts";

type Report = (rule: string, section: string, detail: string) => void;

function field(record: unknown, name: string): unknown {
  return typeof record === "object" && record !== null
    ? (record as Record<string, unknown>)[name]
    : undefined;
}
function str(record: unknown, name: string): string | null {
  const v = field(record, name);
  return typeof v === "string" ? v : null;
}

export const createOracle: OracleFactory = (world, policy) => {
  const s = initialState(world, policy);
  const oracle: Oracle = {
    step: (step) => runStep(s, step),
    view: () => viewOf(s),
  };
  return oracle;
};

function runStep(s: OState, step: Step): OracleFinding[] {
  const findings: OracleFinding[] = [];
  const report: Report = (rule, section, detail) =>
    findings.push({ step: step.index, rule, section, detail });
  const { act, outcome } = step;
  const before = fullSnapshot(s, evaluate(s));
  if (act.type === "confirmProposal") confirmStep(s, act, outcome, step.created, report);
  else {
    const j = judge(s, act);
    if (act.type === "submit" && outcome.kind === "applied")
      checkIntake(s, act, step.created, report);
    compareOutcome(j, act, outcome, report);
    if (outcome.kind === "applied") applyReal(s, act, step.created, report);
    else if (outcome.kind === "proposed") recordProposal(s, j, act, outcome, step.index);
  }
  if (outcome.kind === "applied") checkRemoved(s, outcome.removed, report, before);
  if (outcome.kind === "applied") checkConflicts(s, report);
  accumulate(s, dissentRefs(s, evaluate(s)));
  return findings;
}

// ---------------------------------------------------------------------------------------------

function expectedOf(j: Judgement): "refuse" | "propose" | "apply" {
  if (j.refuse.length > 0) return "refuse";
  return j.propose.length > 0 ? "propose" : "apply";
}

function compareOutcome(j: Judgement, act: Act, outcome: Outcome, report: Report): void {
  const expected = expectedOf(j);
  if (outcome.kind === "applied") {
    if (expected === "refuse")
      for (const r of j.refuse)
        report(r.rule, r.section, `${act.type} took effect, but the rules refuse it: ${r.detail}`);
    else if (expected === "propose")
      for (const r of j.propose)
        report(
          r.rule,
          r.section,
          `${act.type} took effect at once, but it may only be proposed: ${r.detail}`,
        );
    return;
  }
  if (outcome.kind === "proposed") {
    if (expected === "refuse")
      report(
        "SHOULD-REFUSE",
        j.refuse.map((r) => r.section).join("; "),
        `${act.type} was recorded as proposed, but the rules refuse it outright: ${j.refuse.map((r) => `${r.rule}: ${r.detail}`).join("; ")}`,
      );
    else if (expected === "apply" && j.over === "full")
      report(
        "OVER-PROPOSED",
        "13.5 rule 4, 10.9",
        `${act.type} takes no objection away that the rules protect, and takes effect at once; the model proposed it`,
      );
    else if (expected === "propose") {
      const missing = j.removes.filter((k) => !outcome.removes.includes(k));
      if (missing.length > 0)
        report(
          "PROPOSAL-NAMES",
          "10.9 step 6",
          `the proposal does not name ${missing.join(", ")}, which the act would take away`,
        );
    }
    return;
  }
  if (j.over === "none") return;
  if (expected === "apply")
    report(
      "OVER-REFUSED",
      "12.3, 13.5",
      `${act.type} is allowed at once by the rules; the model refused it (${outcome.reason})`,
    );
  else if (expected === "propose" && !j.refuseAcceptable)
    report(
      "OVER-REFUSED",
      j.propose.map((r) => r.section).join("; "),
      `${act.type} should be recorded as proposed (${j.propose.map((r) => r.rule).join(", ")}); the model refused it (${outcome.reason})`,
    );
}

function applyReal(s: OState, act: Act, created: CreatedRecord[], report: Report): void {
  if (act.type === "revalidate" && act.situationGone) checkSituationGone(s, act, created, report);
  if (act.type === "verify") checkContradiction(s, act, act.actor, created, report);
  const res = applyEffects(s, act, created, true);
  for (const i of res.issues) report(i.rule, i.section, i.detail);
  if (res.merge !== undefined) {
    const m = created.find((c) => c.collection === "merges");
    const cont = str(m?.record, "continuing");
    const merged = str(m?.record, "merged");
    if (
      cont !== null &&
      merged !== null &&
      (cont !== res.merge.continuing || merged !== res.merge.merged)
    )
      report(
        "MERGE-CONTINUING",
        "8.5, 6.1",
        `the record discovered first, ${res.merge.continuing}, continues and ${res.merge.merged} becomes merged; the model's merge record has ${merged ?? "?"} merged into ${cont ?? "?"}`,
      );
  }
  registerExtras(s, created, res.consumed, report);
  widen(s, res.touched);
  refineScored(s, res.touched);
  markActedOn(s, act, act.actor);
}

/** Records the service created on its own in the step: their content is taken from the model's copy. */
function registerExtras(
  s: OState,
  created: CreatedRecord[],
  consumed: Set<string>,
  report: Report,
): void {
  for (const c of created) {
    if (consumed.has(`${c.collection}:${c.id}`)) continue;
    const r = c.record;
    if (c.collection === "challenges") {
      const opp = str(r, "opportunity");
      const target = field(r, "target") as { kind: string; id: Id } | undefined;
      const author = field(r, "raisedBy") as Act["actor"] | undefined;
      if (opp === null || target === undefined || author === undefined) continue;
      const sides = field(r, "sides");
      newChallenge(s, c.id, opp, {
        target,
        objection: field(r, "objection") as Chal["objection"],
        severity: (field(r, "severity") as "note" | "material" | "blocking") ?? "blocking",
        author,
        sides:
          Array.isArray(sides) && sides.length === 2 ? [String(sides[0]), String(sides[1])] : null,
      });
    } else if (c.collection === "requests") {
      const opp = str(r, "opportunity");
      const author = field(r, "openedBy") as Act["actor"] | undefined;
      if (opp !== null && author !== undefined)
        s.reqs.set(c.id, { id: c.id, origin: opp, author, open: true });
    } else if (c.collection === "holds") {
      const subject = field(r, "subject") as ActOf<"placeHold">["subject"] | undefined;
      const author = field(r, "placedBy") as Act["actor"] | undefined;
      if (subject === undefined || author === undefined) continue;
      const atIntake = field(r, "atIntake") === true;
      s.holds.set(c.id, {
        id: c.id,
        subject,
        origin:
          subject.kind === "opportunity"
            ? subject.id
            : subject.kind === "submission"
              ? subPlacement(s, subject.id)
              : null,
        author,
        state: atIntake ? "intake" : field(r, "confirmed") === true ? "confirmed" : "provisional",
        released: false,
      });
    } else if (c.collection === "opportunities") {
      report(
        "RECORD-UNEXPECTED",
        "8.1, 8.3",
        `the model created opportunity ${c.id}, which no rule creates in this step`,
      );
    }
  }
}

/** Intake (8.1, 8.3), lineage and possible duplicates, judged before the step is applied. */
function checkIntake(
  s: OState,
  act: ActOf<"submit">,
  created: CreatedRecord[],
  report: Report,
): void {
  const d = intakeDecision(s, act);
  const opps = created.filter((c) => c.collection === "opportunities");
  const sub = created.find((c) => c.collection === "submissions");
  const intake = str(sub?.record, "intakeOpportunity");
  if (d.attachTo !== null) {
    if (opps.length > 0)
      report(
        "LINEAGE",
        "8.2, 8.3",
        `strong identifier ${act.strongId} is held by the open opportunity ${d.attachTo} of the same tree: the submission attaches to it, yet the model created ${opps.map((o) => o.id).join(", ")}`,
      );
    else if (
      intake !== null &&
      intake !== d.attachTo &&
      (!s.recs.has(intake) || canonical(s, intake) !== d.attachTo)
    )
      report(
        "CANONICAL",
        "8.3, 12.9 point 3",
        `the submission belongs to ${d.attachTo}; the model resolved it to ${intake}`,
      );
    return;
  }
  const newOpp = opps[0];
  if (newOpp === undefined) {
    report(
      "LINEAGE",
      "8.3",
      `no open opportunity of the tree holds ${act.strongId}: a new opportunity is created${d.predecessor === null ? "" : ` naming ${d.predecessor} as its predecessor`}; the model created none${intake === null ? "" : ` and resolved the submission to ${intake}`}`,
    );
    return;
  }
  const pred = str(newOpp.record, "predecessor");
  if (pred !== d.predecessor) {
    const equivalent =
      pred !== null &&
      d.predecessor !== null &&
      s.recs.has(pred) &&
      canonical(s, pred) === canonical(s, d.predecessor);
    report(
      equivalent ? "LINEAGE-NAME" : "LINEAGE",
      "8.3, 4 rule 6, 8.5, the inheritance rule",
      `the new opportunity ${newOpp.id} succeeds ${d.predecessor ?? "no record"}; the model's record names ${pred ?? "no predecessor"}`,
    );
  }
  if (intake !== null && intake !== newOpp.id)
    report(
      "CANONICAL",
      "8.3, 12.9 point 3",
      `the submission belongs to the new opportunity ${newOpp.id}; the model resolved it to ${intake}`,
    );
  const dups = created.filter(
    (c) => c.collection === "challenges" && field(c.record, "objection") === "duplicate",
  );
  for (const other of d.duplicatesWith) {
    const found = dups.find((c) => {
      const t = field(c.record, "target") as { id?: string } | undefined;
      return (
        str(c.record, "opportunity") === newOpp.id &&
        t?.id !== undefined &&
        s.recs.has(t.id) &&
        canonical(s, t.id) === other
      );
    });
    if (found === undefined)
      report(
        "POSSIBLE-DUPLICATE",
        "8.2, 8.3",
        `${act.strongId} is held by the open ${other} of another tree: a possible duplicate against the newer record ${newOpp.id} is recorded; the model recorded none`,
      );
    else if (field(found.record, "severity") !== "blocking")
      report(
        "POSSIBLE-DUPLICATE",
        "8.3",
        `the possible duplicate ${found.id} stands against a record that has not left triage and is raised as blocking`,
      );
  }
  for (const c of dups)
    if (str(c.record, "opportunity") !== newOpp.id)
      report(
        "POSSIBLE-DUPLICATE",
        "8.3",
        `the possible duplicate ${c.id} stands against the newer record only (${newOpp.id}), not ${str(c.record, "opportunity") ?? "?"}`,
      );
}

function permissionFor(act: Act): Permission | null {
  switch (act.type) {
    case "resolveChallenge":
    case "releaseHold":
    case "confirmBlocking":
    case "verify":
      return "verify";
    case "reassign":
    case "merge":
    case "correctCategory":
    case "triage":
      return "review";
    default:
      return null;
  }
}

function markActedOn(s: OState, act: Act, actor: Act["actor"]): void {
  if (act.type !== "resolveChallenge" && act.type !== "confirmBlocking") return;
  const c = s.chals.get(act.challenge);
  if (c !== undefined && !sameActor(c.author, actor)) c.actedOnByOthers = true;
}

function recordProposal(
  s: OState,
  j: Judgement,
  act: Act,
  outcome: Extract<Outcome, { kind: "proposed" }>,
  index: number,
): void {
  const fallback: Requirement = j.refuse.length > 0 || s.policy.od30 === "c" ? "human" : "second";
  s.proposals.set(outcome.proposal, {
    id: outcome.proposal,
    act,
    step: index,
    requirement: requirementOf(j) ?? fallback,
    permission: j.permission ?? permissionFor(act),
    modelRemoves: [...outcome.removes],
    status: "pending",
  });
  markActedOn(s, act, act.actor);
}

/** Rule 6 and OD-30: a confirmation is judged again on what is current. */
function confirmStep(
  s: OState,
  act: ActOf<"confirmProposal">,
  outcome: Outcome,
  created: CreatedRecord[],
  report: Report,
): void {
  const p = s.proposals.get(act.proposal);
  const refusals: { rule: string; section: string; detail: string }[] = [];
  const no = (rule: string, section: string, detail: string): void => {
    refusals.push({ rule, section, detail });
  };
  const confirmer = act.actor;
  if (p === undefined || p.status !== "pending")
    no("PROPOSAL", "10.9, 13.5 rule 6", `proposal ${act.proposal} is not pending`);
  else if (confirmer.kind === "service")
    no("SERVICE-AUTHORITY", "13.5 rule 4", "the service confirms no proposal");
  else {
    const inner = judge(s, p.act, confirmer);
    for (const r of inner.refuse)
      if (confirmer.kind !== "human" || !r.identity)
        no(r.rule, `${r.section}; 13.5 rule 6`, `on what is current: ${r.detail}`);
    const unnamed = inner.removes.filter((k) => !p.modelRemoves.includes(k));
    if (unnamed.length > 0)
      no(
        "RULE-6",
        "10.9, 13.5 rule 6",
        `the comparison now finds ${unnamed.join(", ")}, which the proposal did not name`,
      );
    const now = requirementOf(inner);
    const req: Requirement = p.requirement === "human" || now === "human" ? "human" : "second";
    if (confirmer.kind === "agent") {
      const proposer = p.act.actor;
      if (req === "human") {
        const human = inner.propose.find(
          (r) =>
            r.rule.startsWith("HUMAN-AUTHORITY") ||
            r.rule === "EXECUTION-RESTORED" ||
            r.rule === "HUMAN-ONLY-RESOLUTION",
        );
        no(
          human !== undefined ? "HUMAN-AUTHORITY" : "RULE-4",
          human !== undefined ? "10.7, 12.8, 13.5" : "13.5 rule 4; OD-30",
          human !== undefined
            ? `only the human supervisor confirms it: ${human.detail}`
            : `under OD-30 (${s.policy.od30}) only the human supervisor confirms this proposal`,
        );
      } else {
        const perm = p.permission;
        if (perm !== null && !hasPermission(s, confirmer, perm))
          no(
            "RULE-4",
            "13.5 rule 4; OD-30 (b)",
            `the second party must hold the ${perm} permission`,
          );
        if (proposer.kind === "agent" && related(s, proposer.id, confirmer.id))
          no(
            "RULE-4",
            "13.5 rules 4 and 5; OD-30 (b)",
            `agent ${confirmer.id} is the proposer or related to it, and is not a second unrelated party`,
          );
        if (partyToAny(s, confirmer, inner.partyScope))
          no("RULE-2", "13.5 rule 2", `agent ${confirmer.id} is a party and decides nothing here`);
      }
    }
  }
  if (outcome.kind === "applied") {
    for (const r of refusals)
      report(r.rule, r.section, `confirmation of ${act.proposal} took effect, but ${r.detail}`);
    if (p !== undefined) {
      p.status = "confirmed";
      if (p.act.type === "verify") checkContradiction(s, p.act, confirmer, created, report);
      const res = applyEffects(s, p.act, created, true, confirmer);
      for (const i of res.issues) report(i.rule, i.section, i.detail);
      registerExtras(s, created, res.consumed, report);
      widen(s, res.touched);
      refineScored(s, res.touched);
      markActedOn(s, p.act, confirmer);
    }
  }
}

/** 12.6: a situation found gone on an opportunity approved for execution is a blocking challenge. */
function checkSituationGone(
  s: OState,
  act: ActOf<"revalidate">,
  created: CreatedRecord[],
  report: Report,
): void {
  const id = canonical(s, act.opportunity);
  if (!(s.recs.get(id)?.statuses.includes(APPROVED) ?? false)) return;
  const raised = created.some(
    (c) =>
      c.collection === "challenges" &&
      field(c.record, "objection") === "situation-gone" &&
      field(c.record, "severity") === "blocking",
  );
  const open = standingObjections(s).some(
    (o) =>
      o.kind === "challenge" &&
      s.chals.get(o.id)?.objection === "situation-gone" &&
      protects(s, o).includes(id),
  );
  if (!raised && (s.policy.serviceRecordsOwnFindingAlways || !open))
    report(
      "SITUATION-GONE",
      "12.6, 10.9",
      `revalidation found the situation of ${id}, approved for execution, gone: the service raises a blocking situation-gone challenge, and the model raised none`,
    );
}

function checkRemoved(
  s: OState,
  removed: string[],
  report: Report,
  before: Map<string, Snap>,
): void {
  const standing = new Set(standingObjections(s).map((o) => o.key));
  const after = fullSnapshot(s, evaluate(s));
  /** A dissent the step left as it was: standing before and after, not moved, reduced or narrowed. */
  const unchanged = (k: string): boolean => {
    const b = before.get(k);
    const a = after.get(k);
    return (
      a !== undefined &&
      b !== undefined &&
      a.ref.canonical === b.ref.canonical &&
      a.effects.blocksGates === b.effects.blocksGates &&
      b.protects.every((r) => a.protects.includes(r))
    );
  };
  for (const k of removed)
    if (standing.has(k))
      report(
        "PROTECTION-LOST",
        "10.9, the inheritance rule",
        `the model reports that ${k} was taken away; by the rules it still stands`,
      );
    else if (k.startsWith("value:") && unchanged(k))
      report(
        "DISSENT-LOST",
        "10.9, 9.6",
        `the model reports that the dissent ${k} was taken away; by the rules its value still counts and breaches`,
      );
}

/**
 * 10.6 point 3: a conflict between what counts that no standing conflict challenge records is one
 * the service had to raise in the step that made it (A48). Reported once until it is recorded.
 */
function checkConflicts(s: OState, report: Report): void {
  const open = uncoveredConflicts(s, evaluate(s));
  const keyOf = (c: { subject: Id; members: [string, string] }): string =>
    `conflict:${c.subject}:${c.members.join("|")}`;
  const keys = new Set(open.map(keyOf));
  for (const k of [...s.reported])
    if (k.startsWith("conflict:") && !keys.has(k)) s.reported.delete(k);
  for (const c of open) {
    const k = keyOf(c);
    if (s.reported.has(k)) continue;
    s.reported.add(k);
    report(
      "CONFLICT",
      "10.6",
      `${c.members.join(" and ")} both count and disagree beyond the tolerance on ${c.dimension} of ${c.subject}: the service raises a blocking conflict challenge, and none stands`,
    );
  }
}

/**
 * The supervisor's round-4 requirement (A34): a counted confirmation that cites new corroborating
 * evidence, of an item whose refutation is in effect, changes nothing, and the service records the
 * contradiction as a blocking challenge in the same step.
 */
function checkContradiction(
  s: OState,
  act: ActOf<"verify">,
  by: Act["actor"],
  created: CreatedRecord[],
  report: Report,
): void {
  if (act.result !== "confirmed" || by.kind === "human" || act.corroborating === undefined) return;
  if (!verifierCounts(s, by, act.item)) return;
  const ev = evaluate(s);
  const st = ev.items.get(act.item);
  const item = s.items.get(act.item);
  const c = s.items.get(act.corroborating);
  const cs = ev.items.get(act.corroborating);
  if (st?.refuted !== true || item === undefined || c === undefined || cs === undefined) return;
  if (cs.refuted || rank(cs.raw) < rank("captured") || !itemUsable(s, c)) return;
  if (c.source === item.source || sameActor(c.by, item.by)) return;
  if (c.by.kind === "agent" && item.by.kind === "agent" && related(s, c.by.id, item.by.id)) return;
  const raised = created.some(
    (x) =>
      x.collection === "challenges" &&
      field(x.record, "objection") === "contradiction" &&
      field(x.record, "severity") === "blocking",
  );
  const standing = [...s.chals.values()].some(
    (x) => x.end === null && x.objection === "contradiction" && x.target.id === act.item,
  );
  if (!raised && !standing)
    report(
      "CONTRADICTION-REVIEW",
      "9.3 rule 2; the supervisor's round-4 requirement",
      `the confirmation of ${act.item} cites new evidence (${act.corroborating}) against a refutation in effect (${st.by ?? "?"}): it changes nothing, and the service records the contradiction as a blocking challenge; the model recorded none`,
    );
}

/** T7 on a snapshot whose scored conditions fail (11.4): a touched record cannot stay qualified. */
function refineScored(s: OState, touched: Id[] | "all"): void {
  const ids = touched === "all" ? [...s.recs.keys()] : [...new Set(touched)];
  const ev = evaluate(s);
  for (const id of ids) {
    const rec = s.recs.get(id);
    if (rec === undefined || !rec.statuses.includes("qualified")) continue;
    if (scoredGate(s, ev, id, "qualification").result !== "fail") continue;
    rec.statuses = [
      ...new Set([...rec.statuses.filter((x) => x !== "qualified"), "under-review"]),
    ].sort();
  }
}

function viewOf(s: OState): OracleView {
  const objections = standingObjections(s)
    .map((o) => ({
      key: o.key,
      kind: o.kind as "challenge" | "request" | "hold",
      origin: o.origin,
      canonical: o.canonical,
      protects: protects(s, o),
      author: o.author,
    }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const canonicalMap: Record<Id, Id> = {};
  const status: Record<Id, string> = {};
  for (const r of s.recs.values()) {
    canonicalMap[r.id] = canonical(s, r.id);
    status[r.id] = [...r.statuses].sort().join("|");
  }
  // Round 4: evidence, values and execution (SPECIFICATION.md, section 14).
  const ev = evaluate(s);
  const items: OracleView["items"] = {};
  for (const [id, st] of ev.items)
    items[id] = { refuted: st.refuted, level: st.refuted ? st.raw : st.level };
  const values: OracleView["values"] = {};
  for (const v of s.values.values())
    values[v.id] = { standing: ev.counts.get(v.id) === true, support: valueSupport(s, ev, v) };
  const dissents = dissentRefs(s, ev)
    .flatMap((r) => {
      const d = ev.dissents.get(r.id);
      return d?.standing === true ? [{ key: r.key, kind: d.kind, protects: protects(s, r) }] : [];
    })
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const execution: OracleView["execution"] = {};
  for (const r of s.recs.values())
    if (r.statuses.includes(APPROVED)) execution[r.id] = executionOf(s, ev, r.id);
  return {
    objections,
    canonical: canonicalMap,
    status,
    items,
    values,
    dissents,
    execution,
  };
}
