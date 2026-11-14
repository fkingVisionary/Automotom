// Q7 (attack 1): agent-only sequences that try to reverse a refutation the human supervisor decided
// (directly) or confirmed (an agent's upheld challenge, proposed on an approved opportunity and
// confirmed by the human supervisor). W is approved for execution; its figures cite E. After the
// decision each sequence is tried, and E's state, W's actionability and the start are printed:
//   s1  agents confirm E, with and without new corroborating evidence, several times;
//   s2  an agent upholds or dismisses the contradiction the confirmation opened;
//   (Q4's pattern, an agent-vs-agent contradiction opened before the human decides, is in q4.)
//   s4  an agent raises a new blocking challenge against E, another dismisses it, a third confirms E;
//   s5  a provisional hold on the agent that proposed the refutation, withdrawn again.
// Run from reference-models/p0-013:  node review/probes-4/q7-reverse-human-refutation.ts
import {
  T,
  A,
  HUMAN,
  SERVICE,
  reference,
  goodOpp,
  approvalActionable,
  itemLevel,
  show,
} from "./lib4.ts";
import type { Act } from "../../src/governance/model.ts";

type Seq = (t: T, w: string, e: string) => string[];
const confirmPlain = (t: T, e: string, by: string): string =>
  t.do({ type: "verify", actor: A(by), item: e, result: "confirmed", check: "platform-capture" })
    .kind;
const seqs: Record<string, Seq> = {
  s1: (t, w, e) => {
    const out = [confirmPlain(t, e, "V2"), confirmPlain(t, e, "V3")];
    t.do({
      type: "attachEvidence",
      actor: A("K3"),
      opportunity: w,
      source: "S3",
      capturedBy: "platform",
    });
    const fresh = t.last("E");
    out.push(
      t.do({
        type: "verify",
        actor: A("V4"),
        item: e,
        result: "confirmed",
        check: "independent-source",
        corroborating: fresh,
      }).kind,
    );
    return out;
  },
  s2: (t, _w, e) => {
    const out = [confirmPlain(t, e, "V2")];
    const c =
      Object.values(t.state.challenges)
        .filter((x) => x.objection === "contradiction")
        .at(-1)?.id ?? "";
    for (const [by, res] of [
      ["V3", "upheld"],
      ["V4", "dismissed"],
    ] as const) {
      const r = t.do({ type: "resolveChallenge", actor: A(by), challenge: c, resolution: res });
      out.push(`${by} ${res} ${c} -> ${r.kind}${r.kind === "refused" ? ` (${r.reason})` : ""}`);
      if (r.kind === "proposed")
        out.push(
          `V2 confirms -> ${t.do({ type: "confirmProposal", actor: A("V2"), proposal: r.proposal }).kind}`,
        );
    }
    return out;
  },
  s4: (t, w, e) => {
    t.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: w,
      target: { kind: "item", id: e },
      objection: "factual-error",
      severity: "blocking",
    });
    const c = t.last("C");
    const r = t.do({
      type: "resolveChallenge",
      actor: A("V2"),
      challenge: c,
      resolution: "dismissed",
    });
    return [
      `V2 dismisses ${c} -> ${r.kind}${r.kind === "refused" ? ` (${r.reason})` : ""}`,
      confirmPlain(t, e, "V3"),
    ];
  },
  s5: (t, _w, _e) => {
    t.do({ type: "placeHold", actor: A("V1"), subject: { kind: "agent", id: "V4" } });
    const h = t.last("H");
    const r = t.do({ type: "releaseHold", actor: A("V1"), hold: h });
    return [`V1 withdraws its hold on V4 -> ${r.kind}`];
  },
};

for (const how of ["human-refutes", "human-confirms-V4-upheld"] as const)
  for (const od30 of ["a", "b", "c"] as const)
    for (const [name, seq] of Object.entries(seqs)) {
      const t = new T(reference({ od30 }));
      const { x: w, good: e } = goodOpp(t, { strongId: "bW" });
      t.do({ type: "qualify", actor: SERVICE, opportunity: w });
      t.do({ type: "approveExecution", actor: HUMAN, opportunity: w });
      if (how === "human-refutes")
        t.do({ type: "verify", actor: HUMAN, item: e, result: "refuted", check: "examination" });
      else {
        t.do({
          type: "raiseChallenge",
          actor: A("V1"),
          opportunity: w,
          target: { kind: "item", id: e },
          objection: "factual-error",
          severity: "blocking",
        });
        const c = t.last("C");
        const p = t.do({
          type: "resolveChallenge",
          actor: A("V4"),
          challenge: c,
          resolution: "upheld",
        } as Act);
        if (p.kind === "proposed")
          t.do({ type: "confirmProposal", actor: HUMAN, proposal: p.proposal });
      }
      const steps = seq(t, w, e);
      const start = t.do({ type: "startVenture", actor: SERVICE, opportunity: w });
      console.log(
        `${how}, OD-30 (${od30}), ${name}: ${show(steps)}; ${e} ${itemLevel(t.state, t.cfg, e)}; W actionable ${approvalActionable(t.state, t.cfg, w).actionable}; start -> ${start.kind}; first spec ${show(t.specIntegrity())}; oracle2 unclassified ${show(t.oracle2Unclassified())}`,
      );
    }
