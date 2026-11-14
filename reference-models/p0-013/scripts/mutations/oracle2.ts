// Mutations of the second oracle (src/oracle2/), written by another author: a corrupted oracle must be
// caught by its own tests or by the comparison with the model (every directed test follows the second
// oracle through test/governance/helpers.ts; test/governance/oracle2-compare.test.ts over generated
// runs). This is the converse of the model's mutations: the model-against-oracle comparison must
// notice a wrong oracle, not only a wrong model.

import type { Mutation } from "./types.ts";

const S = "src/oracle2/state.ts";
const J = "src/oracle2/judge.ts";
const BR = "src/bridge/oracle2.ts";
const EX = "src/bridge/explain.ts";
const TESTS = [
  "test/governance/explain-narrow.test.ts",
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
    // Round 4: ported to the text the round's later corrections wrote; the same fault. Round 4's classification is where an unknown finding with a context ends.
    find: '    return approvalActionable(state, ctx.cfg, restored).actionable ? "unclassified" : "STRICTER";\n  return "unclassified";',
    replace:
      '    return approvalActionable(state, ctx.cfg, restored).actionable ? "unclassified" : "STRICTER";\n  return "SCOPE";',
    tests: TESTS,
  },
  {
    id: "r4-bridge-a29-without-confirmation",
    category: "the comparison: round 4",
    file: EX,
    find: '          records.some((c) => c.by.kind === "agent" && c.result === "confirmed" && c.seq > r.seq),',
    replace: "          true,",
    tests: TESTS,
  },
  {
    id: "r4-bridge-corroboration-lineage-any-parent",
    category: "the comparison: round 4",
    file: EX,
    find: "          corroboratesParentsByLevelOnly(state, cfg, id, r.corroborating),",
    replace: "          true,",
    tests: TESTS,
  },
  {
    id: "r4-bridge-corroboration-lineage-any-check",
    category: "the comparison: round 4",
    file: EX,
    find: '          r.check === "independent-source" &&\n          r.corroborating !== null &&\n          !corroborates(',
    replace: "          r.corroborating !== null &&\n          !corroborates(",
    tests: TESTS,
  },
  {
    id: "r4-bridge-a33-any-computation",
    category: "the comparison: round 4",
    file: EX,
    find: '    if ((item.derivedFrom ?? []).length > 0 && personDecided(state, cfg, id)) return "A33";',
    replace: '    if ((item.derivedFrom ?? []).length > 0) return "A33";',
    tests: TESTS,
  },
  {
    id: "r4-bridge-a46-any-challenge",
    category: "the comparison: round 4",
    file: BR,
    find: '      c.objection === "conflict" &&\n      c.raisedBy.kind === "service" &&',
    replace: "      true &&",
    tests: TESTS,
  },
  {
    id: "r4-bridge-t7-any-status",
    category: "the comparison: round 4",
    file: BR,
    find: '    return (ctx.before ?? state).opportunities[t7]?.status === "qualified" ? "T7" : "unclassified";',
    replace: '    return "T7";',
    tests: TESTS,
  },
  {
    id: "r4-bridge-restored-always-stricter",
    category: "the comparison: round 4",
    file: BR,
    find: '    return approvalActionable(state, ctx.cfg, restored).actionable ? "unclassified" : "STRICTER";',
    replace: '    return "STRICTER";',
    tests: TESTS,
  },
  {
    id: "r4-bridge-a43-unrelated",
    category: "the comparison: round 4",
    file: EX,
    find: '        (s) => s.kind === "agent" && relatedUnder(state, cfg, s.id, (a.assessor as { id: Id }).id),',
    replace: '        (s) => s.kind === "agent",',
    tests: TESTS,
  },
  {
    id: "r4-bridge-scope-any-derived",
    category: "the comparison: round 4",
    file: EX,
    find: '    if (v.basis === "derived" && !derivedMatches(state, vid) && !standing && !support)',
    replace: '    if (v.basis === "derived" && !standing && !support)',
    tests: TESTS,
  },
  {
    id: "r4-bridge-duplicate-any-objection",
    category: "the comparison: round 4",
    file: EX,
    find: '          c.objection === "duplicate" &&',
    replace: '          c.objection !== "conflict" &&',
    tests: TESTS,
  },
];
