import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const dir = mkdtempSync(join(tmpdir(), "eae-test-"));
try {
  const sql = join(dir, "test.sqlite");
  const db = new DatabaseSync(sql);
  db.exec(
    "CREATE TABLE btc_usd(observed INTEGER PRIMARY KEY,bid REAL,ask REAL); CREATE TABLE polls(observed_ms INTEGER); CREATE TABLE failures(at_ms INTEGER,feed TEXT)",
  );
  const t = Date.now() - 1200000;
  const tick = (offset, bid, ask) =>
    db.prepare("INSERT INTO btc_usd VALUES(?,?,?)").run(t + offset, bid, ask);
  const step = (ms) =>
    execFileSync(process.execPath, [
      "--import",
      "data:text/javascript,Date.now%3D()%3D%3E" + (t + ms),
      fileURLToPath(new URL("agents.mjs", import.meta.url)),
      sql,
    ]);
  tick(-120000, 98, 100);
  tick(0, 99, 101);
  step(0);
  step(0);
  tick(19000, 200, 202);
  tick(21000, 100, 102);
  tick(300000, 104, 106);
  step(300000);
  step(300000);
  tick(420000, 102, 104);
  step(420000);
  step(900000);
  db.prepare("insert into failures values(?,?)").run(t, "seismic");
  db.close();
  const patch = readFileSync(
    new URL("osiris-eae.patch", import.meta.url),
    "utf8",
  );
  const part = patch
    .split("+++ b/src/app/api/eae/route.ts")[1]
    .split("diff --git")[0];
  const route = join(dir, "route.ts");
  writeFileSync(
    route,
    part
      .split("\n")
      .filter((l) => l.startsWith("+"))
      .map((l) => l.slice(1))
      .join("\n"),
  );
  const { GET } = await import(pathToFileURL(route).href);
  process.env.EAE_LOCAL_DB = sql;
  const read = (host = "127.0.0.1:3060", site = "same-origin") =>
    GET(
      new Request("http://127.0.0.1:3060/api/eae", {
        headers: { host, "sec-fetch-site": site },
      }),
    );
  assert.equal(read("foreign.example").status, 404);
  assert.equal(read(undefined, "cross-site").status, 404);
  const res = read();
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.rows.length, 4);
  assert.equal(data.failures[0].n, 1);
  assert.equal(data.scores.length, 2);
  for (const s of data.scores) {
    const up = s.agent === "Momentum v1";
    assert.equal(s.total, 2);
    assert.equal(s.missing, 1);
    assert.equal(s.priced, 1);
    assert.equal(s.hits, up ? 1 : 0);
    assert.ok(Math.abs(s.bps - (up ? 2 / 102 : -6 / 100) * 10000) < 1e-8);
  }
  console.log(
    "PASS: agent restart, settlement, missing window, delayed spread pricing, outage history and API access checks",
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
