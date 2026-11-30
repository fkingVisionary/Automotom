import { describe, expect, it } from "vitest";

import * as research from "../index.js";

import * as generators from "./hypothesis-generators.js";
import * as statistics from "./hypothesis-statistics.js";
import * as tests from "./hypothesis-tests.js";
import * as literature from "./literature.js";
import * as procurement from "./procurement.js";

// M5 Phase B's scoring path through the package's index (V19; layer 3 of
// tests/architecture/phase-b-freeze.test.ts): the frozen files import these
// names from "@ecosystem/research", whose index is not frozen. Each must be
// the frozen engine file's own definition, so that no re-export can put
// another function or value on the path while the frozen files and the
// golden tests, which import the engine directly, stay as they are.

const SAME: readonly [string, unknown, unknown][] = [
  // modules/experiments/src/hypothesis.ts
  ["challenge", research.challenge, tests.challenge],
  ["forwardCount", research.forwardCount, tests.forwardCount],
  ["forwardScore", research.forwardScore, tests.forwardScore],
  ["placeboCopy", research.placeboCopy, tests.placeboCopy],
  ["powerCheck", research.powerCheck, tests.powerCheck],
  ["screenOrConfirm", research.screenOrConfirm, tests.screenOrConfirm],
  ["lotRowsFromSearchPages", research.lotRowsFromSearchPages, procurement.lotRowsFromSearchPages],
  ["packageDate", research.packageDate, procurement.packageDate],
  ["packageNotices", research.packageNotices, procurement.packageNotices],
  ["packageRequest", research.packageRequest, procurement.packageRequest],
  ["reportedNotices", research.reportedNotices, procurement.reportedNotices],
  ["searchPages", research.searchPages, procurement.searchPages],
  ["tedSearchRequest", research.tedSearchRequest, procurement.searchRequest],
  ["ResearchError", research.ResearchError, literature.ResearchError],
  // modules/experiments/src/generate.ts
  ["literatureGenerate", research.literatureGenerate, generators.literatureGenerate],
  ["modelGenerate", research.modelGenerate, generators.modelGenerate],
  ["refinementProposals", research.refinementProposals, generators.refinementProposals],
  ["scannerProposals", research.scannerProposals, generators.scannerProposals],
  ["calendar", research.calendar, tests.calendar],
  ["SHRINKAGE_LOTS", research.SHRINKAGE_LOTS, tests.SHRINKAGE_LOTS],
  // modules/hypotheses/src/documents.ts and steward.ts
  ["benjaminiHochberg", research.benjaminiHochberg, statistics.benjaminiHochberg],
  ["holm", research.holm, statistics.holm],
  [
    "HYPOTHESIS_ENGINE_VERSION",
    research.HYPOTHESIS_ENGINE_VERSION,
    tests.HYPOTHESIS_ENGINE_VERSION,
  ],
];

describe("M5 Phase B's engine, as the frozen files import it", () => {
  it.each(SAME)("exports %s as the frozen engine defines it", (_name, exported, defined) => {
    expect(defined).toBeDefined();
    expect(exported).toBe(defined);
  });

  it("keeps the engine's version and constants as at the baseline", () => {
    expect(research.HYPOTHESIS_ENGINE_VERSION).toBe("eae-hypothesis-1");
    expect(research.SHRINKAGE_LOTS).toBe(50);
  });
});
