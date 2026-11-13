// A throwaway PostgreSQL 16 server for the concurrency tests: a fresh cluster in a temporary
// directory, trust authentication on 127.0.0.1 only, removed when the tests end. It follows the
// repository's own test harness (packages/testing), copied rather than imported so that this model
// depends on nothing in the workspace.

import { execFileSync, spawnSync } from "node:child_process";
import { chownSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import pg from "pg";

export interface Server {
  url: string;
  version: string;
  stop: () => void;
}

function binDir(): string {
  const configured = process.env["POSTGRES_BIN_DIR"];
  if (configured !== undefined && configured.trim() !== "") return configured;
  return execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim();
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const a = s.address();
      const port = typeof a === "object" && a !== null ? a.port : 0;
      s.close(() => resolve(port));
    });
  });
}

export async function startServer(): Promise<Server> {
  const bin = binDir();
  if (!existsSync(join(bin, "initdb")))
    throw new Error(
      "PostgreSQL 16 server binaries are needed (pg_config on PATH, or POSTGRES_BIN_DIR)",
    );
  const asPostgres = process.getuid?.() === 0;
  const run = (command: string, args: string[]): void => {
    const exe = join(bin, command);
    const r = asPostgres
      ? spawnSync("runuser", ["-u", "postgres", "--", exe, ...args], { encoding: "utf8" })
      : spawnSync(exe, args, { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`${command} failed with exit ${String(r.status)}`);
  };
  const dir = mkdtempSync(join(tmpdir(), "p0-013-model-pg-"));
  if (asPostgres) {
    chownSync(
      dir,
      Number(execFileSync("id", ["-u", "postgres"], { encoding: "utf8" })),
      Number(execFileSync("id", ["-g", "postgres"], { encoding: "utf8" })),
    );
  }
  const data = join(dir, "data");
  const port = await freePort();
  const stop = (): void => {
    try {
      run("pg_ctl", ["--pgdata", data, "--mode", "immediate", "--wait", "--silent", "stop"]);
    } catch {
      // never started
    }
    rmSync(dir, { recursive: true, force: true });
  };
  try {
    run("initdb", [
      "--pgdata",
      data,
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
    const options = [
      "-c listen_addresses=127.0.0.1",
      `-c port=${String(port)}`,
      `-c unix_socket_directories=${dir}`,
      "-c fsync=off",
      "-c synchronous_commit=off",
      "-c full_page_writes=off",
      // Commit timestamps give the order in which transactions committed, which the history checks use.
      "-c track_commit_timestamp=on",
      "-c deadlock_timeout=200ms",
      "-c max_connections=120",
    ].join(" ");
    run("pg_ctl", [
      "--pgdata",
      data,
      "--log",
      join(dir, "server.log"),
      "--options",
      options,
      "--wait",
      "--timeout",
      "60",
      "--silent",
      "start",
    ]);
  } catch (e) {
    stop();
    throw e;
  }
  const url = `postgres://postgres@127.0.0.1:${String(port)}/postgres`;
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const { rows } = await c.query<{ n: string; v: string }>(
    "select current_setting('server_version_num') as n, current_setting('server_version') as v",
  );
  await c.end();
  const row = rows[0];
  if (row === undefined || Number(row.n) < 160000) {
    stop();
    throw new Error("PostgreSQL 16 or newer is needed");
  }
  return { url, version: row.v, stop };
}

/** A fresh database for one test, so that tests share nothing. */
export async function freshDatabase(server: Server, name: string): Promise<string> {
  const c = new pg.Client({ connectionString: server.url });
  await c.connect();
  await c.query(`drop database if exists ${name}`);
  await c.query(`create database ${name}`);
  await c.end();
  return server.url.replace(/\/postgres$/, `/${name}`);
}
