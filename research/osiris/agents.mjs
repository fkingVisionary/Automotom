import { DatabaseSync } from "node:sqlite";
import { accounts, initAccounts, reserve, settleAccount } from "./evidence.mjs";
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
initAccounts(db);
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
      settleAccount(db, f, entry, q, now);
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
          const issued = db.prepare(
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
          if (issued.changes) reserve(db, agent, current.observed, now, direction * Math.sign(change));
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
  assert.equal(accounts(db,1000000).agents[0].missed,1);
  const tick = (t,bid,ask) => db.prepare("INSERT INTO btc_usd VALUES(?,?,?)").run(t,bid,ask);
  tick(1100000,100,101);
  tick(1220000,101,102);
  step(1220000);
  tick(1250000,101,102);
  tick(1520000,102,103);
  step(1520000);
  const loss=accounts(db,1520000).agents[0];
  assert.equal(loss.closed,1);
  assert.equal(loss.wins,0);
  assert.ok(loss.drawdown>0);
  tick(1700000,102,103);
  tick(1820000,103,104);
  step(1820000);
  tick(1850000,104,105);
  step(2300000);
  const frozen=accounts(db,2300000).agents[0];
  assert.equal(frozen.state,"missing exit");
  assert.equal(frozen.held,Math.floor(loss.balance/10));
  tick(2400000,105,106);
  tick(2520000,106,107);
  step(2520000);
  assert.deepEqual(accounts(db,2520000).agents[0],frozen);
  console.log("Agent tests passed");
} else step(Date.now(), process.argv[3] !== "--settle-only");
db.close();
