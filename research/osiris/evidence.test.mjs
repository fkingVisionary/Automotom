import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { evidence, reliability } from "./evidence.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "paper-"));
try {
  const path = join(dir, "sample.sqlite");
  let db = new DatabaseSync(path);
  const t = Date.now() - 600000;
  db.exec(`CREATE TABLE forecasts(agent,made,prediction,result,due,resolved,final_mid);
 CREATE TABLE btc_usd(observed INTEGER PRIMARY KEY,bid,ask);
 INSERT INTO forecasts VALUES ('Momentum v1',${t},1,'hit',${t + 300000},${t + 301000},105),
 ('Reversal v1',${t},-1,'miss',${t + 300000},${t + 301000},105);
 INSERT INTO btc_usd VALUES(${t + 19999},10,11),(${t + 20000},100,102),(${t + 301000},104,106);`);
  const rows = evidence(db, t + 301000);
  assert.equal(rows[0].bps, 20000 / 102);
  assert.equal(rows[1].bps, -600);
  assert.equal(evidence(db, t + 300000)[0].state, "open");
  db.close();
  db = new DatabaseSync(path);
  assert.deepEqual(evidence(db, t + 400000), rows);
  db.exec("UPDATE forecasts SET final_mid=200");
  assert.equal(evidence(db, t + 400000)[0].state, "inconsistent");
  db.exec("DELETE FROM btc_usd");
  assert.equal(evidence(db, t + 400000)[0].state, "missing entry");
  db.exec("UPDATE forecasts SET result='missing',resolved=NULL");
  assert.equal(evidence(db, t + 420000)[0].state, "open");
  assert.equal(evidence(db, t + 420001)[0].state, "missing exit");
  assert.deepEqual(evidence(db, t + 86400001), []);
  db.close();
  const [a, b] = reliability([
    { coin: null, coinMs: 52, kraken: "timeout", krakenMs: 12000 },
    { coin: null, coinMs: 61, kraken: null, krakenMs: 102 },
  ]);
  assert.equal(a.usable, 2);
  assert.equal(b.usable, 1);
  assert.equal(b.p95, 12000);
  assert.deepEqual(b.reasons, [["timeout", 1]]);
  console.log(
    "PASS: spread, delay boundary, missing and inconsistent evidence, restart, lookahead, expiry, independent feed quality",
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
