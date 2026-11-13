// What an act does to the oracle's state when it takes effect, by the documents' rules. The
// oracle applies an act here when the model applied it (so that later steps are judged on the world
// the model is in), and on a copy of its state to make the comparison of 10.9.

import type { Act, Actor, Id } from "../governance/types.ts";
import type { CreatedRecord } from "./interface.ts";
import {
  APPROVED,
  CLOSED_PREDECESSOR,
  T14_T15_FROM,
  against,
  canonical,
  challengeInEffect,
  couldBe,
  hasPermission,
  isOpen,
  isPossibleDuplicate,
  partyToAny,
  placeholderId,
  prohibited,
  protects,
  standingObjections,
  strongIdsOf,
  subPlacement,
  treeOf,
  type Chal,
  type OState,
  type Rec,
} from "./state.ts";

export type ActOf<T extends Act["type"]> = Extract<Act, { type: T }>;

export interface Issue {
  rule: string;
  section: string;
  detail: string;
}

export interface Applied {
  /** Records whose standing or score may have changed: their T6/T7 status becomes uncertain. */
  touched: Id[] | "all";
  consumed: Set<string>;
  issues: Issue[];
  /** For a merge: what the oracle decided continues. */
  merge?: { merged: Id; continuing: Id };
}

export interface IntakeDecision {
  attachTo: Id | null;
  predecessor: Id | null;
  /** Open records of other category trees that hold the identifier: a possible duplicate each (8.2, 8.3). */
  duplicatesWith: Id[];
}

/** Section 8.3, with 8.5's passing of identifiers and C7's correction for lineage. */
export function intakeDecision(s: OState, act: ActOf<"submit">): IntakeDecision {
  const tree = treeOf(s, act.category);
  const recs = [...s.recs.values()].sort((a, b) => a.seq - b.seq);
  const holders = recs.filter(
    (r) => canonical(s, r.id) === r.id && isOpen(r) && strongIdsOf(s, r.id).includes(act.strongId),
  );
  const same = holders.filter((r) => treeOf(s, r.category) === tree);
  const closed = recs.filter(
    (r) =>
      canonical(s, r.id) === r.id &&
      !isOpen(r) &&
      r.statuses.some((x) => (CLOSED_PREDECESSOR as readonly string[]).includes(x)) &&
      strongIdsOf(s, r.id).includes(act.strongId),
  );
  // AMBIGUITY A3: prefer the same tree; then the end of a chain; then the latest discovered.
  const pool = closed.some((r) => treeOf(s, r.category) === tree)
    ? closed.filter((r) => treeOf(s, r.category) === tree)
    : closed;
  const ends = pool.filter((r) => !pool.some((o) => o.predecessor === r.id));
  const chosen = (ends.length > 0 ? ends : pool).at(-1) ?? null;
  return {
    attachTo: same[0]?.id ?? null,
    predecessor: same.length > 0 ? null : (chosen?.id ?? null),
    duplicatesWith: same.length > 0 ? [] : holders.map((r) => r.id),
  };
}

export function t16Target(rec: Rec): string {
  if (!rec.hadFull) return "discovered";
  if (!rec.categoryConfirmed) return "submitted";
  return "under-review";
}

function setStatus(rec: Rec | undefined, to: string): void {
  if (rec !== undefined) rec.statuses = [to];
}

/** T7 at the moment an objection that fails a standing condition is opened (11.4). */
function sendBackToReview(s: OState, recs: Id[], certain: boolean): void {
  for (const r of recs) {
    const rec = s.recs.get(r);
    if (rec === undefined || !rec.statuses.includes("qualified")) continue;
    const rest = rec.statuses.filter((x) => x !== "qualified" || !certain);
    rec.statuses = [...new Set([...rest, "under-review"])];
  }
}

/**
 * T6 and T7 decided by the service on scored conditions, which this oracle does not reconstruct:
 * a touched record in review or qualified may be either afterwards, except where a standing
 * condition decides (11.4).
 */
export function widen(s: OState, touched: Id[] | "all"): void {
  const ids = touched === "all" ? [...s.recs.keys()] : [...new Set(touched)];
  for (const id of ids) {
    const rec = s.recs.get(id);
    if (rec === undefined) continue;
    const st = new Set(rec.statuses);
    const a = against(s, id);
    if (st.has("qualified")) {
      st.add("under-review");
      if (a.request || a.gates) st.delete("qualified");
    } else if (st.has("under-review") && !a.request && !a.gates && !a.suspended) {
      if (rec.categoryConfirmed) st.add("qualified");
    }
    rec.statuses = [...st].sort();
  }
}

function take(
  created: CreatedRecord[],
  consumed: Set<string>,
  collection: string,
): CreatedRecord | undefined {
  const c = created.find(
    (x) => x.collection === collection && !consumed.has(`${x.collection}:${x.id}`),
  );
  if (c !== undefined) consumed.add(`${c.collection}:${c.id}`);
  return c;
}

function field(record: unknown, name: string): unknown {
  return typeof record === "object" && record !== null
    ? (record as Record<string, unknown>)[name]
    : undefined;
}

function contribute(
  s: OState,
  actor: Actor,
  record: Id,
  kind: "submission" | "evidence" | "assessment" | "verification" | "challenge",
): void {
  if (actor.kind === "agent") s.contributions.push({ agent: actor.id, record, kind });
}

export function newChallenge(
  s: OState,
  id: Id,
  origin: Id,
  fields: Pick<Chal, "target" | "objection" | "severity" | "author" | "sides">,
): Chal {
  const ref = {
    key: `challenge:${id}`,
    kind: "challenge" as const,
    id,
    author: fields.author,
    origin,
    canonical: canonical(s, origin),
  };
  const scope = protects(s, ref);
  const c: Chal = {
    id,
    origin,
    ...fields,
    raisedInEffect:
      fields.author.kind === "agent" &&
      hasPermission(s, fields.author, "verify") &&
      !partyToAny(s, fields.author, scope),
    confirmedBlocking: false,
    end: null,
    actedOnByOthers: false,
  };
  s.chals.set(id, c);
  afterChallengeRaised(s, c);
  return c;
}

export function afterChallengeRaised(s: OState, c: Chal): void {
  const ref = standingObjections(s).find((o) => o.key === `challenge:${c.id}`);
  if (ref === undefined) return;
  const scope = protects(s, ref);
  if (challengeInEffect(c) && !isPossibleDuplicate(c)) sendBackToReview(s, scope, true);
  else if (c.objection === "legal-concern" || c.objection === "situation-gone")
    sendBackToReview(s, scope, false);
}

function closeInvestigationsOf(s: OState, rec: Id): void {
  for (const inv of s.investigations.values())
    if (inv.open && canonical(s, inv.opportunity) === canonical(s, rec)) inv.open = false;
}

function objectionScope(s: OState, key: string): Id[] {
  const o = standingObjections(s).find((x) => x.key === key);
  return o === undefined ? [] : protects(s, o);
}

export function applyEffects(
  s: OState,
  act: Act,
  created: CreatedRecord[],
  real: boolean,
): Applied {
  const consumed = new Set<string>();
  const issues: Issue[] = [];
  const out: Applied = { touched: [], consumed, issues };
  const idFor = (collection: string, kind: string): { id: Id; record: unknown } => {
    const c = real ? take(created, consumed, collection) : undefined;
    if (c !== undefined) return { id: c.id, record: c.record };
    if (real)
      issues.push({
        rule: "RECORD-MISSING",
        section: "12.4",
        detail: `${act.type} took effect but the model created no record in "${collection}"`,
      });
    return { id: placeholderId(s, kind), record: undefined };
  };
  const rec = (id: Id): Rec | undefined => s.recs.get(id);
  const a = act;
  switch (a.type) {
    case "submit": {
      const d = intakeDecision(s, a);
      const createdOpp = real
        ? created.find(
            (x) => x.collection === "opportunities" && !consumed.has(`opportunities:${x.id}`),
          )
        : undefined;
      const sub = real ? take(created, consumed, "submissions") : undefined;
      const subId = sub?.id ?? placeholderId(s, "submission");
      let target = d.attachTo;
      if (target === null || createdOpp !== undefined) {
        // A new record; where the model made one although a record holds the identifier, the
        // oracle follows the model's world and has already reported the lineage finding.
        const id = createdOpp?.id ?? (real ? null : placeholderId(s, "opportunity"));
        if (createdOpp !== undefined) consumed.add(`opportunities:${createdOpp.id}`);
        if (id === null) {
          const named = field(sub?.record, "intakeOpportunity");
          target = typeof named === "string" && s.recs.has(named) ? named : null;
        } else {
          s.recs.set(id, {
            id,
            seq: s.nextSeq++,
            strongId: a.strongId,
            category: a.category,
            categoryConfirmed: false,
            hadFull: a.kind === "full",
            statuses: [a.kind === "lead" ? "discovered" : "submitted"],
            predecessor: d.attachTo === null ? d.predecessor : null,
            closedBy: null,
            approval: null,
            submitter: a.actor,
          });
          target = id;
        }
      } else {
        const r = rec(target);
        if (r !== undefined && a.kind === "full") {
          r.hadFull = true;
          // AMBIGUITY A4: a full submission attached to a lead may or may not complete it (T2).
          if (r.statuses.includes("discovered"))
            r.statuses = [...new Set([...r.statuses, "submitted"])].sort();
        }
      }
      if (target !== null) {
        s.subs.set(subId, { id: subId, submitter: a.actor, placements: [target] });
        contribute(s, a.actor, subId, "submission");
      }
      out.touched = target === null ? [] : [canonical(s, target)];
      break;
    }
    case "submitFull": {
      const r = rec(a.opportunity);
      if (r !== undefined) {
        r.hadFull = true;
        if (r.statuses.includes("discovered")) setStatus(r, "submitted");
      }
      contribute(s, a.actor, a.opportunity, "assessment");
      break;
    }
    case "attachEvidence": {
      const { id } = idFor("items", "item");
      s.items.set(id, {
        id,
        opportunity: a.opportunity,
        submission: a.submission ?? null,
        source: a.source,
        by: a.actor,
      });
      const placed = a.submission !== undefined ? subPlacement(s, a.submission) : null;
      contribute(s, a.actor, placed ?? a.opportunity, "evidence");
      out.touched = [canonical(s, placed ?? a.opportunity)];
      break;
    }
    case "assess": {
      for (const col of ["assessments", "values", "assumptions"]) {
        for (;;) {
          const c = real ? take(created, consumed, col) : undefined;
          if (c === undefined) break;
          s.assessed.set(c.id, { opportunity: a.opportunity, by: a.actor });
        }
      }
      contribute(s, a.actor, a.opportunity, "assessment");
      out.touched = [canonical(s, a.opportunity)];
      break;
    }
    case "retract": {
      const as = s.assessed.get(a.assessment);
      out.touched = as === undefined ? "all" : [canonical(s, as.opportunity)];
      break;
    }
    case "verify": {
      const it = s.items.get(a.item);
      if (it !== undefined) {
        const placed = it.submission !== null ? subPlacement(s, it.submission) : null;
        contribute(s, a.actor, placed ?? it.opportunity, "verification");
        out.touched = [canonical(s, placed ?? it.opportunity)];
      }
      break;
    }
    case "raiseChallenge": {
      const { id } = idFor("challenges", "challenge");
      newChallenge(s, id, a.opportunity, {
        target: a.target,
        objection: a.objection,
        severity: a.severity,
        author: a.actor,
        sides: null,
      });
      contribute(s, a.actor, a.opportunity, "challenge");
      break;
    }
    case "confirmBlocking": {
      const c = s.chals.get(a.challenge);
      if (c !== undefined) {
        c.confirmedBlocking = true;
        afterChallengeRaised(s, c);
      }
      break;
    }
    case "resolveChallenge": {
      const c = s.chals.get(a.challenge);
      if (c === undefined) break;
      const scope = objectionScope(s, `challenge:${c.id}`);
      c.end = a.resolution;
      if (a.resolution === "upheld" && c.objection === "situation-gone") {
        // 12.6: upheld, it withdraws an approval (T12) or the opportunity expires (T15).
        const r = rec(canonical(s, c.origin));
        if (couldBe(r, [APPROVED]) && r !== undefined) {
          setStatus(r, "qualified");
          r.approval = null;
        } else if (couldBe(r, T14_T15_FROM) && r !== undefined) {
          setStatus(r, "expired");
          r.closedBy = a.actor;
          closeInvestigationsOf(s, r.id);
        }
      }
      out.touched = scope.length > 0 ? scope : [canonical(s, c.origin)];
      break;
    }
    case "withdrawChallenge": {
      const c = s.chals.get(a.challenge);
      if (c === undefined) break;
      out.touched = objectionScope(s, `challenge:${c.id}`);
      c.end = "withdrawn";
      break;
    }
    case "openRequest": {
      const { id } = idFor("requests", "request");
      s.reqs.set(id, { id, origin: a.opportunity, author: a.actor, open: true });
      sendBackToReview(s, objectionScope(s, `request:${id}`), true);
      break;
    }
    case "closeRequest": {
      const r = s.reqs.get(a.request);
      if (r === undefined) break;
      out.touched = objectionScope(s, `request:${r.id}`);
      r.open = false;
      break;
    }
    case "placeHold": {
      const { id } = idFor("holds", "hold");
      const origin =
        a.subject.kind === "opportunity"
          ? a.subject.id
          : a.subject.kind === "submission"
            ? subPlacement(s, a.subject.id)
            : null;
      s.holds.set(id, {
        id,
        subject: a.subject,
        origin,
        author: a.actor,
        state: a.actor.kind === "human" ? "confirmed" : "provisional",
        released: false,
      });
      break;
    }
    case "confirmHold": {
      const h = s.holds.get(a.hold);
      if (h === undefined) break;
      h.state = "confirmed";
      out.touched = objectionScope(s, `hold:${h.id}`);
      break;
    }
    case "releaseHold": {
      const h = s.holds.get(a.hold);
      if (h === undefined) break;
      out.touched = objectionScope(s, `hold:${h.id}`);
      h.released = true;
      break;
    }
    case "reassign": {
      const sub = s.subs.get(a.submission);
      if (sub === undefined) break;
      const from = subPlacement(s, a.submission);
      sub.placements.push(a.to);
      out.touched = [...(from === null ? [] : [canonical(s, from)]), canonical(s, a.to)];
      break;
    }
    case "merge": {
      const ca = canonical(s, a.a);
      const cb = canonical(s, a.b);
      const ra = rec(ca);
      const rb = rec(cb);
      if (ra === undefined || rb === undefined || ca === cb) break;
      const [cont, merged] = ra.seq <= rb.seq ? [ra, rb] : [rb, ra];
      const { id } = idFor("merges", "merge");
      // Possible duplicates between the two are upheld by the merge, which is their substance (8.3).
      for (const c of s.chals.values()) {
        if (c.end !== null || !isPossibleDuplicate(c)) continue;
        const pair = [canonical(s, c.origin), canonical(s, c.target.id)];
        if (pair.includes(ca) && pair.includes(cb)) c.end = "upheld";
      }
      s.edges.set(id, { id, merged: merged.id, continuing: cont.id, inForce: true });
      setStatus(merged, "merged");
      out.merge = { merged: merged.id, continuing: cont.id };
      out.touched = [cont.id];
      break;
    }
    case "reverseMerge": {
      const e = s.edges.get(a.merge);
      if (e === undefined || !e.inForce) break;
      reverse(s, e.id);
      out.touched = [canonical(s, e.continuing), e.merged];
      break;
    }
    case "correctCategory": {
      const r = rec(canonical(s, a.opportunity));
      if (r === undefined) break;
      r.category = a.category;
      r.categoryConfirmed = true;
      if (prohibited(s, a.category) && !couldBe(r, [APPROVED]) && couldBe(r, T14_T15_FROM)) {
        setStatus(r, "rejected");
        r.closedBy = { kind: "service" };
      }
      out.touched = [r.id];
      break;
    }
    case "triage": {
      const r = rec(a.opportunity);
      if (r !== undefined) {
        setStatus(r, "under-review");
        r.categoryConfirmed = true;
      }
      break;
    }
    case "qualify":
      setStatus(rec(a.opportunity), "qualified");
      break;
    case "approveExecution": {
      const r = rec(a.opportunity);
      setStatus(r, APPROVED);
      if (r !== undefined) r.approval = { validUntil: a.validUntil ?? null };
      break;
    }
    case "startVenture":
      setStatus(rec(a.opportunity), "active-venture");
      break;
    case "revoke": {
      const r = rec(a.opportunity);
      setStatus(r, "qualified");
      if (r !== undefined) r.approval = null;
      out.touched = [a.opportunity];
      break;
    }
    case "reject":
    case "expire": {
      const r = rec(a.opportunity);
      if (r === undefined) break;
      setStatus(r, a.type === "reject" ? "rejected" : "expired");
      r.closedBy = a.actor;
      closeInvestigationsOf(s, r.id);
      break;
    }
    case "reopen": {
      const r = rec(a.opportunity);
      if (r === undefined) break;
      const e = [...s.edges.values()].find((x) => x.inForce && x.merged === r.id);
      if (e !== undefined) {
        reverse(s, e.id);
        out.touched = [canonical(s, e.continuing), r.id];
      } else {
        setStatus(r, t16Target(r));
        r.closedBy = null;
      }
      break;
    }
    case "approveInvestigation": {
      const r = rec(a.opportunity);
      setStatus(r, "approved-for-investigation");
      const { id } = idFor("investigations", "investigation");
      s.investigations.set(id, {
        id,
        opportunity: a.opportunity,
        approvedBy: a.actor,
        open: true,
      });
      break;
    }
    case "closeInvestigation": {
      const inv = s.investigations.get(a.investigation);
      if (inv === undefined) break;
      inv.open = false;
      const r = rec(canonical(s, inv.opportunity));
      if (r !== undefined && r.statuses.includes("approved-for-investigation"))
        setStatus(r, "qualified");
      out.touched = r === undefined ? [] : [r.id];
      break;
    }
    case "revalidate": {
      const r = rec(canonical(s, a.opportunity));
      if (r === undefined) break;
      if (a.situationGone && !couldBe(r, [APPROVED]) && couldBe(r, T14_T15_FROM)) {
        setStatus(r, "expired");
        r.closedBy = { kind: "service" };
        closeInvestigationsOf(s, r.id);
      }
      out.touched = [r.id];
      break;
    }
    case "advanceTime": {
      s.now += a.days;
      // T12 by the service at the end of a validity the oracle cannot date (SPECIFICATION 8).
      for (const r of s.recs.values())
        if (r.approval?.validUntil != null && r.statuses.includes(APPROVED))
          r.statuses = [...new Set([...r.statuses, "qualified"])].sort();
      out.touched = "all";
      break;
    }
    case "setSource":
      s.sources.set(a.source, { rated: a.rated, blocked: a.blocked });
      out.touched = "all";
      break;
    case "publishProfile":
    case "setRate":
      out.touched = "all";
      break;
    case "confirmProposal":
    case "startTask":
    case "nameTaskToContinue":
    case "spend":
      break;
  }
  return out;
}

/** T16 from `merged`: the merged record is reopened and its identifiers return (8.5). */
function reverse(s: OState, edgeId: Id): void {
  const e = s.edges.get(edgeId);
  if (e === undefined) return;
  e.inForce = false;
  const r = s.recs.get(e.merged);
  if (r !== undefined) {
    setStatus(r, t16Target(r));
    r.closedBy = null;
  }
}
