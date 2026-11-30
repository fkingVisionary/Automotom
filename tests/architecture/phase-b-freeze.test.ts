import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

// M5 Phase B's scoring baseline (V18, V19): the code at 895d782 (tag
// m5-phase-b-baseline) counts and scores the ten forward predictions of
// mandate eae-procurement-competition-v1, registered on 2026-11-29. Three
// layers keep that behaviour fixed while other work goes on:
//
// 1. This test: every file that exists only for procurement hypothesis
//    research (v1) and that Phase B's run executes, and the committed
//    registration and anchor, are byte for byte as at the baseline.
// 2. The database's own v1 functions and triggers, as migrations 0019 and
//    0020 define them, with every trigger on the tables it writes through and
//    every function they reach (modules/hypotheses/src/protected.ts, tested by
//    modules/hypotheses/src/phase-b-freeze.integration.test.ts, and checked
//    on the live ledger by `pnpm mandate forward-preflight`).
// 3. Behaviour: golden results of the forward count, score and scoring
//    document on fixed inputs (modules/research/src/engine/phase-b-baseline.test.ts,
//    modules/hypotheses/src/phase-b-baseline.test.ts), the package's exports of
//    the engine identical to its frozen definitions
//    (modules/research/src/engine/phase-b-exports.test.ts), and a mandate
//    registered as Phase A's was, run through forward scoring under the
//    current shared code, its outcomes pinned
//    (modules/mandates/src/hypotheses.integration.test.ts).
//
// Shared TypeScript code (contracts' unions, the gateway, the workers' and
// the steward's dispatch) is not frozen file by file: it may evolve, and
// layer 3 shows that Phase B's behaviour does not. The shared database
// functions and triggers on Phase B's path are in layer 2. A change to a
// file below is an owner decision. If M6 needs one of them to change, the
// Phase B implementation is first kept behind a frozen copy that layer 3
// tests, and only then does the shared file move.

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));

// The baseline: 895d782526d9d9af186b9c5d83095e9a41764e72.

const FROZEN: Readonly<Record<string, string>> = {
  // The TED adapter and the projection of its responses into lot rows.
  "adapters/research-sources/src/ted.ts":
    "aef04bc7eea6ed2d50d34990528bd44bafc1c68284c0537ae0eb408a1f796309",
  "modules/research/src/engine/procurement.ts":
    "31b244c6304e889883a5e604f66e438ec2d15ca89e39394a1a3bdc0d5eab9aff",
  // The engine's procurement tests, statistics, generators and their helpers.
  "modules/research/src/engine/hypothesis-tests.ts":
    "1b28f336d2d90384e9c8c3c84df9d139d3b9c0bdc2bffc0e25d46787b788eb15",
  "modules/research/src/engine/hypothesis-statistics.ts":
    "4ae65eb9f94ce8ff42aea668e7a6a39718152e2dc86c131f5f49085f2cdfe277",
  "modules/research/src/engine/hypothesis-generators.ts":
    "95de64bcfd92363264c5b6081cc6080e3f0ae1c291f71abf6ddb3529603e5960",
  "modules/research/src/engine/hypothesis-dossier.ts":
    "bee53b3877d4faca2c70bdde8d8e56b4a50783e4a73e8f599a64ec8220e6d353",
  "modules/research/src/engine/normal.ts":
    "efc384684e3c969142d3319339039c8675057315a7b781b85f92380abc29543f",
  "modules/research/src/engine/random.ts":
    "12a9564231da12fa535ca28712a4bd06d57202c87a7f43d4062b40bd09cbe01d",
  // The workers' units of the three procurement methodologies.
  "modules/experiments/src/hypothesis.ts":
    "206bc88b42e2632095d0045cab2c3a826eb89195b53f0a39284cd9eb2625803f",
  "modules/experiments/src/generate.ts":
    "709076b22455fd24618a8af001972f76db998943e7176d4d94e1bcf099278b3a",
  // The v1 lifecycle: the steward's stages, the evaluation login's decisions and documents.
  "modules/hypotheses/src/decisions.ts":
    "5f3f96698e8ee9c893f3ca9587fcfd4fad588b16f3ed00f60c3317e916be952b",
  "modules/hypotheses/src/documents.ts":
    "a3a67fc920f6ca2f906d105aa729d8bf7b9633dd5dd86cb7991b2ca79d156e44",
  "modules/hypotheses/src/evaluator.ts":
    "820e1a1bdf68e7e0ab34d67e641cb1e6550b6e751bc1df4a529ca2363b5fe281",
  "modules/hypotheses/src/held.ts":
    "2792c4324bc590144660a19958eec3c65cb3032d150670ba74a8f8f1bedb9891",
  "modules/hypotheses/src/registry.ts":
    "50f32fa0f7b786c17e07e22d7e0a178a6eed995b53da43cf3ac00c2575656fd6",
  "modules/hypotheses/src/steward.ts":
    "df5f09eee3a8561da592b00351e6306ec715cdc22e808943a62580f795eed277",
  // The v1 contracts: the mandate, claims, results, registrations and documents.
  "packages/contracts/src/hypotheses.ts":
    "376df69cf46f6804127cf49e3b3a666698642a083a178258c0a6cee78b6c99ec",
  "packages/contracts/src/procurement.ts":
    "660b74b53c1bee4cb7d388c14266fd230102a31912d3fc4cd9a48c759ebbf366",
  // The migrations that define v1 in the database (never edited once applied).
  "packages/database/migrations/0019_hypothesis_integrity.sql":
    "2810e313a05ac8cbb60fbe990fd7367f64d24c4aae5e517a7f6c2c311a45d39b",
  "packages/database/migrations/0020_forward_registration_rules.sql":
    "84e1233d92c62898621f27b4bbd4899a7fb5aaed30739f5f19e5ae68a01bde13",
  // The baseline's own record: the database's fingerprints and the expected results.
  "modules/hypotheses/src/protected.ts":
    "4ff498760a34bfedfded3b3f9dd2f01de621561e8b6e3453e514f13a58eaf03d",
  "modules/hypotheses/src/phase-b-baseline.test.ts":
    "89f2dce3e9c722bad29ac0895a9fc67b925842f43188af2302981ccc39458e64",
  "modules/research/src/engine/phase-b-baseline.test.ts":
    "0bccd27b318b92a56c1cd7a8bda47b8626f10fccf6a7d5e03bcae9dfb3270d20",
  "modules/research/src/engine/phase-b-exports.test.ts":
    "a3600a94d47bae1897acf0e81e1c853f656fc33adf779caecc473cca75146341",
  "modules/research/src/engine/testing/phase-b-baseline.golden.json":
    "68ec16749b6fb3fc1bc7cd5a5b6d5dc4c276a4b5c7730c1f7b80b03e309f099e",
  // The committed registration and the evidence anchor of its day.
  "research/m5/forward-registration.json":
    "c594b1615857fd776ada95445a6bc2dc3f9de80ef0426d94f0e6260901fda059",
  "research/evidence-anchors/479396f7-aa44-44bd-919e-2872b24d2e52/2026-11-29.json":
    "a3a55f7bf195a07805ec8852513936d2045a3a711ea3420a4a9f22315cf01445",
};

const sha256 = (path: string): string =>
  createHash("sha256")
    .update(readFileSync(join(repoRoot, path)))
    .digest("hex");

describe("M5 Phase B's scoring baseline", () => {
  it("keeps every procurement v1 file on the scoring path, the baseline's record, the registration and its anchor as at 895d782", () => {
    const changed = Object.entries(FROZEN)
      .filter(([path, hash]) => sha256(path) !== hash)
      .map(([path]) => path);
    expect(changed).toEqual([]);
  });

  it("keeps the committed registration consistent with its own document hash", () => {
    const registration = JSON.parse(
      readFileSync(join(repoRoot, "research/m5/forward-registration.json"), "utf8"),
    ) as { documentHash: string; document: { registrations: unknown[] } };
    expect(registration.documentHash).toBe(
      "d133d91028032b33afa6dbb18218202882f3536a07075e55d46a64a3c7b0e502",
    );
    expect(registration.document.registrations).toHaveLength(10);
  });
});
