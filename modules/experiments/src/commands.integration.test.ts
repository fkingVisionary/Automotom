import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { createLogger } from "@ecosystem/logging";
import { PLATFORM_ENGINE_VERSION } from "@ecosystem/research";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ledgerCommand, sampleBySeed } from "./commands.js";
import { runWorker } from "./worker.js";

// The ledger's operator commands against real PostgreSQL, in a scratch
// repository root (the ordinary tier reads no registered file).

let testDatabase: TestDatabase;
let admin: Database;
let root: string;
const logger = createLogger({ level: "silent", service: "ecosystem-ledger-test" });

async function ledger(args: string[], now = new Date("2026-11-28T09:00:00Z")) {
  let stdout = "";
  let stderr = "";
  let failed: unknown;
  try {
    await ledgerCommand({
      args,
      cwd: root,
      env: { NODE_ENV: "test", DATABASE_URL: testDatabase.url.reveal() },
      stdout: { write: (text: string) => (stdout += text) },
      stderr: { write: (text: string) => (stderr += text) },
      now: () => now,
    });
  } catch (error) {
    failed = error;
  }
  return {
    stdout,
    stderr,
    failed,
    output: stdout === "" ? undefined : (JSON.parse(stdout) as Record<string, unknown>),
  };
}

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  admin = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-admin-test" });
  await runMigrations(admin);
  root = mkdtempSync(join(tmpdir(), "ecosystem-ledger-"));
});

afterAll(async () => {
  rmSync(root, { recursive: true, force: true });
  await closeDatabase(admin);
  await testDatabase.drop();
});

describe("the ledger commands", () => {
  it("create an experiment from a specification file, queue it by hash, sample verifications and report", async () => {
    writeFileSync(
      join(root, "spec.json"),
      JSON.stringify({
        methodology: "r1-cohort-v1",
        engineVersion: PLATFORM_ENGINE_VERSION,
        purpose: "engineering",
        seedNamespace: "test/commands/cohort",
        runs: 4,
        population: { source: "drawn", size: 10, prevalence: 0.3, sharpeDistribution: "uniform" },
        evaluation: { procedure: "r1-summary-v1" },
      }),
    );
    const created = await ledger([
      "create-experiment",
      "--file",
      "spec.json",
      "--slug",
      "command-cohort",
      "--name",
      "Command cohort",
    ]);
    expect(created.failed).toBeUndefined();
    const { experimentId, specificationHash, units } = created.output as {
      experimentId: string;
      specificationHash: string;
      units: number;
    };
    expect(units).toBe(5);
    expect(
      (
        await ledger([
          "execute",
          "--experiment",
          experimentId,
          "--specification-hash",
          "f".repeat(64),
        ])
      ).failed,
    ).toBeDefined();
    expect(
      (
        await ledger([
          "execute",
          "--experiment",
          experimentId,
          "--specification-hash",
          specificationHash,
        ])
      ).output,
    ).toEqual({
      experimentId,
      jobs: 5,
    });
    await runWorker(admin, {
      worker: "command-test",
      leaseSeconds: 600,
      maxAttempts: 3,
      logger,
      untilIdle: true,
    });

    const sampled = await ledger([
      "verify-sample",
      "--experiment",
      experimentId,
      "--count",
      "2",
      "--sample-seed",
      "test",
    ]);
    expect(sampled.output).toMatchObject({ requested: 3 });
    expect((sampled.output as { units: number[] }).units).toContain(4);
    expect(
      // One login here: its verifications are its own, which no evaluation counts.
      await runWorker(admin, {
        worker: "verifier",
        leaseSeconds: 600,
        maxAttempts: 3,
        logger,
        untilIdle: true,
        verifyOwnAttempts: true,
      }),
    ).toMatchObject({
      matched: 3,
      mismatched: 0,
    });

    const report = await ledger([
      "report",
      "--experiment",
      experimentId,
      "--out",
      "out/report.json",
    ]);
    expect(report.output).toMatchObject({
      progress: { completed: 5 },
      attempts: { "counted:completed": 5, "verification:completed:matched": 3 },
    });
    const written = JSON.parse(readFileSync(join(root, "out/report.json"), "utf8")) as {
      evaluation: { result: { runs: number } };
    };
    expect(written.evaluation.result.runs).toBe(4);
    // A result file is never overwritten.
    expect(
      (await ledger(["report", "--experiment", experimentId, "--out", "out/report.json"])).failed,
    ).toBeDefined();
  });

  it("write one evidence anchor a day, never replaced, and check every committed anchor", async () => {
    const anchored = await ledger(["anchor"]);
    expect(anchored.failed).toBeUndefined();
    const written = String(anchored.output?.["written"]);
    expect(written).toMatch(/^research\/evidence-anchors\/[0-9a-f-]{36}\/2026-11-28\.json$/);
    expect((await ledger(["anchor"])).failed).toBeDefined();
    expect((await ledger(["anchor"], new Date("2026-11-29T09:00:00Z"))).failed).toBeUndefined();
    const directory = join(root, written, "..");
    expect(readdirSync(directory).sort()).toEqual(["2026-11-28.json", "2026-11-29.json"]);

    const verified = await ledger(["verify-evidence"]);
    expect(verified.failed).toBeUndefined();
    expect(verified.output).toMatchObject({
      chain: { intact: true },
      anchors: [
        { date: "2026-11-28", status: "consistent" },
        { date: "2026-11-29", status: "consistent" },
      ],
    });

    // An anchor that git holds but the database contradicts fails the check.
    const path = join(root, written);
    const anchor = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    writeFileSync(path, JSON.stringify({ ...anchor, headHash: "0".repeat(64) }));
    const contradicted = await ledger(["verify-evidence"]);
    expect(contradicted.failed).toBeDefined();
    expect(contradicted.output).toMatchObject({
      anchors: [{ status: "contradicted" }, { status: "consistent" }],
    });
  });

  it("refuse the historical import when the registered files are not there", async () => {
    expect((await ledger(["import-history"])).failed).toBeDefined();
    const [count] = (
      await admin.$client.query<{ n: number }>(
        "select count(*)::int as n from experiments where origin = 'imported'",
      )
    ).rows;
    expect(count?.n).toBe(0);
  });

  it("refuse an unknown command or option", async () => {
    expect((await ledger(["forge"])).failed).toBeDefined();
    expect((await ledger(["anchor", "--force", "yes"])).failed).toBeDefined();
    expect((await ledger([])).failed).toBeDefined();
  });
});

describe("sampleBySeed", () => {
  it("is a deterministic sample of distinct items that depends on the seed", () => {
    const items = Array.from({ length: 50 }, (_, i) => ({ id: `item-${String(i)}` }));
    const first = sampleBySeed(items, 10, "a");
    expect(sampleBySeed(items, 10, "a")).toEqual(first);
    expect(new Set(first.map((item) => item.id)).size).toBe(10);
    expect(sampleBySeed(items, 10, "b")).not.toEqual(first);
    expect(sampleBySeed(items, 99, "a")).toHaveLength(50);
  });
});
