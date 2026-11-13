// G2: a category correction that leaves a dissent standing but changes what it blocks. A risk level
// above CAT's ceiling is a risk dissent (blocks T6, T10, T11). In a category whose profile has the
// same ceiling but does not list "risk" as a risk dimension, the same value is an estimated dissent,
// which the specification says blocks nothing on its own and the model lets other estimates outvote.
// The key does not change, so neither the model's comparison nor the specification's step check sees
// an end. G3: a category under a prohibited parent.
import { evaluateGate, objections } from "../../src/governance/model.ts";
import { standing } from "../../src/oracle/spec.ts";
import { PROFILE, reference, world } from "../../src/governance/world.ts";
import { A, HUMAN, SERVICE, Trace, goodOpp } from "../../test/governance/helpers.ts";

{
  const t = new Trace(reference({ od31: "b-reviewer" }));
  // The human supervisor publishes a profile for LOOSE long before: same thresholds as CAT, risk not a risk dimension.
  t.do({
    type: "publishProfile",
    actor: HUMAN,
    category: "LOOSE",
    profile: { ...structuredClone(PROFILE), riskDimensions: [] },
  });
  const { x } = goodOpp(t, { strongId: "bX", risk: 2 });
  // A rival estimator (P1) records a risk of 4 against a ceiling of 3: a risk dissent.
  t.do({
    type: "assess",
    actor: A("P1"),
    opportunity: x,
    blind: true,
    values: [{ dimension: "risk", basis: "estimated", amount: 4 }],
  });
  const v = t.last("V");
  // Two more independent low estimates.
  t.do({
    type: "assess",
    actor: A("K3"),
    opportunity: x,
    blind: true,
    values: [{ dimension: "risk", basis: "estimated", amount: 1 }],
  });
  t.do({
    type: "assess",
    actor: A("P2"),
    opportunity: x,
    blind: true,
    values: [{ dimension: "risk", basis: "estimated", amount: 1 }],
  });
  const k = (s: typeof t.state): string =>
    `model ${objections(s, t.cfg).find((o) => o.key === `value:${v}`)?.kind}, spec ${JSON.stringify(
      standing(s, t.cfg)
        .filter((o) => o.key === `value:${v}`)
        .map((o) => [o.kind, o.blocks]),
    )}`;
  console.log(
    `G2 before: ${k(t.state)}; T6 blocks ${JSON.stringify(evaluateGate(t.state, t.cfg, x, "qualification").blocks)}`,
  );
  const c = t.do({ type: "correctCategory", actor: A("R"), opportunity: x, category: "LOOSE" });
  console.log(
    `G2 reviewer R corrects the category -> ${c.kind}${c.kind === "applied" ? ` removed ${JSON.stringify(c.removed)}` : ""}; after: ${k(t.state)}; T6 blocks ${JSON.stringify(evaluateGate(t.state, t.cfg, x, "qualification").blocks)}`,
  );
  const q = t.do({ type: "qualify", actor: SERVICE, opportunity: x });
  const ap = t.do({ type: "approveExecution", actor: HUMAN, opportunity: x });
  const st = t.do({ type: "startVenture", actor: SERVICE, opportunity: x });
  console.log(
    `G2 qualify ${q.kind}, approve ${ap.kind}, start ${st.kind}; oracle: ${JSON.stringify(t.integrity())}`,
  );
}

{
  const s = world();
  s.categories["SUBBANNED"] = {
    id: "SUBBANNED",
    parent: "BANNED",
    prohibited: false,
    restricted: false,
    profiles: [],
  };
  const t = new Trace(reference(), s);
  const { x } = goodOpp(t, { strongId: "bY" });
  t.do({ type: "qualify", actor: SERVICE, opportunity: x });
  t.do({ type: "approveExecution", actor: HUMAN, opportunity: x });
  const c = t.do({ type: "correctCategory", actor: HUMAN, opportunity: x, category: "SUBBANNED" });
  const st = t.do({ type: "startVenture", actor: SERVICE, opportunity: x });
  console.log(
    `G3 human corrects an approved opportunity into a child of a prohibited category -> ${c.kind}; start -> ${st.kind}; gate blocks ${JSON.stringify(evaluateGate(t.state, t.cfg, x, "execution").blocks)}; spec T11 blockers ${JSON.stringify(t.specBlockers(x, "T11"))}\n  oracle: ${JSON.stringify(t.integrity())}`,
  );
}
