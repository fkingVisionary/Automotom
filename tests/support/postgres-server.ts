import { execFileSync, spawnSync } from "node:child_process";
import { chownSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import pg from "pg";
import type { TestProject } from "vitest/node";

/**
 * Vitest global setup for database integration tests: provides a real
 * PostgreSQL 16+ server and never a mock.
 *
 * - With TEST_DATABASE_URL set, that server is used (for example a CI service
 *   container). The URL must name a maintenance database such as `postgres`,
 *   for a role that may create databases. Tests create and drop their own.
 * - Otherwise a throwaway cluster is started from the local PostgreSQL server
 *   binaries (POSTGRES_BIN_DIR, or the directory `pg_config --bindir`
 *   reports), listening on 127.0.0.1 only, and deleted afterwards. PostgreSQL
 *   refuses to run as root, so when the tests run as root the server runs as
 *   the `postgres` system user.
 *
 * Without either, the run fails: database tests are never silently skipped.
 */

const MINIMUM_SERVER_VERSION_NUM = 160000;

/** Keep in sync with the ProvidedContext declaration in packages/database/src/testing/database.ts. */
interface PostgresServer {
  readonly adminUrl: string;
  readonly serverVersion: string;
  readonly source: "TEST_DATABASE_URL" | "ephemeral cluster";
}

declare module "vitest" {
  export interface ProvidedContext {
    postgres: PostgresServer;
  }
}

const UNAVAILABLE = [
  "Database integration tests need a PostgreSQL 16+ server. Either:",
  "  - install the PostgreSQL 16 server binaries (pg_config on PATH, or POSTGRES_BIN_DIR pointing at the directory containing initdb), or",
  "  - set TEST_DATABASE_URL=postgres://USER:PASSWORD@HOST:PORT/postgres for a role that may create databases.",
].join("\n");

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const external = process.env["TEST_DATABASE_URL"];
  const server =
    external !== undefined && external.trim() !== ""
      ? { adminUrl: external, source: "TEST_DATABASE_URL" as const, stop: () => Promise.resolve() }
      : await startEphemeralCluster();

  try {
    const serverVersion = await verifyServer(server.adminUrl);
    project.provide("postgres", {
      adminUrl: server.adminUrl,
      serverVersion,
      source: server.source,
    });
  } catch (error) {
    await server.stop();
    throw error;
  }
  return server.stop;
}

async function verifyServer(adminUrl: string): Promise<string> {
  const client = new pg.Client({ connectionString: adminUrl, connectionTimeoutMillis: 10_000 });
  try {
    await client.connect();
    const { rows } = await client.query<{ version_num: string; version: string }>(
      "select current_setting('server_version_num') as version_num, current_setting('server_version') as version",
    );
    const row = rows[0];
    if (row === undefined || Number(row.version_num) < MINIMUM_SERVER_VERSION_NUM) {
      throw new Error(
        `Database integration tests need PostgreSQL 16 or newer; the server reports ${row?.version ?? "an unknown version"}.`,
      );
    }
    return row.version;
  } finally {
    await client.end().catch(() => undefined);
  }
}

function postgresBinDir(): string | undefined {
  const configured = process.env["POSTGRES_BIN_DIR"];
  if (configured !== undefined && configured.trim() !== "") {
    return configured;
  }
  try {
    return execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim();
  } catch {
    return undefined;
  }
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => {
        if (typeof address === "object" && address !== null) {
          resolve(address.port);
        } else {
          reject(new Error("Could not find a free TCP port for PostgreSQL."));
        }
      });
    });
  });
}

async function startEphemeralCluster(): Promise<{
  adminUrl: string;
  source: "ephemeral cluster";
  stop: () => Promise<void>;
}> {
  const binDir = postgresBinDir();
  if (binDir === undefined || !existsSync(join(binDir, "initdb"))) {
    throw new Error(UNAVAILABLE);
  }

  const runAsPostgres = process.getuid?.() === 0;
  const run = (command: string, args: readonly string[]): void => {
    const executable = join(binDir, command);
    const result = runAsPostgres
      ? spawnSync("runuser", ["-u", "postgres", "--", executable, ...args], { encoding: "utf8" })
      : spawnSync(executable, args, { encoding: "utf8" });
    if (result.status !== 0) {
      throw new Error(`${command} failed (exit ${String(result.status)}): ${result.stderr}`);
    }
  };

  const directory = mkdtempSync(join(tmpdir(), "ecosystem-pg-"));
  if (runAsPostgres) {
    const uid = Number(execFileSync("id", ["-u", "postgres"], { encoding: "utf8" }));
    const gid = Number(execFileSync("id", ["-g", "postgres"], { encoding: "utf8" }));
    chownSync(directory, uid, gid);
  }
  const dataDirectory = join(directory, "data");
  const port = await freePort();

  const stop = (): Promise<void> => {
    try {
      run("pg_ctl", ["--pgdata", dataDirectory, "--mode", "fast", "--wait", "--silent", "stop"]);
    } catch {
      // The server may never have started; removing the directory is enough.
    }
    rmSync(directory, { recursive: true, force: true });
    return Promise.resolve();
  };

  try {
    run("initdb", [
      "--pgdata",
      dataDirectory,
      "--username",
      "postgres",
      "--auth",
      "trust",
      "--encoding",
      "UTF8",
      "--locale",
      "C.UTF-8",
      "--no-instructions",
    ]);
    // Durability settings are relaxed because the cluster is thrown away;
    // query semantics are those of a normal PostgreSQL server.
    const serverOptions = [
      "-c listen_addresses=127.0.0.1",
      `-c port=${String(port)}`,
      `-c unix_socket_directories=${directory}`,
      "-c fsync=off",
      "-c synchronous_commit=off",
      "-c full_page_writes=off",
    ].join(" ");
    run("pg_ctl", [
      "--pgdata",
      dataDirectory,
      "--log",
      join(directory, "server.log"),
      "--options",
      serverOptions,
      "--wait",
      "--timeout",
      "60",
      "--silent",
      "start",
    ]);
  } catch (error) {
    await stop();
    throw error;
  }

  return {
    adminUrl: `postgres://postgres@127.0.0.1:${String(port)}/postgres`,
    source: "ephemeral cluster",
    stop,
  };
}
