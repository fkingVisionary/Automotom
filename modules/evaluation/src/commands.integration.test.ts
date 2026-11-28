import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { evaluationCommand } from "./commands.js";
import { ruleHash } from "./rule.js";
import { SMALL_RULE } from "./testing/rules.js";

// The evaluation service's operator commands against real PostgreSQL, in a
// scratch repository root: a rule's hash, its registration under that hash
// (as the owner), and the refusal to evaluate in production as anything but
// an evaluation login.

let testDatabase: TestDatabase;
let admin: Database;
let root: string;

async function evaluation(args: string[], url = testDatabase.url.reveal(), nodeEnv = "test") {
  let stdout = "";
  let failed: unknown;
  try {
    await evaluationCommand({
      args,
      cwd: root,
      env: { NODE_ENV: nodeEnv, DATABASE_URL: url },
      stdout: { write: (text: string) => (stdout += text) },
      stderr: { write: () => undefined },
    });
  } catch (error) {
    failed = error;
  }
  return {
    failed,
    output: stdout === "" ? undefined : (JSON.parse(stdout) as Record<string, unknown>),
  };
}

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  admin = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-admin-test" });
  await runMigrations(admin);
  root = mkdtempSync(join(tmpdir(), "ecosystem-evaluation-"));
  writeFileSync(join(root, "rule.json"), JSON.stringify(SMALL_RULE, null, 2));
});

afterAll(async () => {
  rmSync(root, { recursive: true, force: true });
  await closeDatabase(admin);
  await testDatabase.drop();
});

describe("the evaluation commands", () => {
  it("print a rule's hash, and register it only under that hash", async () => {
    const hashed = await evaluation(["rule-hash", "--file", "rule.json"]);
    expect(hashed.output).toEqual({ name: SMALL_RULE.name, contentHash: ruleHash(SMALL_RULE) });
    const wrong = await evaluation([
      "register-rule",
      "--file",
      "rule.json",
      "--sha256",
      "0".repeat(64),
    ]);
    expect(wrong.failed).toBeInstanceOf(Error);
    const registered = await evaluation([
      "register-rule",
      "--file",
      "rule.json",
      "--sha256",
      ruleHash(SMALL_RULE),
    ]);
    expect(registered.output).toMatchObject({
      name: SMALL_RULE.name,
      contentHash: ruleHash(SMALL_RULE),
    });
    // A worker's login cannot register a rule.
    const worker = await testDatabase.runtimeLogin("worker");
    const refused = await evaluation(
      ["register-rule", "--file", "rule.json", "--sha256", ruleHash(SMALL_RULE)],
      worker.url.reveal(),
    );
    expect(refused.failed).toBeInstanceOf(Error);
  });

  it("refuse to evaluate in production as anything but an evaluation login, recording nothing", async () => {
    for (const url of [
      testDatabase.url.reveal(),
      (await testDatabase.runtimeLogin("api")).url.reveal(),
    ]) {
      const refused = await evaluation(
        [
          "evaluate",
          "--agent",
          "00000000-0000-4000-8000-000000000000",
          "--rule",
          ruleHash(SMALL_RULE),
        ],
        url,
        "production",
      );
      expect((refused.failed as Error).message).toMatch(/only by an evaluation login/);
    }
    const [count] = (
      await admin.$client.query<{ n: number }>("select count(*)::int as n from evaluations")
    ).rows;
    expect(count?.n).toBe(0);
  });

  it("re-verify every evaluation, and answer usage for anything else", async () => {
    expect((await evaluation(["verify-evaluations"])).output).toEqual({
      evaluations: 0,
      reproduced: 0,
      problems: [],
    });
    expect(((await evaluation(["promote"])).failed as Error).message).toMatch(/^Usage/);
    expect(((await evaluation([])).failed as Error).message).toMatch(/^Usage/);
  });
});
