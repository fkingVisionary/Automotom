import { agent as A, HUMAN, SERVICE } from "../../src/governance/model.ts";
import type { Id } from "../../src/governance/model.ts";
import type { Probe } from "./lib.ts";

/** A triaged opportunity whose qualification gate passes; values by `assessor`. */
export function goodOpp(
  p: Probe,
  opts: {
    submitter?: string;
    strongId: string;
    assessor?: string;
    ev1?: string;
    ev2?: string;
    verifier?: string;
    triage?: boolean;
    category?: string;
  },
): { x: Id; good: Id; corr: Id; values: Id[] } {
  const submitter = opts.submitter ?? "K1";
  const assessor = opts.assessor ?? "K2";
  p.do({
    type: "submit",
    actor: A(submitter),
    strongId: opts.strongId,
    category: opts.category ?? "CAT",
    kind: "full",
  });
  const x = p.last("O");
  if (opts.triage !== false) p.do({ type: "triage", actor: HUMAN, opportunity: x });
  p.do({
    type: "attachEvidence",
    actor: A(opts.ev1 ?? "K2"),
    opportunity: x,
    source: "S1",
    capturedBy: "platform",
  });
  const good = p.last("E");
  p.do({
    type: "attachEvidence",
    actor: A(opts.ev2 ?? "K3"),
    opportunity: x,
    source: "S2",
    capturedBy: "platform",
  });
  const corr = p.last("E");
  p.do({
    type: "verify",
    actor: A(opts.verifier ?? "V2"),
    item: good,
    result: "confirmed",
    check: "independent-source",
    corroborating: corr,
  });
  p.do({
    type: "assess",
    actor: A(assessor),
    opportunity: x,
    blind: true,
    values: [
      {
        dimension: "revenue",
        basis: "measured",
        amount: 120,
        cites: [{ item: good, stance: "supports" }],
      },
      { dimension: "risk", basis: "estimated", amount: 2 },
      {
        dimension: "profit",
        basis: "measured",
        amount: 40,
        cites: [{ item: good, stance: "supports" }],
      },
      {
        dimension: "demand",
        basis: "measured",
        amount: 80,
        cites: [{ item: good, stance: "supports" }],
      },
    ],
  });
  const v = p.last("V");
  const n = Number(v.slice(1));
  return { x, good, corr, values: [`V${n - 3}`, `V${n - 2}`, `V${n - 1}`, v] };
}
export { A, HUMAN, SERVICE };
