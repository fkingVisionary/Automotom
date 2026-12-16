import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { isAbsolute } from "node:path";
process.umask(0o077);
const path = process.argv[2],
  test = path === "test";
if (!test && !isAbsolute(path || ""))
  throw Error("Expected dedicated monitor database");
const db = new DatabaseSync(test ? ":memory:" : path);
db.exec(`PRAGMA busy_timeout=3000;
CREATE TABLE IF NOT EXISTS forecasts (
 agent TEXT, made INTEGER, prior INTEGER, sample INTEGER, reference REAL, change_bps REAL,
 prediction INTEGER, due INTEGER, result TEXT, resolved INTEGER, final_mid REAL,
 PRIMARY KEY(agent,sample));
CREATE TABLE IF NOT EXISTS paper_receipts_v1 (
 agent TEXT, sample INTEGER, made INTEGER, side INTEGER, recorded INTEGER,
 entry_ms INTEGER, entry_bid REAL, entry_ask REAL,
 exit_ms INTEGER, exit_bid REAL, exit_ask REAL, outcome TEXT,
 PRIMARY KEY(agent,sample));`);
const minute = 60000;
const mid = (q) => (q.ask + q.bid) / 2;
function step(now, allowIssue=true) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const next = db.prepare(
      "SELECT * FROM btc_usd WHERE observed BETWEEN ? AND ? ORDER BY observed LIMIT 1",
    );
    for (const f of db
      .prepare("SELECT * FROM forecasts WHERE result IS NULL AND due<=?")
      .all(now)) {
      const q = next.get(f.due, Math.min(now, f.due + 2 * minute));
      if (!q && now <= f.due + 2 * minute) continue;
      const outcome = !q
        ? "missing"
        : mid(q) === f.reference
          ? "flat"
          : Math.sign(mid(q) - f.reference) === f.prediction
            ? "hit"
            : "miss";
      const entry=next.get(f.made+20000,f.made+120000)
      db.prepare("INSERT INTO paper_receipts_v1 VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run(
        f.agent,f.sample,f.made,f.prediction,now,
        entry?.observed??null,entry?.bid??null,entry?.ask??null,
        q?.observed??null,q?.bid??null,q?.ask??null,outcome)
      db.prepare(
        "UPDATE forecasts SET result=?,resolved=?,final_mid=? WHERE agent=? AND sample=?",
      ).run(outcome, q?.observed ?? null, q ? mid(q) : null, f.agent, f.sample);
    }
    const current = db
      .prepare(
        "SELECT * FROM btc_usd WHERE observed BETWEEN ? AND ? ORDER BY observed DESC LIMIT 1",
      )
      .get(now - minute, now);
    if (allowIssue && current) {
      const prior = next.get(
        current.observed - 150000,
        current.observed - 90000,
      );
      if (prior && mid(current) !== mid(prior)) {
        const change = 10000 * (mid(current) / mid(prior) - 1);
        for (const [agent, direction] of [
          ["Momentum v1", 1],
          ["Reversal v1", -1],
        ]) {
          if (
            db
              .prepare(
                "SELECT 1 FROM forecasts WHERE agent=? AND result IS NULL",
              )
              .get(agent)
          )
            continue;
          db.prepare(
            "INSERT OR IGNORE INTO forecasts VALUES(?,?,?,?,?,?,?,?,NULL,NULL,NULL)",
          ).run(
            agent,
            now,
            prior.observed,
            current.observed,
            mid(current),
            change,
            direction * Math.sign(change),
            now + 5 * minute,
          );
        }
      }
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
if (test) {
  db.exec(
    "CREATE TABLE btc_usd(observed INTEGER PRIMARY KEY,bid REAL,ask REAL);INSERT INTO btc_usd VALUES(0,99,101),(120000,100,102),(420000,101,103)",
  );
  step(120000);
  step(120000);
  const rows = () => db.prepare("SELECT * FROM forecasts ORDER BY agent").all();
  assert.deepEqual(
    rows().map((r) => r.result),
    [null, null],
  );
  step(420000);
  assert.deepEqual(
    rows().map((r) => r.result),
    ["hit", "miss"],
  );
  db.exec("INSERT INTO btc_usd VALUES(540000,100,102)");
  step(540000);
  step(1000000);
  assert.equal(rows().filter((r) => r.result === "missing").length, 2);
  console.log("Agent tests passed");
} else step(Date.now(), process.argv[3] !== "--settle-only");
db.close();
