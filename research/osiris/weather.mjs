import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { homedir } from "node:os";
import { mkdirSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
process.umask(0o077);
const codes = ["YBBN", "KORD", "KJFK", "KLAX"];
const mode = process.argv[2] ?? "once";
if (!["test", "once", "watch"].includes(mode))
  throw Error("Use test, once or watch");
const home = join(homedir(), ".eae-observations");
if (mode !== "test") mkdirSync(home, { recursive: true });
const db = new DatabaseSync(
  mode === "test" ? ":memory:" : join(home, "weather.sqlite"),
);
const m = 60000;
db.exec(`PRAGMA busy_timeout=3000;
CREATE TABLE IF NOT EXISTS obs(code TEXT,t INTEGER,temp REAL,seen INTEGER,PRIMARY KEY(code,t));
CREATE TABLE IF NOT EXISTS calls(code TEXT,source INTEGER,prior INTEGER,made INTEGER,target INTEGER,base REAL,forecast REAL,actual REAL,verified INTEGER,state TEXT DEFAULT 'open',PRIMARY KEY(code,target));
CREATE TABLE IF NOT EXISTS checks(t INTEGER PRIMARY KEY,n INTEGER);`);
function step(rows, now) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const add = db.prepare("INSERT OR IGNORE INTO obs VALUES(?,?,?,?)");
    let n = 0;
    for (const r of rows) {
      const t = r?.obsTime * 1000;
      if (
        !codes.includes(r?.icaoId) ||
        !Number.isSafeInteger(t) ||
        t > now ||
        t < now - 6 * 60 * m ||
        !Number.isFinite(r.temp) ||
        Math.abs(r.temp) > 90
      )
        continue;
      add.run(r.icaoId, t, r.temp, now);
      n++;
    }
    db.prepare("INSERT OR REPLACE INTO checks VALUES(?,?)").run(now, n);
    for (const f of db
      .prepare("SELECT * FROM calls WHERE state='open' AND target<=?")
      .all(now)) {
      const o = db
        .prepare(
          "SELECT * FROM obs WHERE code=? AND t BETWEEN ? AND ? AND seen BETWEEN ? AND ? ORDER BY t LIMIT 1",
        )
        .get(
          f.code,
          f.target,
          f.target + 10 * m,
          f.made + 1,
          Math.min(now, f.target + 90 * m),
        );
      if (o || now > f.target + 90 * m)
        db.prepare(
          "UPDATE calls SET actual=?,verified=?,state=? WHERE code=? AND target=?",
        ).run(o?.temp ?? null, now, o ? "scored" : "missing", f.code, f.target);
    }
    for (const code of codes) {
      const last = db
        .prepare(
          "SELECT * FROM obs WHERE code=? AND t BETWEEN ? AND ? AND seen<=? ORDER BY t DESC LIMIT 1",
        )
        .get(code, now - 25 * m, now, now);
      if (!last) continue;
      const prev = db
        .prepare(
          "SELECT * FROM obs WHERE code=? AND t BETWEEN ? AND ? AND seen<=? ORDER BY abs(t-?),t LIMIT 1",
        )
        .get(code, last.t - 70 * m, last.t - 50 * m, now, last.t - 60 * m);
      if (!prev) continue;
      const prediction =
        last.temp +
        (0.5 * (last.temp - prev.temp) * 60 * m) / (last.t - prev.t);
      db.prepare(
        "INSERT OR IGNORE INTO calls(code,source,prior,made,target,base,forecast) VALUES(?,?,?,?,?,?,?)",
      ).run(code, last.t, prev.t, now, last.t + 60 * m, last.temp, prediction);
    }
    db.exec("COMMIT");
    return n;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
if (mode === "test") {
  const row = (t, temp) => ({ icaoId: "YBBN", obsTime: t * 60, temp });
  step([row(0, 18), row(60, 20), row(120, 40), row(61, null)], 61 * m);
  step([row(60, 25)], 62 * m);
  const first = () => db.prepare("SELECT * FROM calls ORDER BY target").get();
  assert.equal(first().forecast, 21);
  assert.equal(first().state, "open");
  step([row(120, 21)], 129 * m);
  assert.equal(first().actual, 21);
  step([row(120, 22)], 130 * m);
  assert.equal(first().actual, 21);
  step([row(180, 24)], 271 * m);
  assert.equal(
    db.prepare("SELECT state FROM calls WHERE target=?").get(180 * m).state,
    "missing",
  );
  assert.equal(db.prepare("SELECT count(*) n FROM calls").get().n, 2);
  console.log("Weather tests passed");
} else
  do {
    let rows = [];
    try {
      const res = await fetch(
        "https://aviationweather.gov/api/data/metar?ids=" +
          codes.join(",") +
          "&format=json&hours=6",
        {
          signal: AbortSignal.timeout(20000),
          headers: { "User-Agent": "EAE-Weather-Research/1.0" },
        },
      );
      if (!res.ok) throw Error("HTTP " + res.status);
      const result = await res.json();
      if (!Array.isArray(result)) throw Error("Invalid data");
      rows = result;
    } catch (e) {
      console.error("Weather unavailable", e.message);
    }
    const n = step(rows, Date.now());
    console.log("Valid weather observations:", n);
    if (mode === "once") {
      if (!n) process.exitCode = 1;
      break;
    }
    await sleep(10 * m);
  } while (true);
db.close();
