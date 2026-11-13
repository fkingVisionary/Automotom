// The second independent review's 31 mutations (review/REVIEW-2.md), kept as part of the suite.
// Their find texts are the reviewer's; where a correction changed the code they target, the text is
// updated to the corrected code and the change is noted.

import { GOV, M } from "./types.ts";
import type { Mutation } from "./types.ts";

export const REVIEW2_MUTATIONS: Mutation[] = [
  {
    id: "N1-withdraw-after-acted-on",
    category: "review 2: governance",
    file: M,
    find: "if (c === undefined || !sameActor(c.raisedBy, a) || c.actedOn || c.resolution !== null)",
    replace: "if (c === undefined || !sameActor(c.raisedBy, a) || c.resolution !== null)",
    tests: GOV,
  },
  {
    id: "N2-agent-releases-own-confirmed-hold",
    category: "review 2: governance",
    file: M,
    find: '      if (h.confirmed || h.placedBy.kind !== "agent") return "human-only";\n      if (sameActor(h.placedBy, a)) return null;',
    replace:
      '      if (sameActor(h.placedBy, a)) return null;\n      if (h.confirmed || h.placedBy.kind !== "agent") return "human-only";',
    tests: GOV,
  },
  {
    id: "N3-estimated-dissent-never-blocks",
    category: "review 2: governance",
    file: M,
    find: "          blocks.push(`estimated-dissent:${dim}`);\n      } else {",
    replace: "          void 0;\n      } else {",
    tests: GOV,
  },
  {
    id: "N4-components-most-favourable",
    category: "review 2: governance",
    file: M,
    find: "if (prev === undefined || lessFavourable(state, opp, dim, e.x, prev)) worst.set(g, e.x);",
    replace:
      "if (prev === undefined || lessFavourable(state, opp, dim, prev, e.x)) worst.set(g, e.x);",
    tests: GOV,
  },
  {
    id: "N5-estimator-most-favourable-value",
    category: "review 2: governance",
    file: M,
    find: "if (prev === undefined || lessFavourable(state, opp, dim, e.x, prev.x)) byActor.set(k, e);",
    replace:
      "if (prev === undefined || lessFavourable(state, opp, dim, prev.x, e.x)) byActor.set(k, e);",
    tests: GOV,
  },
  {
    id: "N6-agent-resolves-legal-concern",
    category: "review 2: governance",
    file: M,
    find: '      if (c.objection === "legal-concern") return "human-only";\n',
    replace: "",
    tests: GOV,
  },
  {
    id: "N7-agent-corrects-category-when-approved",
    category: "review 2: governance",
    file: M,
    find: '      if (o.status === "approved-for-execution") return "human-only";\n      return triageAuthorised',
    replace: "      return triageAuthorised",
    tests: GOV,
  },
  {
    id: "N8-agent-merges-approved",
    category: "review 2: governance",
    file: M,
    find: '            o.status === "approved-for-execution" ||\n            o.status === "approved-for-investigation" ||\n            o.status === "active-venture",',
    replace: '            o.status === "approved-for-investigation",',
    tests: GOV,
  },
  {
    id: "N9-task-starts-under-objection",
    category: "review 2: governance",
    file: M,
    find: "      if (!standing) return null;\n      if (cfg.policy.od33",
    replace: "      return null;\n      if (cfg.policy.od33",
    tests: GOV,
  },
  {
    id: "N10-spending-under-objection",
    category: "review 2: governance",
    file: M,
    find: '        if (blocking) return "suspended-by-objection";\n      }\n      return null;',
    replace: "        void blocking;\n      }\n      return null;",
    tests: GOV,
  },
  {
    id: "N11-legal-concern-at-T8",
    category: "review 2: governance",
    file: M,
    find: 'if (legal && cfg.policy.od34LegalAtT8 === "b-refuses-unless-human" && a.kind !== "human")\n        return "legal-concern";',
    replace: "void legal;",
    tests: GOV,
  },
  {
    id: "N12-resolve-on-approved-not-proposed",
    category: "review 2: governance",
    file: M,
    // Round 3: the direct resolution on an approved opportunity is now part of the general check
    // (RV2); the same fault, a resolution of a challenge against an approved opportunity not routed
    // to the human supervisor.
    find: '  if (act.type === "resolveChallenge" && challengeProtectsApproved(before, cfg, act.challenge))\n    return [...new Set([...lost, `challenge:${act.challenge}`])].sort();',
    replace: "",
    tests: GOV,
  },
  {
    id: "N13-reassign-while-suspended",
    category: "review 2: governance",
    file: M,
    find: '      if (suspended(state, cfg, from) || suspended(state, cfg, act.to)) return "suspended";',
    replace: "",
    tests: GOV,
  },
  {
    id: "N14-challenges-not-contributions",
    category: "review 2: governance",
    file: M,
    find: "  for (const c of sortedValues(state.challenges))\n    if (canonicalOpportunity(state, c.opportunity) === opp) out.push(c.raisedBy);\n  return out;",
    replace: "  return out;",
    tests: GOV,
  },
  {
    id: "N15-expired-approval-actionable",
    category: "review 2: governance",
    file: M,
    find: '  if (ap.validUntil !== null && state.now > ap.validUntil) blocks.push("validity-ended");',
    replace: "",
    tests: GOV,
  },
  {
    id: "N16-support-not-required",
    category: "review 2: governance",
    file: M,
    find: "    if (!supported) blocks.push(`unsupported:${dim}`);",
    replace: "    void supported;",
    tests: GOV,
  },
  {
    id: "N17-od05-ignored",
    category: "review 2: governance",
    file: M,
    find: '          cfg.policy.od05 === "b-within-limits" &&\n          has(state, a, "approve-investigation") &&',
    replace: '          has(state, a, "approve-investigation") &&',
    tests: GOV,
  },
  {
    id: "N18-od31-ignored",
    category: "review 2: governance",
    file: M,
    find: '    cfg.policy.od31 === "b-reviewer" &&\n    has(state, actor, "review") &&',
    replace: '    has(state, actor, "review") &&',
    tests: GOV,
  },
  {
    id: "N19-no-conflicts-raised",
    category: "review 2: governance",
    file: M,
    find: "  raiseConflicts(s, cfg);",
    replace: "  void raiseConflicts;",
    tests: GOV,
  },
  {
    id: "N20-od32-never-second-party",
    category: "review 2: governance",
    file: M,
    find: '        return propose(state, act, removed, "od32");',
    replace: "        void 0;",
    tests: GOV,
  },
  {
    id: "N21-confirmer-needs-no-permission",
    category: "review 2: governance",
    file: M,
    find: '      if (needed !== null && !has(state, a, needed)) return "not-permitted";',
    replace: "      void needed;",
    tests: GOV,
  },
  {
    id: "N22-party-resolves-challenge",
    category: "review 2: governance",
    file: M,
    // Round 3: the party check of a resolution now covers the challenge's lineage; the same fault,
    // a party resolving a challenge about its own opportunity.
    find: '        subjectsFor(state, cfg, canonicalOpportunity(state, c.opportunity)).some((o) =>\n          isParty(state, cfg, a, o),\n        )\n      )\n        return "separation-of-duties";\n      const refusedItem',
    replace:
      '        false\n      )\n        return "separation-of-duties";\n      const refusedItem',
    tests: GOV,
  },
];
