// Round 3: the independent specification must report the transitions that the second review showed
// it used to accept. Each bad transition is built without the model's help in deciding it: the act is
// carried out by the human supervisor (who may do it), or the state after it is edited by hand, and
// the result is then presented to the specification as an agent's act. A specification that cannot
// tell is caught here, and by the verifier mutations of scripts/mutations/governance.ts.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { perform } from "../../src/governance/model.ts";
import type { Act, Outcome, State } from "../../src/governance/model.ts";
import { reference, world } from "../../src/governance/world.ts";
import { checkStep } from "../../src/oracle/invariants.ts";
import { level, lineage } from "../../src/oracle/spec.ts";
import { A, HUMAN, SERVICE, Trace, approvedOpp, goodOpp } from "../governance/helpers.ts";

const APPLIED: Outcome = { kind: "applied", removed: [] };

/** What the specification reports when `after` is presented as the outcome of `act`. */
function judged(t: Trace, before: State, after: State, act: Act): string[] {
  return checkStep(before, after, t.cfg, act, APPLIED).map((v) => `${v.invariant} | ${v.detail}`);
}

/** The state after the human supervisor does what `act` asks. */
function byHuman(t: Trace, act: Act): State {
  const r = perform(t.state, t.cfg, { ...act, actor: HUMAN } as Act);
  assert.equal(r.outcome.kind, "applied", JSON.stringify(r.outcome));
  return r.state;
}

function has(found: string[], name: string): void {
  assert.ok(
    found.some((f) => f.includes(name)),
    `expected ${name}, got: ${found.join(" || ") || "nothing"}`,
  );
}

describe("the specification reports what round 2 accepted", () => {
  it("RV2: an agent's end of a challenge on a closed predecessor that protects an approved successor", () => {
    const t = new Trace(reference({ od30: "a" }));
    t.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
    const z = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: z });
    t.do({ type: "reject", actor: A("R"), opportunity: z });
    const { x: w } = goodOpp(t, { strongId: "bZ", submitter: "K3" });
    t.do({ type: "qualify", actor: SERVICE, opportunity: w });
    t.do({ type: "approveExecution", actor: HUMAN, opportunity: w });
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: z,
      target: { kind: "opportunity", id: z },
      objection: "factual-error",
      severity: "blocking",
    });
    const act: Act = {
      type: "resolveChallenge",
      actor: A("V2"),
      challenge: t.last("C"),
      resolution: "upheld",
    };
    has(judged(t, t.state, byHuman(t, act), act), "INV-A-HUMAN");
  });

  it("RV3: an agent's upheld resolution that changes nothing, under OD-30 (c)", () => {
    const t = new Trace(reference({ od30: "c" }));
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: x,
      target: { kind: "opportunity", id: x },
      objection: "factual-error",
      severity: "blocking",
    });
    const act: Act = {
      type: "resolveChallenge",
      actor: A("V2"),
      challenge: t.last("C"),
      resolution: "upheld",
    };
    has(judged(t, t.state, byHuman(t, act), act), "INV-O single agent removes an objection");
  });

  it("RV4: a merge after which a successor of the merged record is no longer protected", () => {
    const t = new Trace(reference());
    t.do({ type: "submit", actor: A("K3"), strongId: "bW", category: "CAT", kind: "full" });
    const w = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: w });
    t.do({ type: "advanceTime", actor: SERVICE, days: 1 });
    t.do({ type: "submit", actor: A("K3"), strongId: "bX", category: "CAT", kind: "full" });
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
    t.do({ type: "reject", actor: A("R"), opportunity: x });
    t.do({ type: "submit", actor: A("K3"), strongId: "bX", category: "CAT", kind: "full" });
    const z = t.last("O");
    t.do({ type: "reject", actor: A("R"), opportunity: z });
    t.do({ type: "reopen", actor: A("R2"), opportunity: x });
    // Independently of the model: X merged into W, Z names X; the lineage of W must reach Z.
    const merged = byHuman(t, { type: "merge", actor: HUMAN, a: w, b: x });
    assert.deepEqual(new Set(lineage(merged, w)), new Set([w, z]));
    // The same merge with Z's predecessor cut: the specification must report the loss, whoever merged.
    const cut = structuredClone(merged);
    (cut.opportunities[z] as State["opportunities"][string]).predecessor = null;
    has(judged(t, t.state, cut, { type: "merge", actor: HUMAN, a: w, b: x }), "INV-MERGE");
  });

  it("RV5: an agent's category correction that leaves a risk dissent standing but blocking nothing", () => {
    const t = new Trace(reference({ od31: "b-reviewer", od30: "c" }));
    const p = structuredClone(world().categories["CAT"]?.profiles[0]);
    if (p === undefined) throw new Error("no profile");
    const { version: _v, ...rest } = p;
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
    const act: Act = { type: "correctCategory", actor: A("R"), opportunity: x, category: "LOOSE" };
    has(judged(t, t.state, byHuman(t, act), act), "INV-BLOCKS");
  });

  it("RV6: a party releasing a hold on its own opportunity", () => {
    const t = new Trace(reference({ od30: "a", od30HoldRelease: "same-as-od30" }));
    const { x } = goodOpp(t, { strongId: "bX", submitter: "P1" });
    t.do({ type: "placeHold", actor: A("V1"), subject: { kind: "opportunity", id: x } });
    const act: Act = { type: "releaseHold", actor: A("P1"), hold: t.last("H") };
    has(judged(t, t.state, byHuman(t, act), act), "INV-O3 a party decides");
  });

  it("RV7: an agent's dismissal of a blocking possible duplicate, under OD-30 (c)", () => {
    const t = new Trace(reference({ od31: "b-reviewer", od30: "c" }));
    t.do({ type: "submit", actor: A("K1"), strongId: "bX", category: "CAT", kind: "full" });
    const x = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: x });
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
    const act: Act = {
      type: "resolveChallenge",
      actor: A("R2"),
      challenge: t.last("C"),
      resolution: "dismissed",
    };
    has(judged(t, t.state, byHuman(t, act), act), "INV-O single agent removes an objection");
  });

  it("RV11: verifiers who disagree leave the item at its base level (reference)", () => {
    const t = new Trace(reference());
    t.do({ type: "submit", actor: A("K1"), strongId: "bX", category: "CAT", kind: "full" });
    const x = t.last("O");
    t.do({
      type: "attachEvidence",
      actor: A("K2"),
      opportunity: x,
      source: "S1",
      capturedBy: "contributor",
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
    const s = structuredClone(t.state);
    s.verifications["R90"] = {
      id: "R90",
      item: e,
      by: A("V1"),
      result: "refuted",
      check: "examination",
      corroborating: null,
      seq: 900,
      held: false,
    };
    s.verifications["R91"] = {
      id: "R91",
      item: e,
      by: A("V2"),
      result: "confirmed",
      check: "independent-source",
      corroborating: corr,
      seq: 901,
      held: false,
    };
    assert.equal(level(s, t.cfg, e), "claimed");
    delete s.verifications["R90"];
    assert.equal(level(s, t.cfg, e), "corroborated");
  });

  it("N1: a withdrawal after another acted on the challenge", () => {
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
    t.do({ type: "confirmBlocking", actor: A("V1"), challenge: c });
    const after = structuredClone(t.state);
    (after.challenges[c] as State["challenges"][string]).withdrawn = true;
    has(
      judged(t, t.state, after, { type: "withdrawChallenge", actor: A("K3"), challenge: c }),
      "INV-O withdrawal after another acted",
    );
  });

  it("N2: an agent releasing its own hold after the human supervisor confirmed it", () => {
    const t = new Trace(reference());
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "placeHold", actor: A("V1"), subject: { kind: "opportunity", id: x } });
    const h = t.last("H");
    t.do({ type: "confirmHold", actor: HUMAN, hold: h });
    const act: Act = { type: "releaseHold", actor: A("V1"), hold: h };
    has(judged(t, t.state, byHuman(t, act), act), "INV-O an agent released a confirmed hold");
  });

  it("N6: an agent resolving a legal concern", () => {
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
    const act: Act = {
      type: "resolveChallenge",
      actor: A("V2"),
      challenge: t.last("C"),
      resolution: "dismissed",
    };
    has(judged(t, t.state, byHuman(t, act), act), "INV-O an agent resolved a legal concern");
  });

  it("N7: an agent correcting the category of an approved opportunity", () => {
    const t = new Trace(reference({ od31: "b-reviewer" }));
    const { x } = approvedOpp(t);
    const act: Act = { type: "correctCategory", actor: A("R"), opportunity: x, category: "LOOSE" };
    has(
      judged(t, t.state, byHuman(t, act), act),
      "INV-O3 an agent corrected the category of an approved opportunity",
    );
  });

  it("N8: a merge of an approved record", () => {
    const t = new Trace(reference());
    const { x } = approvedOpp(t);
    t.do({ type: "submit", actor: A("K2"), strongId: "bY", category: "CAT", kind: "full" });
    const y = t.last("O");
    const after = structuredClone(t.state);
    after.merges["M90"] = { id: "M90", merged: y, continuing: x, confirmed: true, reversed: false };
    (after.opportunities[y] as State["opportunities"][string]).status = "merged";
    has(judged(t, t.state, after, { type: "merge", actor: A("R2"), a: x, b: y }), "INV-T17");
  });

  it("N9, N10: a task and spending while an objection stands", () => {
    const t = new Trace(reference({ od33: "a-suspend", od34AfterStart: "c-suspend-spending" }));
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({ type: "qualify", actor: SERVICE, opportunity: x });
    t.do({ type: "approveInvestigation", actor: HUMAN, opportunity: x });
    const inv = t.last("I");
    t.do({ type: "openRequest", actor: A("R"), opportunity: x });
    const after = structuredClone(t.state);
    after.investigations[inv]?.tasks.push({ name: "t", started: true, namedToContinue: false });
    has(
      judged(t, t.state, after, {
        type: "startTask",
        actor: SERVICE,
        investigation: inv,
        name: "t",
      }),
      "INV-OD33",
    );

    const u = new Trace(reference({ od34AfterStart: "c-suspend-spending" }));
    const { x: y } = approvedOpp(u);
    u.do({ type: "startVenture", actor: SERVICE, opportunity: y });
    u.do({ type: "openRequest", actor: A("R"), opportunity: y });
    const spent = structuredClone(u.state);
    (spent.ventures[y] as State["ventures"][string]).spent += 5;
    has(
      judged(u, u.state, spent, { type: "spend", actor: SERVICE, opportunity: y, amount: 5 }),
      "INV-OD34",
    );
  });

  it("N11, N17: an agent's investigation approval over a legal concern, and under OD-05 (a)", () => {
    const t = new Trace(
      reference({ od34LegalAtT8: "b-refuses-unless-human", od05: "b-within-limits" }),
    );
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
    has(judged(t, t.state, byHuman(t, act), act), "INV-OD34");

    const u = new Trace(reference({ od05: "a-never" }));
    const { x: y } = goodOpp(u, { strongId: "bY" });
    u.do({ type: "qualify", actor: SERVICE, opportunity: y });
    const act2: Act = { type: "approveInvestigation", actor: A("ES"), opportunity: y };
    has(judged(u, u.state, byHuman(u, act2), act2), "INV-OD05");
  });

  it("N20: one reviewer's merge taking effect under OD-32 (b)", () => {
    const t = new Trace(reference({ od32: "b-second-party" }));
    t.do({ type: "submit", actor: A("K1"), strongId: "bX", category: "CAT", kind: "full" });
    const x = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: x });
    t.do({ type: "submit", actor: A("K2"), strongId: "bY", category: "CAT", kind: "full" });
    const y = t.last("O");
    t.do({ type: "triage", actor: HUMAN, opportunity: y });
    const act: Act = { type: "merge", actor: A("R2"), a: x, b: y };
    has(judged(t, t.state, byHuman(t, act), act), "INV-OD32");
  });

  it("INV-AUDIT: a resolution whose record claims a change that did not happen", () => {
    const t = new Trace(reference({ od30: "a" }));
    const { x } = goodOpp(t, { strongId: "bX" });
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: x,
      target: { kind: "opportunity", id: x },
      objection: "factual-error",
      severity: "blocking",
    });
    const act: Act = {
      type: "resolveChallenge",
      actor: A("V2"),
      challenge: t.last("C"),
      resolution: "upheld",
    };
    const r = perform(t.state, t.cfg, act);
    const after = structuredClone(r.state);
    const e = after.audit.at(-1);
    if (e === undefined) throw new Error("no audit entry");
    e.substance = ["item:E1"];
    e.excluded = [`challenge:${t.last("C")}`];
    const found = checkStep(t.state, after, t.cfg, act, r.outcome).map((v) => v.invariant);
    has(found, "INV-AUDIT");
  });
});
