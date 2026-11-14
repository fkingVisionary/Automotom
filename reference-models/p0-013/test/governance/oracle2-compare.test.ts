// The model against the second oracle (src/oracle2/), written independently from the documents, over
// generated runs: every disagreement must have a traced cause (src/bridge/oracle2.ts, classify).

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  a2Extras,
  check,
  classify,
  separatedByReversal,
  step,
  worldSpec,
} from "../../src/bridge/oracle2.ts";
import { generatedRun } from "../../src/governance/generate.ts";
import { perform } from "../../src/governance/model.ts";
import type { Act, Opportunity, State } from "../../src/governance/model.ts";
import type { OracleView } from "../../src/oracle2/interface.ts";
import { RECOMMENDED, REFERENCE } from "../../src/governance/policy.ts";
import { world } from "../../src/governance/world.ts";
import { createOracle } from "../../src/oracle2/oracle.ts";

const SEEDS = Number(process.env["MODEL_SEEDS"] ?? 150);

describe("the second oracle follows every generated run", () => {
  it(`no disagreement without a known cause, over ${String(SEEDS)} runs of 120 acts`, () => {
    const unexplained: string[] = [];
    for (let seed = 1; seed <= SEEDS && unexplained.length === 0; seed += 1) {
      const r = generatedRun(REFERENCE, seed, 120);
      const cfg = { mechanism: REFERENCE, policy: r.policy };
      let s: State = world();
      const oracle = createOracle(worldSpec(s), r.policy);
      r.acts.forEach((act, i) => {
        const before = s;
        const viewBefore = oracle.view();
        const res = perform(s, cfg, act);
        s = res.state;
        const found = check(oracle, step(i, before, s, act, res.outcome), s, cfg);
        const view = found.length > 0 ? oracle.view() : viewBefore;
        for (const f of found)
          if (classify(f, s, { act, cfg, view, before, viewBefore }) === "unclassified")
            unexplained.push(`seed ${String(seed)} step ${String(i)} ${act.type}: ${f}`);
      });
    }
    assert.deepEqual(unexplained.slice(0, 5), []);
  });
});

// The classification must explain only what its cause explains: a class that grows to cover a real
// defect would hide it from the comparison above (round 3: A2 was first attributed to every
// disagreement after any reversal, and is now attributed only where the reversal is the cause).
describe("the classification of disagreements with the second oracle is narrow", () => {
  const opp = (id: string, predecessor: string | null = null): Opportunity => ({
    id,
    status: "under-review",
    category: "CAT",
    categoryConfirmed: true,
    deadline: null,
    predecessor,
    strongId: id,
    discoveredAt: 0,
    closedBy: null,
    hadFullSubmission: true,
  });
  const base = (): State => {
    const s = world();
    for (const o of [opp("O1"), opp("O2"), opp("O3", "O2"), opp("O4"), opp("O5")])
      s.opportunities[o.id] = o;
    return s;
  };
  const reversed = (): State => {
    const s = base();
    s.merges["M1"] = { id: "M1", merged: "O2", continuing: "O1", confirmed: true, reversed: true };
    return s;
  };
  const diff = (model: string, oracle: string): string =>
    `DIFF2 the model and the oracle protect different opportunities: challenge:C1: model [${model}], oracle [${oracle}]`;

  it("the records a reversal separates: its two records and their successors, nothing else", () => {
    assert.deepEqual([...separatedByReversal(reversed())].sort(), ["O1", "O2", "O3"]);
    assert.deepEqual([...separatedByReversal(base())], []);
  });

  it("A2 only when the oracle protects more, and only records the reversal separated", () => {
    const sep = separatedByReversal(reversed());
    assert.deepEqual(a2Extras(["O2"], ["O1", "O2"], sep), ["O1"]);
    assert.equal(
      a2Extras(["O2"], ["O2", "O4"], sep),
      null,
      "an extra record the reversal did not touch",
    );
    assert.equal(a2Extras(["O1", "O2"], ["O2"], sep), null, "the model protects more: not A2");
    assert.equal(a2Extras(["O2"], ["O2"], sep), null);
  });

  it("a disagreement of protection: A2 after a reversal that explains it, unclassified otherwise", () => {
    assert.equal(classify(diff("O2", "O1,O2"), reversed()), "A2");
    assert.equal(classify(diff("O2", "O1,O2"), base()), "unclassified", "no reversal");
    assert.equal(classify(diff("O2", "O2,O4"), reversed()), "unclassified", "not separated");
    assert.equal(classify(diff("O1,O2", "O2"), reversed()), "unclassified", "protection lost");
  });

  it("a judgement the classification does not know is unclassified", () => {
    assert.equal(classify("ORACLE2 RULE-2 (13.5): something new", reversed()), "unclassified");
    assert.equal(
      classify("ORACLE2 HUMAN-AUTHORITY (12.8): an agent ended it", base()),
      "unclassified",
    );
    assert.equal(
      classify("DIFF2 canonical opportunity: O2: model O1, oracle O2", base()),
      "unclassified",
    );
    assert.equal(
      classify("DIFF2 status: O1: model qualified, oracle approved-for-execution", base()),
      "unclassified",
    );
  });

  it("a party or hold judgement after a reversal is A2 only with an objection that explains it", () => {
    const finding =
      "ORACLE2 RULE-2 (13.5): confirmBlocking took effect, but the rules refuse it: agent P1 is a party";
    const s = reversed();
    s.challenges["C1"] = {
      id: "C1",
      opportunity: "O2",
      target: { kind: "opportunity", id: "O2" },
      objection: "factual-error",
      severity: "blocking",
      raisedBy: { kind: "agent", id: "V1" },
      confirmedBlocking: true,
      resolution: null,
      withdrawn: false,
      actedOn: false,
      sides: null,
    };
    const cfg = { mechanism: REFERENCE, policy: RECOMMENDED };
    const view = (protects: string[]): OracleView => ({
      objections: [
        {
          key: "challenge:C1",
          kind: "challenge",
          origin: "O2",
          canonical: "O2",
          protects,
          author: { kind: "agent", id: "V1" },
        },
      ],
      canonical: { O1: "O1", O2: "O2", O3: "O3", O4: "O4", O5: "O5" },
      status: {},
      items: {},
      values: {},
      dissents: [],
      execution: {},
    });
    const act = (challenge: string): Act => ({
      type: "confirmBlocking",
      actor: { kind: "agent", id: "P1" },
      challenge,
    });
    assert.equal(classify(finding, s), "unclassified", "without the act and the view");
    // RW4: A2 is the cause only if the agent is a party solely to records the reversal separated.
    const asParty = (st: State, opp: string): State => {
      const x = structuredClone(st);
      x.submissions["S90"] = {
        id: "S90",
        intakeOpportunity: opp,
        submitter: { kind: "agent", id: "P1" },
        reassignedTo: null,
      };
      return x;
    };
    const onlyExtra = asParty(s, "O1");
    assert.equal(
      classify(finding, onlyExtra, { act: act("C1"), cfg, view: view(["O1", "O2", "O3"]) }),
      "A2",
      "P1 is a party only to O1, which the oracle alone still protects",
    );
    const kept = asParty(s, "O2");
    assert.equal(
      classify(finding, kept, { act: act("C1"), cfg, view: view(["O1", "O2", "O3"]) }),
      "unclassified",
      "P1 is a party to O2, which both protect: the finding stands without A2",
    );
    assert.equal(
      classify(finding, onlyExtra, { act: act("C1"), cfg, view: view(["O2", "O3", "O4"]) }),
      "unclassified",
      "the oracle's extra record was not separated by the reversal",
    );
    assert.equal(
      classify(finding, onlyExtra, { act: act("C9"), cfg, view: view(["O1", "O2", "O3"]) }),
      "unclassified",
      "the act concerns another objection",
    );
    assert.equal(
      classify(finding, asParty(base(), "O1"), {
        act: act("C1"),
        cfg,
        view: view(["O1", "O2", "O3"]),
      }),
      "unclassified",
      "no reversal",
    );
    // An over-strict refusal is never A2: A2 makes the oracle, not the model, the stricter.
    assert.equal(
      classify(
        "ORACLE2 OVER-REFUSED (13.5): resolveChallenge is allowed at once by the rules; the model refused it (something)",
        onlyExtra,
        { act: act("C1"), cfg, view: view(["O1", "O2", "O3"]) },
      ),
      "unclassified",
    );
  });

  const challenge = (id: string, on: string): State["challenges"][string] => ({
    id,
    opportunity: on,
    target: { kind: "opportunity", id: on },
    objection: "factual-error",
    severity: "blocking",
    raisedBy: { kind: "agent", id: "V1" },
    confirmedBlocking: true,
    resolution: null,
    withdrawn: false,
    actedOn: false,
    sides: null,
  });
  const views = (objections: { key: string; on: string; protects: string[] }[]): OracleView => ({
    objections: objections.map((o) => ({
      key: o.key,
      kind: o.key.startsWith("request:") ? "request" : "challenge",
      origin: o.on,
      canonical: o.on,
      protects: o.protects,
      author: { kind: "agent", id: "V1" },
    })),
    canonical: { O1: "O1", O2: "O2", O3: "O3", O4: "O4", O5: "O5" },
    status: {},
    items: {},
    values: {},
    dissents: [],
    execution: {},
  });
  const cfg = { mechanism: REFERENCE, policy: RECOMMENDED };

  it("a judgement of an act is weighed against the records before it (round 4)", () => {
    // P2 dismisses C1, about O2; P2 is a party only to O1, which the oracle alone still protects.
    const before = reversed();
    before.challenges["C1"] = challenge("C1", "O2");
    before.submissions["S90"] = {
      id: "S90",
      intakeOpportunity: "O1",
      submitter: { kind: "agent", id: "P2" },
      reassignedTo: null,
    };
    const after = structuredClone(before);
    const c1 = after.challenges["C1"];
    if (c1 !== undefined)
      c1.resolution = { kind: "dismissed", by: { kind: "agent", id: "P2" }, refutedItem: null };
    const finding =
      "ORACLE2 RULE-2 (13.5): resolveChallenge took effect, but the rules refuse it: agent P2 is a party (or related to one) and may not resolve a challenge about it";
    const act: Act = {
      type: "resolveChallenge",
      actor: { kind: "agent", id: "P2" },
      challenge: "C1",
      resolution: "dismissed",
    };
    const viewBefore = views([{ key: "challenge:C1", on: "O2", protects: ["O1", "O2", "O3"] }]);
    const viewAfter = views([]);
    assert.equal(classify(finding, after, { act, cfg, view: viewAfter, before, viewBefore }), "A2");
    assert.equal(
      classify(finding, after, { act, cfg, view: viewAfter }),
      "unclassified",
      "after the act C1 no longer stands, so nothing explains the finding",
    );
    const party = structuredClone(before);
    party.submissions["S91"] = {
      id: "S91",
      intakeOpportunity: "O2",
      submitter: { kind: "agent", id: "P2" },
      reassignedTo: null,
    };
    assert.equal(
      classify(finding, after, { act, cfg, view: viewAfter, before: party, viewBefore }),
      "unclassified",
      "P2 is also a party to O2, which both protected before the act",
    );
  });

  it("a gate finding after a reversal is A2 only if every objection it counts is a separated extra", () => {
    const gate = (t: string, what: string, at: string): string =>
      `ORACLE2 ${t} (10.7, 11.4, 12.3): qualify took effect, but the rules refuse it: ${t} refused: ${what} stands against ${at}`;
    const act: Act = { type: "qualify", actor: { kind: "service" }, opportunity: "O1" };
    const s = reversed();
    s.challenges["C1"] = challenge("C1", "O2");
    const only = views([{ key: "challenge:C1", on: "O2", protects: ["O1", "O2", "O3"] }]);
    const ctx = (state: State, view: OracleView) => ({
      act,
      cfg,
      view,
      before: state,
      viewBefore: view,
    });
    assert.equal(classify(gate("T6", "a blocking challenge", "O1"), s, ctx(s, only)), "A2");
    assert.equal(
      classify(
        gate("T10", "a blocking challenge, legal concern or situation gone", "O1"),
        s,
        ctx(s, only),
      ),
      "A2",
    );
    // A second challenge against O1 that the model protects too: the gate is refused without A2.
    const both = structuredClone(s);
    both.challenges["C2"] = challenge("C2", "O1");
    const two = views([
      { key: "challenge:C1", on: "O2", protects: ["O1", "O2", "O3"] },
      { key: "challenge:C2", on: "O1", protects: ["O1"] },
    ]);
    assert.equal(
      classify(gate("T6", "a blocking challenge", "O1"), both, ctx(both, two)),
      "unclassified",
    );
    // The record the gate names was not separated by the reversal.
    const far = views([{ key: "challenge:C1", on: "O2", protects: ["O2", "O3", "O4"] }]);
    assert.equal(
      classify(gate("T6", "a blocking challenge", "O4"), s, ctx(s, far)),
      "unclassified",
    );
    // The finding names a request; the only objection the oracle counts is a challenge.
    assert.equal(
      classify(gate("T6", "a request for evidence", "O1"), s, ctx(s, only)),
      "unclassified",
    );
    // No reversal: nothing is separated.
    const plain = base();
    plain.challenges["C1"] = challenge("C1", "O2");
    assert.equal(
      classify(gate("T6", "a blocking challenge", "O1"), plain, ctx(plain, only)),
      "unclassified",
    );
    // A gate the comparison does not know, and a text that only resembles the oracle's.
    assert.equal(
      classify(gate("T9", "a blocking challenge", "O1"), s, ctx(s, only)),
      "unclassified",
    );
    assert.equal(
      classify(`${gate("T6", "a blocking challenge", "O1")} and more`, s, ctx(s, only)),
      "unclassified",
    );
  });
});

describe("the classes of readings are as narrow as their readings", () => {
  it("A9 is the hold-release reading under OD-30 (a) only", () => {
    const s = world();
    assert.equal(
      classify(
        "ORACLE2 RULE-4 (13.5 rule 4, 10.9; OD-30): releaseHold took effect at once, but it may only be proposed: releaseHold would end hold:H1, raised by agent P1; under OD-30 (a) it needs the human supervisor",
        s,
      ),
      "A9",
    );
    for (const option of ["b", "c"])
      assert.equal(
        classify(
          `ORACLE2 RULE-4 (13.5 rule 4, 10.9; OD-30): releaseHold took effect at once, but it may only be proposed: releaseHold would end hold:H1, raised by agent P1; under OD-30 (${option}) it needs the human supervisor`,
          s,
        ),
        "unclassified",
        `OD-30 (${option})`,
      );
  });
});
