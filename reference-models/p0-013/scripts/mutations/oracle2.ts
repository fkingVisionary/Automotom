// Mutations of the second oracle (src/oracle2/), written by another author: a corrupted oracle must be
// caught by its own tests or by the comparison with the model (every directed test follows the second
// oracle through test/governance/helpers.ts; test/governance/oracle2-compare.test.ts over generated
// runs). This is the converse of the model's mutations: the model-against-oracle comparison must
// notice a wrong oracle, not only a wrong model.

import type { Mutation } from "./types.ts";

const S = "src/oracle2/state.ts";
const J = "src/oracle2/judge.ts";
const BR = "src/bridge/oracle2.ts";
const TESTS = [
  "test/governance/round4.test.ts",
  "test/oracle2/oracle2.test.ts",
  "test/governance/round3.test.ts",
  "test/governance/r-series.test.ts",
  "test/governance/oracle2-compare.test.ts",
];

export const ORACLE2_MUTATIONS: Mutation[] = [
  {
    id: "o2-lineage-no-successors",
    category: "second oracle: lineage",
    file: S,
    find: "      for (const rec of s.recs.values()) if (rec.predecessor === r) add(rec.id);\n",
    replace: "",
    tests: TESTS,
  },
  {
    id: "o2-lineage-no-merged-group",
    category: "second oracle: lineage",
    file: S,
    find: "      for (const m of group(s, r)) add(m);\n",
    replace: "",
    tests: TESTS,
  },
  {
    id: "o2-human-authority-off",
    category: "second oracle: human authority",
    file: J,
    find: '    if (approved.length > 0) {\n      if (ch.change !== "moved") j.removes.push(key);',
    replace: '    if (false as boolean) {\n      if (ch.change !== "moved") j.removes.push(key);',
    tests: TESTS,
  },
  {
    id: "o2-upheld-always-substance",
    category: "second oracle: no-op upheld",
    file: J,
    find: '      return c.objection === "situation-gone";',
    replace: "      return true;",
    tests: TESTS,
  },
  {
    id: "o2-any-duplicate-is-possible",
    category: "second oracle: possible duplicates",
    file: S,
    find: '  return c.objection === "duplicate" && c.author.kind === "service";',
    replace: '  return c.objection === "duplicate";',
    tests: TESTS,
  },
  {
    id: "o2-agent-challenge-always-in-effect",
    category: "second oracle: blocking",
    file: S,
    find: '    (c.author.kind !== "agent" || c.raisedInEffect || c.confirmedBlocking)',
    replace: "    true",
    tests: TESTS,
  },
  {
    id: "o2-no-party",
    category: "second oracle: rule 2",
    file: S,
    find: '  if (actor.kind !== "agent") return false;\n  const mine',
    replace: '  if (actor.kind !== "agent" || true) return false;\n  const mine',
    tests: TESTS,
  },
  {
    id: "o2-rule4-off",
    category: "second oracle: rule 4",
    file: J,
    find: '    if (ch.change === "moved" || own || upheld || sameActor(author, actor)) continue;',
    replace: "    continue;",
    tests: TESTS,
  },
  // The classification of disagreements (the author's, not the oracle's): a class that covers more
  // than its cause would hide a defect.
  {
    id: "bridge-a2-any-reversal",
    category: "comparison: classification",
    file: BR,
    find: "  return extra.every((x) => separated.has(x)) ? extra : null;",
    replace: "  return separated.size > 0 ? extra : null;",
    tests: TESTS,
  },
  {
    id: "bridge-unknown-is-explained",
    category: "comparison: classification",
    file: BR,
    find: '    return "STRICTER";\n  return "unclassified";',
    replace: '    return "STRICTER";\n  return "SCOPE";',
    tests: TESTS,
  },
];
