// Q2 (attacks 3, 5, 7): a dissent's support that lies on another opportunity. The rule-4 comparison
// of the model (touched(), comparison()) looks only at objections whose subjects the act touches, or
// whose support list names the record the act writes. A dissent D on X cites item E; E's standing can
// depend on an item recorded on another record Y:
//   (a) "corroboration": E is a contributor's capture (claimed) raised to `corroborated` by a
//       verifier's confirmation against E_c, a platform capture on Y; refuting E_c drops E to
//       `claimed` (MF-21: the second item must itself count, now), so D stops standing;
//   (b) "parent": E is a computation whose parent P is on Y (attachEvidence's derivedFrom names any
//       existing item); refuting P refutes E through lineage (VSM row 18), so D stops standing.
// In both, the refutation writes a record on Y only. Is D's end compared (rule 4), and is rule 2
// applied to the refuter (a party to X, P1 here, in the "party" variant)?
//
// Run from reference-models/p0-013:  node review/probes-4/q2-dissent-support-elsewhere.ts
import { T, A, HUMAN, reference, objections, itemLevel, show } from "./lib4.ts";

for (const path of ["corroboration", "parent"] as const)
  for (const refuter of ["V4", "P1"] as const)
    for (const od30 of ["a", "b", "c"] as const) {
      const t = new T(reference({ od30 }));
      // X: submitted by P1 in the "party" variant (so P1 is the beneficiary), else by K1.
      t.do({
        type: "submit",
        actor: A(refuter === "P1" ? "P1" : "K1"),
        strongId: "bX",
        category: "CAT",
        kind: "full",
      });
      const x = t.last("O");
      t.do({ type: "triage", actor: HUMAN, opportunity: x });
      t.do({ type: "submit", actor: A("K3"), strongId: "bY", category: "CAT", kind: "full" });
      const y = t.last("O");
      t.do({ type: "triage", actor: HUMAN, opportunity: y });
      let e: string;
      if (path === "corroboration") {
        t.do({
          type: "attachEvidence",
          actor: A("K2"),
          opportunity: x,
          source: "S1",
          capturedBy: "contributor",
        });
        e = t.last("E");
        t.do({
          type: "attachEvidence",
          actor: A("K3"),
          opportunity: y,
          source: "S2",
          capturedBy: "platform",
        });
        const ec = t.last("E");
        t.do({
          type: "verify",
          actor: A("V2"),
          item: e,
          result: "confirmed",
          check: "independent-source",
          corroborating: ec,
        });
      } else {
        t.do({
          type: "attachEvidence",
          actor: A("K3"),
          opportunity: y,
          source: "S2",
          capturedBy: "platform",
        });
        const p = t.last("E");
        t.do({
          type: "attachEvidence",
          actor: A("K2"),
          opportunity: x,
          source: "S1",
          capturedBy: "platform",
          derivedFrom: [p],
        });
        e = t.last("E");
      }
      const target =
        path === "corroboration"
          ? (Object.values(t.state.verifications).find((r) => r.item === e)?.corroborating ?? "")
          : (t.state.items[e]?.derivedFrom[0] ?? "");
      // K2's blind measured revenue of 50 on X breaches the minimum (105): a fact dissent D.
      t.do({
        type: "assess",
        actor: A("K2"),
        opportunity: x,
        blind: true,
        values: [
          {
            dimension: "revenue",
            basis: "measured",
            amount: 50,
            cites: [{ item: e, stance: "supports" }],
          },
        ],
      });
      const d = `value:${t.last("V")}`;
      const before = objections(t.state, t.cfg).some((o) => o.key === d);
      const lvlBefore = itemLevel(t.state, t.cfg, e);
      const r = t.do({
        type: "verify",
        actor: A(refuter),
        item: target,
        result: "refuted",
        check: "examination",
      });
      const after = objections(t.state, t.cfg).some((o) => o.key === d);
      console.log(
        `${path}, refuter ${refuter}${refuter === "P1" ? " (submitter of X)" : ""}, OD-30 (${od30}): D=${d} on ${x} stands ${before} (${e} ${lvlBefore}); ${refuter} refutes ${target} on ${y} -> ${r.kind}${r.kind === "applied" ? ` removed ${show(r.removed)}` : r.kind === "proposed" ? ` removes ${show(r.removes)}` : ` (${r.reason})`}; ${e} now ${itemLevel(t.state, t.cfg, e)}; D stands ${after}`,
      );
      console.log(`  first spec: ${show(t.specIntegrity())}`);
      console.log(`  oracle2 unclassified: ${show(t.oracle2Unclassified())}`);
      console.log(`  oracle2 classified: ${show(t.oracle2Classified())}`);
    }
