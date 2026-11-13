// R?: an objection inherited by a successor (C7 correction) stops applying when the successor is merged.
import { reference } from "../../src/governance/world.ts";
import { Probe } from "./lib.ts";
import { goodOpp, A, HUMAN, SERVICE } from "./build.ts";

for (const kind of ["challenge"] as ("challenge" | "request" | "dissent")[]) {
  // type widened when copied into the repository; behaviour unchanged
  const p = new Probe(reference({ od32: "a-one-reviewer" }));
  // X: older, good opportunity, strong id bX.
  const { x } = goodOpp(p, { strongId: "bX" });
  // Z: the same real-world opportunity as W later; objection placed on it; rejected.
  p.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
  const z = p.last("O");
  p.do({ type: "triage", actor: HUMAN, opportunity: z });
  if (kind === "challenge")
    p.do({
      type: "raiseChallenge",
      actor: A("V1"),
      opportunity: z,
      target: { kind: "opportunity", id: z },
      objection: "factual-error",
      severity: "blocking",
    });
  if (kind === "request") p.do({ type: "openRequest", actor: A("R2"), opportunity: z });
  if (kind === "dissent") {
    p.do({
      type: "attachEvidence",
      actor: A("K2"),
      opportunity: z,
      source: "S3",
      capturedBy: "platform",
    });
    const e = p.last("E");
    p.do({
      type: "assess",
      actor: A("K2"),
      opportunity: z,
      blind: true,
      values: [
        {
          dimension: "revenue",
          basis: "measured",
          amount: 60,
          cites: [{ item: e, stance: "supports" }],
        },
      ],
    });
  }
  p.do({ type: "reject", actor: A("R"), opportunity: z });
  // W: successor of Z (same strong id).
  p.do({ type: "submit", actor: A("K3"), strongId: "bZ", category: "CAT", kind: "full" });
  const w = p.last("O");
  p.do({ type: "triage", actor: HUMAN, opportunity: w });
  console.log(
    `[${kind}] W=${w} predecessor=${p.state.opportunities[w]?.predecessor}; W gate before merge:`,
    p.gate(w).filter((b) => !b.startsWith("unsupported")),
  );
  console.log(`[${kind}] X gate before merge:`, p.gate(x));
  // Reviewers merge W into X (X discovered first).
  const o = p.do({ type: "merge", actor: A("R"), a: x, b: w });
  if (o.kind === "proposed")
    p.do({ type: "confirmProposal", actor: A("R2"), proposal: o.proposal });
  console.log(`[${kind}] objections after:`, p.objs());
  console.log(`[${kind}] X gate after merge:`, p.gate(x));
  p.do({ type: "qualify", actor: SERVICE, opportunity: x });
  p.do({ type: "approveExecution", actor: HUMAN, opportunity: x });
  p.do({ type: "startVenture", actor: SERVICE, opportunity: x });
  console.log(`[${kind}] X status:`, p.state.opportunities[x]?.status);
  p.dump(kind);
}
