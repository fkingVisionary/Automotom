// Round 4: why the model and the second oracle see evidence, values, dissents and execution
// differently, from the root. A difference of an item is explained by a reading of the item's own
// records; whatever rests on an item (a computation, a value, a dissent, an approval) inherits its
// cause. Each rule checks the model's records for the reading's own circumstances, so that it cannot
// explain a difference it did not cause. Anything not explained stays unclassified and fails the
// comparison. The readings are the supervisor's to decide (RESULTS.md, section 9).

import {
  approvalActionable,
  canonicalOpportunity,
  corroborates,
  corroboratesParentsByLevelOnly,
  derivedMatches,
  itemLevel,
  personDecided,
  relatedUnder,
  supportsAtExecution,
  valueCountsForStanding,
} from "../governance/model.ts";
import type { Actor, Config, Id, State } from "../governance/model.ts";
import type { OracleView } from "../oracle2/interface.ts";

export interface Explanation {
  items: Map<Id, string>;
  values: Map<Id, string>;
  dissents: Map<string, string>;
  execution: Map<Id, string>;
}

const cache = new WeakMap<State, WeakMap<OracleView, Explanation>>();

/** The causes of this step's differences, computed once per state and view. */
export function explain(state: State, cfg: Config, view: OracleView): Explanation {
  let byView = cache.get(state);
  if (byView === undefined) {
    byView = new WeakMap();
    cache.set(state, byView);
  }
  const known = byView.get(view);
  if (known !== undefined) return known;
  const out = compute(state, cfg, view);
  byView.set(view, out);
  return out;
}

const RANK: Record<string, number> = { claimed: 0, captured: 1, corroborated: 2, verified: 3 };

function itemDiffers(state: State, cfg: Config, view: OracleView, id: Id): boolean {
  const it = view.items[id];
  if (it === undefined || state.items[id] === undefined) return false;
  const lvl = itemLevel(state, cfg, id);
  if (it.refuted !== "unknown" && it.refuted !== (lvl === "refuted")) return true;
  return it.refuted === false && lvl !== "refuted" && !it.level.split("|").includes(lvl);
}

function compute(state: State, cfg: Config, view: OracleView): Explanation {
  const items = new Map<Id, string>();
  const values = new Map<Id, string>();
  const dissents = new Map<string, string>();
  const execution = new Map<Id, string>();
  const visiting = new Set<Id>();

  const itemCause = (id: Id): string | undefined => {
    if (items.has(id)) return items.get(id);
    if (visiting.has(id) || !itemDiffers(state, cfg, view, id)) return undefined;
    visiting.add(id);
    const cause = itemRule(id);
    visiting.delete(id);
    if (cause !== undefined) items.set(id, cause);
    return cause;
  };

  function itemRule(id: Id): string | undefined {
    const item = state.items[id];
    const it = view.items[id];
    if (item === undefined || it === undefined) return undefined;
    const lvl = itemLevel(state, cfg, id);
    const records = Object.values(state.verifications)
      .filter((r) => r.item === id && r.result !== "inconclusive")
      .sort((a, b) => a.seq - b.seq);
    const person = records.filter((r) => r.by.kind === "human").at(-1);
    // A33: a person's decision about a computation outranks its lineage in the model (RD-R4); in the
    // oracle the parents cap and refute it whatever a person decided.
    if ((item.derivedFrom ?? []).length > 0 && personDecided(state, cfg, id)) return "A33";
    // A computation follows its parents in both: a parent's explained difference explains it.
    if ((item.derivedFrom ?? []).length > 0 && person === undefined)
      for (const p of item.derivedFrom ?? []) {
        const c = itemCause(p);
        if (c !== undefined) return c;
      }
    // A corroboration rests on its second item: that item's explained difference explains it.
    if (lvl !== "refuted" && it.refuted !== true)
      for (const r of records)
        if (r.result === "confirmed" && r.corroborating !== null) {
          const c = itemCause(r.corroborating);
          if (c !== undefined) return c;
        }
    const cutoff = Math.max(
      Number.NEGATIVE_INFINITY,
      ...records.filter((r) => r.result === "reinstated").map((r) => r.seq),
    );
    const refs = records.filter(
      (r) => r.by.kind === "agent" && r.result === "refuted" && r.seq > cutoff,
    );
    // A29: a verifier's own refutation (no resolution, no confirmed proposal), each followed by a
    // verifier's confirmation: in the model it stays and the confirmation is a contradiction; in the
    // oracle verifiers disagree (9.3 rule 2, "claimed", flagged for a person).
    if (
      lvl === "refuted" &&
      it.refuted === false &&
      person === undefined &&
      refs.length > 0 &&
      refs.every(
        (r) =>
          r.adjudication === null &&
          r.proposedBy === null &&
          records.some((c) => c.by.kind === "agent" && c.result === "confirmed" && c.seq > r.seq),
      )
    )
      return "A29";
    // A32: a verifier's single refutation of an item that dissents now rest on, applied when the
    // model judged it (no objection rested on the item then); the oracle holds it while an objection
    // that would stand without it rests on the item (its fixpoint).
    if (
      lvl === "refuted" &&
      it.refuted === false &&
      person === undefined &&
      refs.length > 0 &&
      refs.every((r) => r.adjudication === null && r.proposedBy === null) &&
      Object.values(state.values).some((v) =>
        v.cites.some((c) => c.item === id && view.values[v.id]?.standing === true),
      )
    )
      return "A32";
    // CORROBORATION-CHECK: the oracle corroborates on any confirmation against a valid second item;
    // the model only on an independent-source check (9.3; the model's is the stricter).
    if (
      lvl !== "refuted" &&
      it.refuted === false &&
      it.level === "corroborated" &&
      (RANK[lvl] ?? 0) < 2 &&
      records.some(
        (r) =>
          r.by.kind === "agent" &&
          r.result === "confirmed" &&
          r.check !== "independent-source" &&
          r.corroborating !== null &&
          corroborates(state, cfg, id, r.corroborating),
      )
    )
      return "CORROBORATION-CHECK";
    // CORROBORATION-LINEAGE: the model corroborates through a computation only if every item it was
    // worked out from is independent of the item and counts (another source, no party related to the
    // item's contributor, rated, not blocked, not held); the oracle reads the parents only for a cycle
    // and for their level (9.3, "support that does not depend on whoever contributed the item"; the
    // model's is the stricter).
    if (
      lvl !== "refuted" &&
      it.refuted === false &&
      it.level === "corroborated" &&
      (RANK[lvl] ?? 0) < 2 &&
      records.some(
        (r) =>
          r.by.kind === "agent" &&
          r.result === "confirmed" &&
          r.check === "independent-source" &&
          r.corroborating !== null &&
          !corroborates(state, cfg, id, r.corroborating) &&
          corroboratesParentsByLevelOnly(state, cfg, id, r.corroborating),
      )
    )
      return "CORROBORATION-LINEAGE";
    return undefined;
  }

  const lineage = (id: Id, depth = 0): Id[] => {
    const i = state.items[id];
    if (i === undefined || depth > 16) return [id];
    return [id, ...(i.derivedFrom ?? []).flatMap((p) => lineage(p, depth + 1))];
  };
  const submittersOf = (opp: Id): Actor[] =>
    Object.values(state.submissions)
      .filter((s) => canonicalOpportunity(state, s.reassignedTo ?? s.intakeOpportunity) === opp)
      .map((s) => s.submitter);
  const valueOpp = (vid: Id): Id | undefined => {
    const v = state.values[vid];
    const a = v === undefined ? undefined : state.assessments[v.assessment];
    return a === undefined ? undefined : canonicalOpportunity(state, a.opportunity);
  };

  const valueDiffers = (vid: Id): boolean => {
    const ov = view.values[vid];
    if (ov === undefined || state.values[vid] === undefined) return false;
    return (
      (ov.standing !== "unknown" && ov.standing !== valueCountsForStanding(state, cfg, vid)) ||
      (ov.support !== "unknown" && ov.support !== supportsAtExecution(state, cfg, vid))
    );
  };
  const valueCause = (vid: Id, depth = 0): string | undefined => {
    if (values.has(vid)) return values.get(vid);
    const v = state.values[vid];
    const ov = view.values[vid];
    if (v === undefined || ov === undefined || depth > 16 || !valueDiffers(vid)) return undefined;
    // What the value rests on: an item with an explained difference explains the value.
    for (const c of v.cites)
      for (const x of lineage(c.item)) {
        const cause = itemCause(x);
        if (cause !== undefined) return cause;
      }
    for (const x of v.inputs) {
      const cause = valueCause(x, depth + 1);
      if (cause !== undefined) return cause;
    }
    const a = state.assessments[v.assessment];
    const opp = valueOpp(vid);
    if (a === undefined || opp === undefined) return undefined;
    const standing = valueCountsForStanding(state, cfg, vid);
    const support = supportsAtExecution(state, cfg, vid);
    // SCOPE: a derived value whose calculation does not give it. The service refuses it (10.3's
    // table); the model records it and counts it nowhere; the oracle, which leaves recomputation out
    // of its scope, takes the stated amount.
    if (v.basis === "derived" && !derivedMatches(state, vid) && !standing && !support)
      return "SCOPE";
    // DUPLICATE-UPHELD: a challenge of objection "duplicate" against the value itself, upheld: the
    // model leaves the value out, "according to what was disputed" (10.7); the oracle reads an upheld
    // duplicate as a merge, which leaves no value out.
    if (
      !standing &&
      Object.values(state.challenges).some(
        (c) =>
          c.objection === "duplicate" &&
          c.raisedBy.kind !== "service" &&
          c.target.kind === "value" &&
          c.target.id === vid &&
          c.resolution?.kind === "upheld",
      )
    )
      return "DUPLICATE-UPHELD";
    // A45: a foreign-currency value under rate evidence (OD-08): the model takes the latest rate
    // observed within two days on the value's record, the oracle the latest recorded, so a breach,
    // and a dissent, can be decided differently.
    if (v.currency !== null && v.currency !== "USD" && cfg.policy.rateSource === "rate-evidence")
      return "A45";
    // A43: own figures. The model counts a contributor related to a submitter as the submitter (10.4,
    // "one assessment"); the oracle only the submitter itself. The model's is the stricter.
    const subs = submittersOf(opp);
    if (
      a.assessor.kind === "agent" &&
      (!standing || !support) &&
      !subs.some((s) => s.kind === "agent" && s.id === (a.assessor as { id: Id }).id) &&
      subs.some(
        (s) => s.kind === "agent" && relatedUnder(state, cfg, s.id, (a.assessor as { id: Id }).id),
      )
    )
      return "A43";
    // A42: which of a contributor's values counts when not every one was recorded blind (10.4). The
    // model keeps the first and then each blind value or less favourable revision; the oracle, while
    // none was blind, the latest.
    const group = Object.values(state.values).filter((w) => {
      const b = state.assessments[w.assessment];
      return (
        b !== undefined &&
        !b.retracted &&
        w.dimension === v.dimension &&
        JSON.stringify(b.assessor) === JSON.stringify(a.assessor) &&
        canonicalOpportunity(state, b.opportunity) === opp
      );
    });
    if (group.length > 1 && group.some((w) => state.assessments[w.assessment]?.blind === false))
      return "A42";
    // LINEAGE-SOURCE: a computation rests on its parents' sources, and on what a confirmed hold takes
    // out, in the model (9.2, 9.5, 12.5); the oracle reads only the computation's own source.
    if (
      (!standing || !support) &&
      v.cites.some(
        (c) =>
          c.stance === "supports" &&
          lineage(c.item)
            .slice(1)
            .some((p) => {
              const i = state.items[p];
              const src = i === undefined ? undefined : state.sources[i.source];
              return (
                src === undefined ||
                !src.rated ||
                src.blocked ||
                Object.values(state.holds).some(
                  (h) =>
                    !h.released &&
                    h.confirmed &&
                    ((h.subject.kind === "source" && h.subject.id === i?.source) ||
                      (h.subject.kind === "agent" &&
                        i?.submitter.kind === "agent" &&
                        h.subject.id === i.submitter.id)),
                )
              );
            }),
      )
    )
      return "LINEAGE-SOURCE";
    return undefined;
  };

  for (const id of Object.keys(view.values)) {
    const c = valueCause(id);
    if (c !== undefined) values.set(id, c);
  }
  for (const id of Object.keys(view.items)) itemCause(id);

  // A dissent stands or not with its value: an explained difference of the value explains it.
  for (const key of new Set([
    ...view.dissents.map((d) => d.key),
    ...Object.keys(state.values).map((v) => `value:${v}`),
  ])) {
    const vid = key.slice(6);
    const v = state.values[vid];
    const c =
      values.get(vid) ??
      (v !== undefined &&
      v.currency !== null &&
      v.currency !== "USD" &&
      cfg.policy.rateSource === "rate-evidence"
        ? "A45"
        : undefined);
    if (c !== undefined) dissents.set(key, c);
  }

  // Execution: what the oracle takes as met (A55), or a difference of what the gate reads.
  for (const [opp, e] of Object.entries(view.execution)) {
    if (e === "unknown" || state.opportunities[opp] === undefined) continue;
    const a = approvalActionable(state, cfg, opp);
    if ((a.actionable ? "actionable" : "blocked") === e) continue;
    const outside = ["deadline", "validity-ended", "same-inputs"];
    if (!a.actionable && a.blocks.length > 0 && a.blocks.every((b) => outside.includes(b))) {
      execution.set(opp, "SCOPE");
      continue;
    }
    const canonical = canonicalOpportunity(state, opp);
    // ESTIMATE-WITH-FACT: the model blocks for an estimated dissent alone, on a dimension a counted
    // fact supports at the execution level; the oracle uses estimates only where no fact does (10.5
    // steps 2 and 4). The model is the stricter.
    if (
      !a.actionable &&
      a.blocks.length > 0 &&
      a.blocks.every((b) => b.startsWith("estimated-dissent:")) &&
      a.blocks.every((b) => {
        const dim = b.slice("estimated-dissent:".length);
        return Object.values(state.values).some(
          (v) =>
            v.dimension === dim &&
            v.basis !== "estimated" &&
            valueOpp(v.id) === canonical &&
            supportsAtExecution(state, cfg, v.id),
        );
      })
    ) {
      execution.set(opp, "ESTIMATE-WITH-FACT");
      continue;
    }
    const onIt = Object.keys(state.values).filter((v) => valueOpp(v) === canonical);
    const cause =
      onIt.map((v) => values.get(v)).find((c) => c !== undefined) ??
      Object.values(state.items)
        .filter((i) => canonicalOpportunity(state, i.opportunity) === canonical)
        .map((i) => items.get(i.id))
        .find((c) => c !== undefined);
    if (cause !== undefined) execution.set(opp, cause);
  }
  return { items, values, dissents, execution };
}
