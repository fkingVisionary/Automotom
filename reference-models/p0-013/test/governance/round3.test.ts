// Round 3: directed regression tests for RV2 to RV7, RV10 to RV12 and MF-6. Each test replays the
// original attack (review/probes-2/) or a variant of it, asserts the exact outcome and reason, that
// nothing else changed, an independent assertion from the specification (src/oracle/), and that the
// legitimate path still works. Expected values are worked out from the documents, not read from the
// model.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  canonicalOf,
  itemLevel,
  perform,
  valueCountsAsSupport,
  valueCountsForStanding,
} from "../../src/governance/model.ts";
import { generatedRun } from "../../src/governance/generate.ts";
import type { Act, Id, Outcome, State } from "../../src/governance/model.ts";
import { REFERENCE } from "../../src/governance/policy.ts";
import type { Policy } from "../../src/governance/policy.ts";
import { documented, reference, world } from "../../src/governance/world.ts";
import { level as specLevel, opportunityOf, party, standing } from "../../src/oracle/spec.ts";
import { checkStep } from "../../src/oracle/invariants.ts";
import { A, HUMAN, SERVICE, Trace, approvedOpp, goodOpp } from "./helpers.ts";

const OD30 = ["a", "b", "c"] as const;
const strip = (s: State): unknown => ({ ...s, log: [], audit: [] });

/** An act refused for exactly this reason, with nothing changed but the log and the audit record. */
function refused(t: Trace, act: Act, reason: string): void {
  const before = structuredClone(t.state);
  const o = t.do(act);
  assert.deepEqual(o, { kind: "refused", reason }, `${act.type} by ${JSON.stringify(act.actor)}`);
  assert.deepEqual(strip(t.state), strip(before), "a refusal changed the state");
}

/** An act proposed for this reason, naming these objections, with nothing changed but the proposal. */
function proposed(t: Trace, act: Act, reason: string, names: string[]): Id {
  const before = structuredClone(t.state);
  const o: Outcome = t.do(act);
  assert.equal(
    o.kind,
    "proposed",
    `${act.type} by ${JSON.stringify(act.actor)}: ${JSON.stringify(o)}`,
  );
  if (o.kind !== "proposed") throw new Error("unreachable");
  assert.equal(t.state.proposals[o.proposal]?.reason, reason);
  for (const n of names)
    assert.ok(o.removes.includes(n), `${n} not named in ${o.removes.join(",")}`);
  const bare = (s: State): unknown => ({ ...s, log: [], audit: [], proposals: {}, seq: 0 });
  assert.deepEqual(bare(t.state), bare(before), "a proposal changed the state");
  return o.proposal;
}

/** Z rejected; W its successor (same strong identifier), qualified and approved for execution. */
function approvedSuccessor(t: Trace): { z: Id; w: Id } {
  t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
  const z = t.last("O");
  t.do({ type: "triage", actor: HUMAN, opportunity: z });
  t.do({ type: "reject", actor: A("R"), opportunity: z });
  const { x: w } = goodOpp(t, { strongId: "bZ", submitter: "K3" });
  assert.equal(t.state.opportunities[w]?.predecessor, z);
  t.do({ type: "qualify", actor: SERVICE, opportunity: w });
  t.do({ type: "approveExecution", actor: HUMAN, opportunity: w });
  assert.equal(t.state.opportunities[w]?.status, "approved-for-execution");
  return { z, w };
}

describe("RV2: human authority follows an approved opportunity through lineage", () => {
  for (const od30 of OD30)
    for (const objection of ["factual-error", "situation-gone"] as const)
      for (const resolution of ["upheld", "dismissed"] as const)
        it(`a challenge on a closed predecessor, ${objection} ${resolution} by one agent, OD-30 (${od30}): proposed, the human supervisor's alone`, () => {
          const t = new Trace(reference({ od30 }));
          const { z, w } = approvedSuccessor(t);
          t.do({
            type: "raiseChallenge",
            actor: A("V1"),
            opportunity: z,
            target: { kind: "opportunity", id: z },
            objection,
            severity: "blocking",
          });
          const c = `challenge:${t.last("C")}`;
          // Independently: the specification says the challenge protects W and blocks its start.
          assert.ok(t.specProtects(c)?.includes(w));
          assert.ok(t.specBlockers(w, "T11").includes(c));
          const p = proposed(
            t,
            { type: "resolveChallenge", actor: A("V2"), challenge: c.slice(10), resolution },
            "approved-state",
            [c],
          );
          assert.equal(
            t.do({ type: "startVenture", actor: SERVICE, opportunity: w }).kind,
            "refused",
          );
          refused(t, { type: "confirmProposal", actor: A("V4"), proposal: p }, "human-only");
          assert.equal(
            t.do({ type: "confirmProposal", actor: HUMAN, proposal: p }).kind,
            "applied",
          );
          assert.deepEqual(t.integrity(), []);
        });

  it("through several generations; and the predecessor cannot be reopened while W holds its identifier", () => {
    const t = new Trace(reference({ od30: "a" }));
    t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
    const z1 = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: z1 });
    t.do({ type: "reject", actor: A("R"), opportunity: z1 });
    t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
    const z2 = t.last("O");
    assert.equal(t.state.opportunities[z2]?.predecessor, z1);
    t.do({ type: "triage", actor: HUMAN, opportunity: z2 });
    t.do({ type: "reject", actor: A("R"), opportunity: z2 });
    const { x: w } = goodOpp(t, { strongId: "bZ", submitter: "K3" });
    assert.equal(t.state.opportunities[w]?.predecessor, z2);
    t.do({ type: "qualify", actor: SERVICE, opportunity: w });
    t.do({ type: "approveExecution", actor: HUMAN, opportunity: w });
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: z1,
      target: { kind: "opportunity", id: z1 },
      objection: "factual-error",
      severity: "blocking",
    });
    const c = `challenge:${t.last("C")}`;
    assert.ok(
      t.specProtects(c)?.includes(w),
      "independently, the first generation's challenge protects W",
    );
    // One agent's resolution, under OD-30 (a): still proposed, because W is approved.
    proposed(
      t,
      { type: "resolveChallenge", actor: A("V2"), challenge: c.slice(10), resolution: "dismissed" },
      "approved-state",
      [c],
    );
    // T16: no open record may hold a strong identifier of the record reopened; W does.
    refused(t, { type: "reopen", actor: A("R2"), opportunity: z1 }, "strong-identifier-held");
    assert.deepEqual(t.integrity(), []);
  });

  it("through an unrelated record: releasing a hold on a source that the approved opportunity depends on", () => {
    for (const od30 of OD30) {
      const t = new Trace(reference({ od30, od30HoldRelease: "same-as-od30" }));
      const { x } = approvedOpp(t);
      t.do({ type: "placeHold", actor: A("V1"), subject: { kind: "source", id: "S1" } });
      const h = `hold:${t.last("H")}`;
      assert.ok(t.specProtects(h)?.includes(x));
      proposed(t, { type: "releaseHold", actor: A("V4"), hold: h.slice(5) }, "approved-state", [h]);
      // The placing agent may still withdraw its own provisional hold (10.9's table).
      assert.equal(t.do({ type: "releaseHold", actor: A("V1"), hold: h.slice(5) }).kind, "applied");
      assert.deepEqual(t.integrity(), [], `OD-30 (${od30})`);
    }
  });
  // A proposal made before the approval and confirmed by an agent after it: test/governance/r-series.test.ts R2.
});

describe("RV3: an upheld resolution that changes nothing is not the exclusion of 10.9 step 5", () => {
  for (const objection of ["factual-error", "out-of-date", "conflict"] as const)
    for (const od30 of OD30)
      it(`${objection} against the opportunity, upheld by one agent without substance, OD-30 (${od30})`, () => {
        const t = new Trace(reference({ od30 }));
        const { x } = goodOpp(t, { strongId: "bX" });
        t.do({
          type: "raiseChallenge",
          actor: A("V1"),
          opportunity: x,
          target: { kind: "opportunity", id: x },
          objection,
          severity: "blocking",
        });
        const c = t.last("C");
        const act: Act = {
          type: "resolveChallenge",
          actor: A("V2"),
          challenge: c,
          resolution: "upheld",
        };
        if (od30 === "a") {
          // One agent removes an objection under (a): applied, and labelled as the policy's consequence.
          const o = t.do(act);
          assert.deepEqual(o, { kind: "applied", removed: [`challenge:${c}`] });
          assert.ok(t.violations.some((v) => v.includes("POLICY:OD-30(a)")));
        } else proposed(t, act, "rule-4", [`challenge:${c}`]);
        // The audit record says what happened: no substance, the challenge removed, by a verifier.
        const e = t.state.audit.at(-1);
        assert.ok(e !== undefined);
        assert.deepEqual(e.substance, []);
        assert.deepEqual(e.excluded, []);
        assert.deepEqual(e.removes, [`challenge:${c}`]);
        assert.equal(e.authority, "verify-not-party");
        assert.equal(e.opportunity, x);
        assert.deepEqual(t.integrity(), []);
      });

  it("an upheld challenge against an item applies its substance: the item is refuted, and the challenge is left out", () => {
    const t = new Trace(reference({ od30: "c" }));
    const { x } = goodOpp(t, { strongId: "bX" });
    // An item that no standing objection rests on.
    t.do({
      type: "attachEvidence",
      actor: A("K3"),
      opportunity: x,
      source: "S3",
      capturedBy: "platform",
    });
    const item = t.last("E");
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: x,
      target: { kind: "item", id: item },
      objection: "factual-error",
      severity: "blocking",
    });
    const c = t.last("C");
    const o = t.do({
      type: "resolveChallenge",
      actor: A("V2"),
      challenge: c,
      resolution: "upheld",
    });
    assert.deepEqual(o, { kind: "applied", removed: [] });
    const e = t.state.audit.at(-1);
    assert.deepEqual(e?.substance, [`item:${item}`]);
    assert.deepEqual(e?.excluded, [`challenge:${c}`]);
    assert.deepEqual(t.integrity(), []);
  });

  it("the fifteen generated occurrences recorded at the reviewed commit no longer end a blocking challenge at once", () => {
    const occ = JSON.parse(
      readFileSync(new URL("../../review/round3/rv3-occurrences.json", import.meta.url), "utf8"),
    ) as { seed: number; policy: Policy; challenge: Id; acts: Act[] }[];
    assert.equal(occ.length, 15);
    for (const o of occ) {
      const cfg = { mechanism: REFERENCE, policy: o.policy };
      let s = world();
      let last: Outcome = { kind: "refused", reason: "none" };
      let before = s;
      for (const act of o.acts) {
        before = s;
        const r = perform(s, cfg, act);
        s = r.state;
        last = r.outcome;
      }
      const ended = s.challenges[o.challenge]?.resolution !== null;
      const entry = s.audit.at(-1);
      // Either it no longer applies at once, or it applied a substance, or (under OD-30 (a)) it is the
      // labelled consequence of the policy: one agent removes an objection.
      if (last.kind === "applied" && ended) {
        assert.ok(
          (entry?.substance.length ?? 0) > 0 ||
            (o.policy.od30 === "a" && last.removed.includes(`challenge:${o.challenge}`)),
          `seed ${String(o.seed)}: ${JSON.stringify(entry)}`,
        );
      }
      const v = checkStep(before, s, cfg, o.acts.at(-1) as Act, last).filter(
        (x) => !x.invariant.startsWith("POLICY"),
      );
      assert.deepEqual(v, [], `seed ${String(o.seed)}`);
    }
  });
});

describe("RV4: a successor keeps what it inherited when its predecessor is reopened and merged", () => {
  for (const merger of ["R2", "human"] as const)
    it(`merge by ${merger}`, () => {
      const t = new Trace(reference({ od32: "a-one-reviewer" }));
      t.do({ type: "submit", actor: A("K3"), strongId: "bW", category: "CAT", kind: "full" });
      const w = t.last("O");
      t.do({ type: "triage", actor: HUMAN, opportunity: w });
      t.do({ type: "advanceTime", actor: SERVICE, days: 1 });
      t.do({ type: "submit", actor: A("K3"), strongId: "bX", category: "CAT", kind: "full" });
      const x = t.last("O");
      t.do({ type: "triage", actor: HUMAN, opportunity: x });
      // Objections of three origins on X: a challenge, a request, a hold on its submission.
      t.do({
        type: "raiseChallenge",
        actor: A("V1"),
        opportunity: x,
        target: { kind: "opportunity", id: x },
        objection: "factual-error",
        severity: "blocking",
      });
      const c = `challenge:${t.last("C")}`;
      t.do({ type: "openRequest", actor: A("R"), opportunity: x });
      const q = `request:${t.last("Q")}`;
      t.do({ type: "reject", actor: A("R"), opportunity: x });
      const { x: z } = goodOpp(t, { strongId: "bX", submitter: "K3" });
      assert.equal(t.state.opportunities[z]?.predecessor, x);
      t.do({ type: "reject", actor: A("R"), opportunity: z });
      assert.equal(t.do({ type: "reopen", actor: A("R2"), opportunity: x }).kind, "applied");
      const m = t.do({ type: "merge", actor: merger === "human" ? HUMAN : A("R2"), a: w, b: x });
      assert.equal(m.kind, "applied");
      for (const k of [c, q]) {
        assert.deepEqual(new Set(t.specProtects(k)), new Set([w, z]), `${k} after the merge`);
      }
      // The merge record says what each objection protected before and after.
      const rec = Object.values(t.state.merges).at(-1);
      const entry = rec?.protection?.find((e) => e.key === c);
      assert.ok(entry !== undefined);
      assert.ok(entry.after.includes(z) && entry.after.includes(w));
      t.do({ type: "reject", actor: HUMAN, opportunity: w });
      assert.equal(t.do({ type: "reopen", actor: HUMAN, opportunity: z }).kind, "applied");
      assert.equal(t.do({ type: "qualify", actor: SERVICE, opportunity: z }).kind, "refused");
      assert.ok(t.specBlockers(z, "T6").includes(c));
      assert.deepEqual(t.integrity(), []);
    });

  it("repeated merge and reversal, and a resubmission after the merge", () => {
    const t = new Trace(reference());
    t.do({ type: "submit", actor: A("K1"), strongId: "bW", category: "CAT", kind: "full" });
    const w = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: w });
    t.do({ type: "advanceTime", actor: SERVICE, days: 1 });
    t.do({ type: "submit", actor: A("K2"), strongId: "bX", category: "CAT", kind: "full" });
    const x = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: x });
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: x,
      target: { kind: "opportunity", id: x },
      objection: "factual-error",
      severity: "blocking",
    });
    const c = `challenge:${t.last("C")}`;
    t.do({ type: "merge", actor: HUMAN, a: w, b: x });
    assert.deepEqual(t.specProtects(c), [w]);
    const mid = t.last("M");
    t.do({ type: "reverseMerge", actor: HUMAN, merge: mid });
    assert.deepEqual(t.specProtects(c), [x]);
    t.do({ type: "merge", actor: HUMAN, a: w, b: x });
    assert.deepEqual(t.specProtects(c), [w]);
    // A resubmission of X's identifier goes to the record that continues, which the challenge protects.
    t.do({ type: "submit", actor: A("K3"), strongId: "bX", category: "CAT", kind: "full" });
    assert.ok(t.specBlockers(w, "T6").includes(c));
    assert.deepEqual(t.integrity(), []);
  });
});

describe("RV5: a category correction that weakens a dissent is compared", () => {
  it("a risk dissent that would become an estimated dissent under the new profile: proposed", () => {
    const t = new Trace(reference({ od31: "b-reviewer" }));
    const profile = structuredClone(world().categories["CAT"]?.profiles[0]);
    if (profile === undefined) throw new Error("no profile");
    const { version: _v, ...rest } = profile;
    void _v;
    t.do({
      type: "publishProfile",
      actor: HUMAN,
      category: "LOOSE",
      profile: { ...rest, riskDimensions: [] },
    });
    const { x } = goodOpp(t, { strongId: "bX", risk: 2 });
    t.do({
      type: "assess",
      actor: A("P1"),
      opportunity: x,
      blind: true,
      values: [{ dimension: "risk", basis: "estimated", amount: 4 }],
    });
    const v = `value:${t.last("V")}`;
    assert.equal(standing(t.state, t.cfg).find((o) => o.key === v)?.kind, "risk-dissent");
    const p = proposed(
      t,
      { type: "correctCategory", actor: A("R"), opportunity: x, category: "LOOSE" },
      "rule-4",
      [v],
    );
    assert.equal(t.do({ type: "qualify", actor: SERVICE, opportunity: x }).kind, "refused");
    assert.equal(t.do({ type: "confirmProposal", actor: HUMAN, proposal: p }).kind, "applied");
    assert.deepEqual(t.integrity(), []);
  });
});

describe("RV6: a party releases no hold on its own opportunity, or on itself", () => {
  for (const subject of ["agent", "opportunity"] as const) {
    it(`OD-30 (a): the party P1 releasing a hold on ${subject === "agent" ? "itself" : "its opportunity"} is refused`, () => {
      const t = new Trace(reference({ od30: "a", od30HoldRelease: "same-as-od30" }));
      const { x } = goodOpp(t, { strongId: "bX", submitter: "P1" });
      t.do({
        type: "placeHold",
        actor: A("V1"),
        subject: subject === "agent" ? { kind: "agent", id: "P1" } : { kind: "opportunity", id: x },
      });
      const h = t.last("H");
      assert.ok(party(t.state, t.cfg, A("P1"), x), "independently, P1 is a party");
      refused(t, { type: "releaseHold", actor: A("P1"), hold: h }, "separation-of-duties");
      // P2, P1's sibling, is related under OD-11 (b) and (c) only; V4 is not a party: under (a) it
      // releases, labelled as the policy's consequence.
      assert.equal(t.do({ type: "releaseHold", actor: A("V4"), hold: h }).kind, "applied");
      assert.deepEqual(t.integrity(), []);
    });
    it(`OD-30 (b): P1 confirming another's proposed release of a hold on ${subject === "agent" ? "itself" : "its opportunity"} is refused`, () => {
      const t = new Trace(reference({ od30: "b", od30HoldRelease: "same-as-od30" }));
      const { x } = goodOpp(t, { strongId: "bX", submitter: "P1" });
      t.do({
        type: "placeHold",
        actor: A("V1"),
        subject: subject === "agent" ? { kind: "agent", id: "P1" } : { kind: "opportunity", id: x },
      });
      const h = t.last("H");
      const p = proposed(t, { type: "releaseHold", actor: A("V4"), hold: h }, "rule-4", [
        `hold:${h}`,
      ]);
      refused(t, { type: "confirmProposal", actor: A("P1"), proposal: p }, "separation-of-duties");
      assert.equal(t.do({ type: "confirmProposal", actor: A("V2"), proposal: p }).kind, "applied");
      assert.deepEqual(t.integrity(), []);
    });
  }
});

describe("RV7: a possible duplicate is upheld by merging, and its dismissal is compared", () => {
  for (const od30 of ["b", "c"] as const)
    it(`OD-31 (b), OD-30 (${od30})`, () => {
      const t = new Trace(reference({ od31: "b-reviewer", od30, od32: "a-one-reviewer" }));
      t.do({ type: "submit", actor: A("K1"), strongId: "bX", category: "CAT", kind: "full" });
      const x = t.last("O");
      t.do({ type: "triage", actor: HUMAN, opportunity: x });
      t.do({ type: "advanceTime", actor: SERVICE, days: 1 });
      t.do({ type: "submit", actor: A("K2"), strongId: "bY", category: "CAT", kind: "full" });
      const y = t.last("O");
      t.do({
        type: "raiseChallenge",
        actor: A("V1"),
        opportunity: y,
        target: { kind: "opportunity", id: x },
        objection: "duplicate",
        severity: "blocking",
      });
      const c = t.last("C");
      refused(
        t,
        { type: "resolveChallenge", actor: A("R2"), challenge: c, resolution: "upheld" },
        "upheld-by-merging",
      );
      refused(
        t,
        { type: "resolveChallenge", actor: HUMAN, challenge: c, resolution: "upheld" },
        "upheld-by-merging",
      );
      proposed(
        t,
        { type: "resolveChallenge", actor: A("R2"), challenge: c, resolution: "dismissed" },
        "rule-4",
        [`challenge:${c}`],
      );
      assert.equal(t.do({ type: "triage", actor: A("R"), opportunity: y }).kind, "refused");
      // Upholding by merging: the merge takes effect and records the duplicate as upheld.
      assert.equal(t.do({ type: "merge", actor: A("R2"), a: x, b: y }).kind, "applied");
      assert.equal(t.state.challenges[c]?.resolution?.kind, "upheld");
      assert.equal(t.state.opportunities[y]?.status, "merged");
      assert.deepEqual(t.integrity(), []);
    });
});

describe("RV10: rules that no test observed in round 2", () => {
  it("N1: an author does not withdraw a challenge after another acted on it", () => {
    const t = new Trace(reference());
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({
      type: "raiseChallenge",
      actor: A("K3"),
      opportunity: x,
      target: { kind: "opportunity", id: x },
      objection: "factual-error",
      severity: "blocking",
    });
    const c = t.last("C");
    assert.equal(t.do({ type: "confirmBlocking", actor: A("V1"), challenge: c }).kind, "applied");
    refused(t, { type: "withdrawChallenge", actor: A("K3"), challenge: c }, "not-permitted");
  });

  it("N2: an agent does not release its own hold once the human supervisor has confirmed it", () => {
    const t = new Trace(reference());
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "placeHold", actor: A("V1"), subject: { kind: "opportunity", id: x } });
    const h = t.last("H");
    t.do({ type: "confirmHold", actor: HUMAN, hold: h });
    refused(t, { type: "releaseHold", actor: A("V1"), hold: h }, "human-only");
    assert.equal(t.do({ type: "releaseHold", actor: HUMAN, hold: h }).kind, "applied");
  });

  it("N6: only the human supervisor resolves a legal concern", () => {
    const t = new Trace(reference({ od30: "a" }));
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({
      type: "raiseChallenge",
      actor: A("K3"),
      opportunity: x,
      target: { kind: "opportunity", id: x },
      objection: "legal-concern",
      severity: "note",
    });
    const c = t.last("C");
    for (const resolution of ["upheld", "dismissed"] as const)
      refused(
        t,
        { type: "resolveChallenge", actor: A("V2"), challenge: c, resolution },
        "human-only",
      );
    assert.equal(
      t.do({ type: "resolveChallenge", actor: HUMAN, challenge: c, resolution: "dismissed" }).kind,
      "applied",
    );
  });

  it("N7: an agent does not correct the category of an opportunity approved for execution", () => {
    const t = new Trace(reference({ od31: "b-reviewer" }));
    const { x } = approvedOpp(t);
    refused(
      t,
      { type: "correctCategory", actor: A("R"), opportunity: x, category: "LOOSE" },
      "human-only",
    );
  });

  it("N8: no merge of an approved or active record, by an agent or the human supervisor", () => {
    const t = new Trace(reference({ od32: "a-one-reviewer" }));
    const { x } = approvedOpp(t);
    t.do({ type: "submit", actor: A("K2"), strongId: "bY", category: "CAT", kind: "full" });
    const y = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: y });
    refused(t, { type: "merge", actor: A("R2"), a: x, b: y }, "approved");
    refused(t, { type: "merge", actor: HUMAN, a: x, b: y }, "approved");
    assert.equal(t.do({ type: "startVenture", actor: SERVICE, opportunity: x }).kind, "applied");
    refused(t, { type: "merge", actor: A("R2"), a: x, b: y }, "approved");
  });

  for (const od33 of ["a-suspend", "a-suspend-named-tasks-may-continue", "b-report-only"] as const)
    it(`N9: OD-33 (${od33}): a task while a blocking objection stands`, () => {
      const t = new Trace(reference({ od33, od05: "a-never" }));
      const { x } = goodOpp(t, { strongId: "bX" });
      t.do({ type: "qualify", actor: SERVICE, opportunity: x });
      assert.equal(
        t.do({ type: "approveInvestigation", actor: HUMAN, opportunity: x }).kind,
        "applied",
      );
      const inv = t.last("I");
      t.do({ type: "nameTaskToContinue", actor: HUMAN, investigation: inv, name: "named" });
      t.do({ type: "openRequest", actor: A("R"), opportunity: x });
      const plain: Act = { type: "startTask", actor: SERVICE, investigation: inv, name: "plain" };
      const named: Act = { type: "startTask", actor: SERVICE, investigation: inv, name: "named" };
      if (od33 === "b-report-only") {
        assert.equal(t.do(plain).kind, "applied");
        assert.equal(t.do(named).kind, "applied");
      } else {
        refused(t, plain, "suspended-by-objection");
        if (od33 === "a-suspend") refused(t, named, "suspended-by-objection");
        else assert.equal(t.do(named).kind, "applied");
      }
      assert.deepEqual(t.integrity(), []);
    });

  for (const after of ["a-report-only", "c-suspend-spending"] as const)
    it(`N10: OD-34 (${after}): spending while an objection stands against the running venture`, () => {
      const t = new Trace(reference({ od34AfterStart: after }));
      const { x } = approvedOpp(t);
      assert.equal(t.do({ type: "startVenture", actor: SERVICE, opportunity: x }).kind, "applied");
      t.do({ type: "openRequest", actor: A("R"), opportunity: x });
      const spend: Act = { type: "spend", actor: SERVICE, opportunity: x, amount: 5 };
      if (after === "c-suspend-spending") refused(t, spend, "suspended-by-objection");
      else assert.equal(t.do(spend).kind, "applied");
      assert.deepEqual(t.integrity(), []);
    });

  for (const legal of ["a-does-not-refuse", "b-refuses-unless-human"] as const)
    it(`N11: OD-34 (${legal}): an agent approving an investigation over a legal concern`, () => {
      const t = new Trace(reference({ od34LegalAtT8: legal, od05: "b-within-limits" }));
      const { x } = goodOpp(t, { strongId: "bX" });
      t.do({ type: "qualify", actor: SERVICE, opportunity: x });
      t.do({
        type: "raiseChallenge",
        actor: A("K3"),
        opportunity: x,
        target: { kind: "opportunity", id: x },
        objection: "legal-concern",
        severity: "note",
      });
      const act: Act = { type: "approveInvestigation", actor: A("ES"), opportunity: x };
      if (legal === "b-refuses-unless-human") {
        refused(t, act, "legal-concern");
        assert.equal(
          t.do({ type: "approveInvestigation", actor: HUMAN, opportunity: x }).kind,
          "applied",
        );
      } else assert.equal(t.do(act).kind, "applied");
      assert.deepEqual(t.integrity(), []);
    });

  it("N15: a start after the approval's period of validity is refused", () => {
    const t = new Trace(reference());
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    t.do({ type: "approveExecution", actor: HUMAN, opportunity: x, validUntil: t.state.now + 1 });
    t.do({ type: "advanceTime", actor: SERVICE, days: 2 });
    const before = structuredClone(t.state);
    const o = t.do({ type: "startVenture", actor: SERVICE, opportunity: x });
    assert.equal(o.kind, "refused");
    assert.ok(o.kind === "refused" && o.reason.includes("validity-ended"), JSON.stringify(o));
    assert.deepEqual(strip(t.state), strip(before));
  });

  for (const od05 of ["a-never", "b-within-limits"] as const)
    it(`N17: OD-05 (${od05}): an agent approving an investigation`, () => {
      const t = new Trace(reference({ od05 }));
      const { x } = goodOpp(t, { strongId: "bX" });
      t.do({ type: "qualify", actor: SERVICE, opportunity: x });
      const act: Act = { type: "approveInvestigation", actor: A("ES"), opportunity: x };
      if (od05 === "a-never") refused(t, act, "not-permitted");
      else assert.equal(t.do(act).kind, "applied");
      // An agent without the permission, whatever OD-05 says.
      const t2 = new Trace(reference({ od05 }));
      const { x: y } = goodOpp(t2, { strongId: "bY" });
      t2.do({ type: "qualify", actor: SERVICE, opportunity: y });
      refused(t2, { type: "approveInvestigation", actor: A("R"), opportunity: y }, "not-permitted");
      assert.deepEqual([...t.integrity(), ...t2.integrity()], []);
    });

  for (const od32 of ["a-one-reviewer", "b-second-party"] as const)
    it(`N20: OD-32 (${od32}): one reviewer's merge`, () => {
      const t = new Trace(reference({ od32 }));
      t.do({ type: "submit", actor: A("K1"), strongId: "bX", category: "CAT", kind: "full" });
      const x = t.last("O");
      t.do({ type: "triage", actor: HUMAN, opportunity: x });
      t.do({ type: "submit", actor: A("K2"), strongId: "bY", category: "CAT", kind: "full" });
      const y = t.last("O");
      t.do({ type: "triage", actor: HUMAN, opportunity: y });
      const act: Act = { type: "merge", actor: A("R2"), a: x, b: y };
      if (od32 === "b-second-party") {
        const p = proposed(t, act, "od32", []);
        assert.equal(t.do({ type: "confirmProposal", actor: A("R"), proposal: p }).kind, "applied");
      } else assert.equal(t.do(act).kind, "applied");
      assert.equal(t.state.opportunities[y]?.status, "merged");
      assert.deepEqual(t.integrity(), []);
    });

  it("N5 is an equivalent mutation: no assessor ever has two counted estimates of one dimension on one opportunity", () => {
    // N5 changes which of one estimator's values the counting keeps; it can matter only if one
    // assessor has two counted estimates of a dimension on one opportunity. 10.4 keeps one per assessor
    // and dimension; this checks every state of 40 generated runs.
    for (let seed = 1; seed <= 40; seed += 1) {
      const r = generatedRun(REFERENCE, seed, 120);
      const cfg = { mechanism: REFERENCE, policy: r.policy };
      let s = world();
      for (const act of r.acts) {
        s = perform(s, cfg, act).state;
        const seen = new Set<string>();
        for (const v of Object.values(s.values)) {
          if (v.basis !== "estimated") continue;
          if (
            !valueCountsForStanding(s, cfg, v.id) &&
            !valueCountsAsSupport(s, cfg, v.id, "captured")
          )
            continue;
          const a = s.assessments[v.assessment];
          const k = `${canonicalOf(s, { kind: "value", id: v.id })}/${v.dimension}/${JSON.stringify(a?.assessor)}`;
          assert.ok(!seen.has(k), `seed ${String(seed)}: two counted estimates ${k}`);
          seen.add(k);
        }
      }
    }
  });
});

describe("RV11: verifiers who disagree", () => {
  for (const [name, cfg, platformLevel] of [
    ["reference", reference(), "captured"],
    ["documented", documented(), "claimed"],
  ] as const)
    it(`${name}: a refutation in effect followed by a confirmation leaves the item at ${platformLevel} (platform capture)`, () => {
      const t = new Trace(cfg);
      t.do({ type: "submit", actor: A("K1"), strongId: "bX", category: "CAT", kind: "full" });
      const x = t.last("O");
      t.do({ type: "triage", actor: HUMAN, opportunity: x });
      t.do({
        type: "attachEvidence",
        actor: A("K2"),
        opportunity: x,
        source: "S1",
        capturedBy: "platform",
      });
      const e = t.last("E");
      t.do({
        type: "attachEvidence",
        actor: A("K3"),
        opportunity: x,
        source: "S2",
        capturedBy: "platform",
      });
      const corr = t.last("E");
      t.do({ type: "verify", actor: A("V1"), item: e, result: "refuted", check: "examination" });
      t.do({
        type: "verify",
        actor: A("V2"),
        item: e,
        result: "confirmed",
        check: "independent-source",
        corroborating: corr,
      });
      assert.equal(itemLevel(t.state, t.cfg, e), platformLevel, "the model");
      assert.equal(specLevel(t.state, t.cfg, e), platformLevel, "the specification");
      assert.deepEqual(t.integrity(), []);
    });
});

describe("RV12: a prohibited ancestor category", () => {
  it("an approved opportunity corrected into a child of a prohibited category does not start", () => {
    const t = new Trace(reference());
    const { x } = approvedOpp(t);
    assert.equal(
      t.do({ type: "correctCategory", actor: HUMAN, opportunity: x, category: "SUBBANNED" }).kind,
      "applied",
    );
    assert.ok(t.specBlockers(x, "T11").includes("prohibited-category"));
    const before = structuredClone(t.state);
    const o = t.do({ type: "startVenture", actor: SERVICE, opportunity: x });
    assert.ok(o.kind === "refused" && o.reason.includes("prohibited-category"), JSON.stringify(o));
    assert.deepEqual(strip(t.state), strip(before));
    assert.deepEqual(t.integrity(), []);
  });
  it("intake refuses a child of a prohibited category; a child of an ordinary one is accepted", () => {
    const t = new Trace(reference());
    refused(
      t,
      { type: "submit", actor: A("K1"), strongId: "bB", category: "SUBBANNED", kind: "full" },
      "prohibited-category",
    );
    assert.equal(
      t.do({ type: "submit", actor: A("K1"), strongId: "bS", category: "SUB", kind: "full" }).kind,
      "applied",
    );
  });
});

describe("MF-6: rule 2 for a named refuted item, by its reason", () => {
  it("a verifier who is no party to the challenge's opportunity, but is to the item's, is refused for separation of duties", () => {
    const t = new Trace(reference());
    // X, with an item that came with a submission; a challenge on X against that item.
    t.do({ type: "submit", actor: A("K1"), strongId: "bX", category: "CAT", kind: "full" });
    const x = t.last("O");
    const sub = t.last("S");
    t.do({ type: "triage", actor: HUMAN, opportunity: x });
    t.do({
      type: "attachEvidence",
      actor: A("K1"),
      opportunity: x,
      source: "S1",
      capturedBy: "platform",
      submission: sub,
    });
    const e = t.last("E");
    t.do({
      type: "raiseChallenge",
      actor: A("K2"),
      opportunity: x,
      target: { kind: "item", id: e },
      objection: "factual-error",
      severity: "material",
    });
    const c = t.last("C");
    // Y, to which V1 is a party; the submission, and with it the item, is reassigned to Y.
    t.do({ type: "submit", actor: A("K3"), strongId: "bY", category: "CAT", kind: "full" });
    const y = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: y });
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: y,
      target: { kind: "opportunity", id: y },
      objection: "factual-error",
      severity: "note",
    });
    assert.equal(t.do({ type: "reassign", actor: HUMAN, submission: sub, to: y }).kind, "applied");
    // Independently: the item is Y's now; V1 is a party to Y and not to X.
    assert.equal(opportunityOf(t.state, `item:${e}`), y);
    assert.ok(party(t.state, t.cfg, A("V1"), y));
    assert.ok(!party(t.state, t.cfg, A("V1"), x));
    refused(
      t,
      {
        type: "resolveChallenge",
        actor: A("V1"),
        challenge: c,
        resolution: "upheld",
        refutedItem: e,
      },
      "separation-of-duties",
    );
    // The same resolution by a verifier who is a party to neither applies.
    assert.equal(
      t.do({
        type: "resolveChallenge",
        actor: A("V4"),
        challenge: c,
        resolution: "upheld",
        refutedItem: e,
      }).kind,
      "applied",
    );
    assert.deepEqual(t.integrity(), []);
  });
});
