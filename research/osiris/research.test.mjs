import assert from "node:assert/strict";
import { open, persist } from "./intelligence.mjs";
import {
  corr,
  scan,
  book,
  advanceBook,
  filing,
  dealWatch,
  airports,
  registerPairs,
  pairSummary,
  estimate,
  outcomeEvidence,
  blockScreen,
} from "./research.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const now = Date.UTC(2026, 10, 1),
  day = 86400000,
  min = 60000;
assert.equal(corr(Array(31).fill([1, 2])), null);
assert.equal(
  corr([
    [1, 1],
    [2, 2],
  ]),
  null,
);
let x = 100,
  y = 70;
const returns = Array.from({ length: 124 }, (_, i) => Math.sin(i * i) * 0.02);
const a = returns.map((v, i) => ({
  v: (x *= 1 + v),
  t: now + (i - 124) * day,
}));
const b = returns.map((_, i) => ({
  v: (y *= 1 - (returns[i - 1] || 0)),
  t: a[i].t,
}));
const panel = (x, y) =>
  scan(
    new Map([
      ["A", x],
      ["B", y],
    ]),
  ).pairs[0];
assert.ok(panel(a, b).lag < -0.9999);
assert.equal(panel(a, b).n, 60);
assert.equal(panel(a, b).prevN, 60);
assert.equal(
  panel(
    a,
    b.filter((_, i) => i !== 104),
  ).n,
  58,
);
assert.equal(panel(a, b.slice(0, 4)).lag, null);
assert.equal(
  filing("stake", "SCHEDULE 13D - Party (0000000011) (Filed by)"),
  undefined,
);
const first = {
  id: "stake",
  name: "SCHEDULE 13D - Target (0000000001) (Subject)",
  t: now - day,
  seen: now - min,
  link: "first",
  seed: 0,
};
const second = {
  id: "proxy",
  name: "DEFM14A - Target Inc (0000000001) (Filer)",
  t: now,
  seen: now + min,
  seed: 0,
};
assert.equal(dealWatch([first, second])[0].prior, "first");
assert.equal(dealWatch([{ ...first, seed: 1 }, second])[0].prior, null);
assert.equal(dealWatch([{ ...first, seen: now }, second])[0].prior, null);
assert.equal(
  dealWatch([first, { ...second, name: second.name.replace("01)", "02)") }])[0]
    .prior,
  null,
);
const counts = Array.from({ length: 9 }, (_, i) => ({
  name: "Test",
  t: now - i * 7 * day,
  v: i === 0 ? 120 : 100,
}));
assert.ok(Math.abs(airports(counts)[0].change - 20) < 1e-6);
assert.equal(airports(counts.slice(0, -1)).length, 0);
assert.deepEqual(estimate(0, null, 0, 15), {
  n: 0,
  mean: null,
  cost: 15,
  net: null,
  lower: null,
  upper: null,
  state: "collecting",
});
assert.equal(estimate(30, 40, 30 * 1600, 15).state, "bounded-positive");
assert.equal(estimate(29, 40, 29 * 1600, 15).state, "collecting");
assert.equal(estimate(30, -40, 30 * 1600, 15).state, "bounded-negative");
const outcomeScore = outcomeEvidence([
  { state: "marked", signal: 1, pnlA: 0.02, pnlB: -0.03 },
  { state: "marked", signal: -1, pnlA: -0.04, pnlB: 0.01 },
  { state: "missing exit", signal: 1, pnlA: null, pnlB: null },
]);
assert.equal(outcomeScore.follow.n, 2);
assert.equal(outcomeScore.follow.mean, 1.5);
assert.equal(outcomeScore.reverse.mean, -3.5);
assert.equal(outcomeEvidence([
  { state: "marked", signal: 1, pnlA: null, pnlB: 0.01 },
]).reverse.n, 0);
const good = { n: 3, valid: 3, lead: 60, control: -60 };
const dozen = Array(12).fill(good);
assert.equal(blockScreen(dozen, 1).state, "review");
assert.equal(blockScreen(dozen, 812).state, "unconfirmed");
assert.equal(blockScreen(dozen, 812).adjusted, 812 / 4096);
assert.equal(blockScreen(Array(15).fill(good), 812).state, "review");
assert.equal(blockScreen(Array(15).fill({ ...good, lead: 45 }), 1).netWins, 0);
assert.equal(blockScreen(Array(15).fill({ ...good, control: 60 }), 1).pairedWins, 0);
assert.equal(blockScreen([...dozen, { ...good, valid: 2 }], 1).adjusted, 14 / 8192);
assert.equal(blockScreen([...dozen, { ...good, lead: -1000 }], 1).state, "unconfirmed");
assert.equal(blockScreen([], 2).adjusted, null);
const dir = mkdtempSync(join(tmpdir(), "eae-paper-"));
const path = join(dir, "test.sqlite");
let db = open(path);
try {
  const fixture = {
    id: "100",
    question: "Two directions",
    active: true,
    closed: false,
    acceptingOrders: true,
    outcomes: '["East","West"]',
    endDate: new Date(now + day),
  };
  function quote(t, bid, ask, change = {}) {
    return book(
      JSON.stringify([
        {
          ...fixture,
          bestBid: bid,
          bestAsk: ask,
          updatedAt: new Date(now + t * min),
          ...change,
        },
      ]),
      now + t * min,
    );
  }
  const tick = (t, q) => persist(db, "poly", [], now + t * min, 10, null, q);
  assert.equal(quote(10, 0.6, 0.5).size, 0);
  assert.equal(
    quote(10, 0.4, 0.5, { updatedAt: new Date(now - 31 * min) }).size,
    0,
  );
  assert.equal(quote(10, 0.4, 0.5, { outcomes: '["a","b","c"]' }).size, 0);
  const get = () =>
    db.prepare("SELECT * FROM outcomes_v1 ORDER BY made DESC LIMIT 1").get();
  tick(0, quote(0, 0.4, 0.42));
  assert.equal(get(), undefined);
  tick(15, quote(15, 0.45, 0.47));
  assert.equal(get().state, "waiting");
  tick(26, quote(15, 0.45, 0.47));
  assert.equal(get().state, "waiting");
  tick(30, quote(30, 0.46, 0.48));
  assert.equal(get().state, "open");
  db.close();
  db = open(path);
  tick(89, quote(89, 0.6, 0.61));
  assert.equal(get().state, "open");
  tick(90, quote(90, 0.53, 0.55));
  assert.equal(get().state, "marked");
  assert.ok(Math.abs(get().pnlA - 0.05) < 1e-10);
  assert.ok(Math.abs(get().pnlB + 0.09) < 1e-10);
  tick(105, quote(105, 0.49, 0.55));
  tick(120, quote(120, 0.52, 0.53, { outcomes: '["West","East"]' }));
  assert.equal(get().state, "waiting");
  tick(141, new Map());
  assert.equal(get().state, "missing entry");
  tick(150, quote(150, 0.35, 0.42));
  tick(165, quote(165, 0.36, 0.42));
  tick(180, quote(180, 0.36, 0.42));
  tick(271, new Map());
  assert.equal(get().state, "missing exit");
  const put = db.prepare("INSERT INTO items VALUES(?,?,?,?,?,?,?,?)");
  for (let i = 0; i < a.length; i++) {
    const t = now - (a.length - i) * 15 * min;
    put.run("bulk", "A", t, a[i].v, "test", "USD", t, 0);
    put.run("bulk", "B", t, b[i].v, "test", "USD", t, 0);
  }
  for (const name of ["A", "B"])
    db.prepare(
      "INSERT INTO crypto_calls VALUES(?,?,?,1,'pending',NULL,NULL,NULL)",
    ).run(name, now, now);
  registerPairs(db, now);
  registerPairs(db, now);
  assert.equal(pairSummary(db, now).length, 2);
  assert.equal(pairSummary(db, now)[0].gross, null);
  db.exec("UPDATE crypto_calls SET state='marked',bps=100 WHERE name='B'");
  const p = pairSummary(db, now)[0];
  assert.equal(p.gross, -100);
  assert.equal(p.baseline, 100);
  assert.equal(p.coverage, 1);
  assert.equal(p.leaderEvidence.net, -115);
  assert.equal(p.baselineEvidence.net, 85);
  assert.equal(p.leaderEvidence.state, "collecting");
  const call = db.prepare("INSERT INTO crypto_calls VALUES('T',?,?,1,'marked',?,?,-20)");
  const register = db.prepare("INSERT INTO scan_v1 VALUES(?,'L','T',-0.5,50,-1,1)");
  for (let i = 0; i < 12; i++) {
    for (const hour of [0, 1, 2, 4]) {
      const t = now + (i * 6 + hour) * 60 * min;
      register.run(t);
      call.run(t, t, t + 15 * min, t + 75 * min);
    }
  }
  const summary = (at) => pairSummary(db, at).find(r => r.a === "L");
  const end = now + 3 * day;
  assert.equal(summary(end - 1).screen.complete, 11);
  const finished = summary(end);
  assert.equal(finished.scored, 48);
  assert.equal(finished.screen.scored, 36);
  assert.equal(finished.screen.netBps, 5);
  assert.equal(finished.screen.edgeBps, 40);
  assert.equal(finished.screen.state, "review");
  db.close();
  db = open(path);
  assert.deepEqual(summary(end), finished);
  db.prepare("UPDATE crypto_calls SET bps=NULL WHERE name='T' AND made=?").run(now);
  assert.equal(summary(end).inconsistent, 1);
  assert.equal(summary(end).screen.state, "collecting");
  assert.equal(summary(end).screen.blocks, 12);
  assert.equal(summary(end).screen.complete, 11);
  db.prepare("INSERT INTO scan_v1 VALUES(?,'L','T',-0.5,50,-1,1)").run(end);
  assert.equal(summary(end).inconsistent, 2);
} finally {
  db.close();
  rmSync(dir, { recursive: true, force: true });
}
console.log(
  "PASS: lag alignment, gaps, filing chronology, flight baseline, binary paper pricing, expiry, restart and paired crypto scoring",
);
