// The step invariants of the generated runs and the scenarios. Since round 2 they come from the
// independent specification in src/oracle/ (see src/oracle/spec.ts for why), not from the model:
// the earlier checks asked the model which objections stood, so they shared its assumptions and
// missed R1 to R3. Round 1's checks are kept in git history (68f63b7).
//
// What stays here is the determinism check, which is a property of the model itself: the same
// records give the same objections and gates whatever order they were inserted in (O10).

import { evaluateGate, compareIds, objections } from "./model.ts";
import type { Config, State } from "./model.ts";
import { checkStep } from "../oracle/invariants.ts";
import type { Violation } from "../oracle/invariants.ts";

export { checkStep };
export type { Violation };

/** O10: the same records give the same objections and gate results, whatever order they were inserted in. */
export function checkDeterminism(state: State, cfg: Config, shuffleSeed: number): Violation[] {
  const shuffled = shuffleState(state, shuffleSeed);
  const a = objections(state, cfg)
    .map((o) => `${o.key}@${o.subjects.join(",")}`)
    .sort();
  const b = objections(shuffled, cfg)
    .map((o) => `${o.key}@${o.subjects.join(",")}`)
    .sort();
  const out: Violation[] = [];
  if (a.join("|") !== b.join("|"))
    out.push({
      invariant: "INV-O10 objections depend on insertion order",
      detail: `${a.length} against ${b.length}`,
    });
  for (const id of Object.keys(state.opportunities).sort(compareIds)) {
    const g1 = evaluateGate(state, cfg, id, "execution").blocks.slice().sort().join(" ");
    const g2 = evaluateGate(shuffled, cfg, id, "execution").blocks.slice().sort().join(" ");
    if (g1 !== g2)
      out.push({
        invariant: "INV-O10 gate depends on insertion order",
        detail: `${id}: ${g1} / ${g2}`,
      });
  }
  return out;
}

function shuffleState(state: State, seed: number): State {
  const s = structuredClone(state);
  let x = seed >>> 0 || 1;
  const rand = (): number => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
  for (const key of Object.keys(s) as (keyof State)[]) {
    const col = s[key];
    if (col === null || typeof col !== "object" || Array.isArray(col)) continue;
    const entries = Object.entries(col as Record<string, unknown>);
    for (let i = entries.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      [entries[i], entries[j]] = [entries[j] as [string, unknown], entries[i] as [string, unknown]];
    }
    (s as unknown as Record<string, unknown>)[key] = Object.fromEntries(entries);
  }
  return s;
}
