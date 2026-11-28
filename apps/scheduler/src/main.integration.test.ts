import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { createTestDatabase, type RuntimeLogin, type TestDatabase } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// The scheduler's real entry point (src/main.ts, through tsx) as a separate
// process against real PostgreSQL: it refuses to start in production as the
// tables' owner, anchors once with SCHEDULER_ONCE, and stops cleanly on a
// signal while it waits for the next day.

const appDirectory = fileURLToPath(new URL("..", import.meta.url));

let testDatabase: TestDatabase;
let admin: Database;
let login: RuntimeLogin;
let root: string;

function run(env: Record<string, string>, stopAfterMs?: number) {
  const child = spawn(
    process.execPath,
    ["--conditions=@ecosystem/source", "--import", "tsx", "src/main.ts"],
    { cwd: appDirectory, env, stdio: ["ignore", "pipe", "pipe"] },
  );
  let stdout = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    stdout += chunk;
  });
  if (stopAfterMs !== undefined) {
    const poll = setInterval(() => {
      if (
        stdout.includes('"msg":"scheduler started"') &&
        /evidence anchor|anchoring failed/.test(stdout)
      ) {
        clearInterval(poll);
        setTimeout(() => child.kill("SIGTERM"), stopAfterMs);
      }
    }, 50);
    child.on("exit", () => {
      clearInterval(poll);
    });
  }
  return new Promise<{ code: number | null; messages: string[] }>((resolve) => {
    child.on("exit", (code) => {
      resolve({
        code,
        messages: stdout
          .split("\n")
          .filter((line) => line.trim() !== "")
          .map((line) => String((JSON.parse(line) as { msg?: unknown }).msg)),
      });
    });
  });
}

const env = (overrides: Record<string, string> = {}) => ({
  NODE_ENV: "production",
  LOG_LEVEL: "info",
  DATABASE_URL: login.url.reveal(),
  SCHEDULER_ANCHOR_ROOT: root,
  SCHEDULER_ONCE: "true",
  ...overrides,
});

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  admin = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-admin-test" });
  await runMigrations(admin);
  await admin.$client.query("select public.append_evidence('test-record', null, null, '{}')");
  login = await testDatabase.runtimeLogin("api");
  root = mkdtempSync(join(tmpdir(), "ecosystem-scheduler-main-"));
});

afterAll(async () => {
  rmSync(root, { recursive: true, force: true });
  await closeDatabase(admin);
  await testDatabase.drop();
});

describe("the scheduler process", () => {
  it("refuses to start in production as the tables' owner, writing nothing", async () => {
    const refused = await run(env({ DATABASE_URL: testDatabase.url.reveal() }));
    expect(refused.code).toBe(1);
    expect(refused.messages).toContain(
      "refusing to start: in production a runtime process connects as a login of its runtime role",
    );
    expect(readdirSync(root)).toEqual([]);
  });

  it("anchors once and exits 0, then finds the anchor there", async () => {
    const first = await run(env());
    expect(first.code).toBe(0);
    expect(first.messages).toContain("evidence anchor written: commit it");
    const again = await run(env());
    expect(again.code).toBe(0);
    expect(again.messages).toContain("today's evidence anchor exists");
  });

  it("stops cleanly on SIGTERM while it waits for the next day", async () => {
    const daemon = await run(env({ SCHEDULER_ONCE: "false" }), 200);
    expect(daemon.code).toBe(0);
    expect(daemon.messages).toEqual(
      expect.arrayContaining(["scheduler started", "stopping", "scheduler stopped"]),
    );
  });

  it("logs a failed day and keeps running until it is stopped", async () => {
    // An anchor file that is not even JSON: the day's check throws.
    const [row] = (await admin.$client.query<{ id: string }>("select id from research_ledger"))
      .rows;
    const broken = mkdtempSync(join(tmpdir(), "ecosystem-scheduler-broken-"));
    try {
      const directory = join(broken, `research/evidence-anchors/${String(row?.id)}`);
      mkdirSync(directory, { recursive: true });
      writeFileSync(join(directory, "2026-01-01.json"), "not json");
      const daemon = await run(
        env({ SCHEDULER_ONCE: "false", SCHEDULER_ANCHOR_ROOT: broken }),
        200,
      );
      expect(daemon.code).toBe(0);
      expect(daemon.messages).toEqual(
        expect.arrayContaining([
          "scheduler started",
          "the day's anchoring failed",
          "stopping",
          "scheduler stopped",
        ]),
      );
      expect(daemon.messages).not.toContain("scheduler failed");
    } finally {
      rmSync(broken, { recursive: true, force: true });
    }
  });
});
