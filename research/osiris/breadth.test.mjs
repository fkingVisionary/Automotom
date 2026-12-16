import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse, open, sources, persist, snapshot } from "./intelligence.mjs";
import { readAsOf } from "./market.mjs";
import { compare, readLinks } from "./relationships.mjs";
const now = Date.UTC(2026, 0, 10),
  minute = 60000;
function read(id, obj) {
  return parse(
    sources.find((s) => s.id === id),
    JSON.stringify(obj),
    now,
  );
}
const coin = { stats_24hour: { volume: "3", low: "1", high: "5", last: "4" } };
assert.throws(() => read("coin", { "BTC-EUR": coin }));
assert.throws(() =>
  read("coin", {
    "BTC-USD": { stats_24hour: { ...coin.stats_24hour, volume: 0 } },
  }),
);
const contract = {
  id: "123",
  question: "Test?",
  outcomes: '["Yes","No"]',
  active: true,
  closed: false,
  acceptingOrders: true,
  updatedAt: new Date(now - minute),
  endDate: new Date(now + minute),
  bestBid: 0.4,
  bestAsk: 0.5,
};
const quotes = read("poly", [contract]);
assert.deepEqual(
  quotes.map((x) => x.value),
  [0.4, 0.5],
);
for (const change of [
  { closed: true },
  { bestAsk: 0.3 },
  { updatedAt: new Date(now - 61 * minute) },
  { endDate: new Date(now) },
  { outcomes: '["A","B"]' },
  { id: "../../evil" },
])
  assert.throws(() => read("poly", [{ ...contract, ...change }]));
const ticker = {
  symbol: "PF_BTCUSD",
  tag: "perpetual",
  suspended: false,
  markPrice: 101,
  indexPrice: 100,
  openInterest: 0,
  relativeFundingRate: -0.01,
};
const perp = {
  result: "success",
  serverTime: new Date(now),
  tickers: [ticker],
};
assert.equal(read("perp", perp).length, 4);
assert.throws(() =>
  read("perp", { ...perp, serverTime: new Date(now - 301000) }),
);
assert.throws(() =>
  read("perp", { ...perp, tickers: [{ ...ticker, suspended: true }] }),
);
assert.equal(
  read("metar", [
    { icaoId: "KORD", obsTime: now / 1000, temp: -3, wspd: 0, altim: null },
  ]).length,
  2,
);
assert.throws(() =>
  read("treas", {
    data: [
      {
        record_date: "2026-01-09",
        tot_pub_debt_out_amt: 100,
        debt_held_public_amt: 5,
        intragov_hold_amt: 5,
      },
    ],
  }),
);
const day = 86400000;
const bars = (vs) =>
  vs.map((v, i) => ({ t: Date.UTC(2025, 0, 3) + [0, 7, 10, 14][i] * day, v }));
const a = bars([1, 2]),
  b = bars([3, 2, 10, 11]);
const pair = compare(a, b, now).marks[0];
assert.equal(pair.bps, 1000);
assert.equal(pair.control, -1000);
assert.equal(compare(a, b, b.at(-1).t - 1).marks.length, 0);
assert.equal(
  compare(
    a,
    b.filter((_, i) => i !== 2),
    now,
  ).gaps,
  1,
);
const dir = mkdtempSync(join(tmpdir(), "breadth-")),
  path = join(dir, "fixture.sqlite");
try {
  let db = open(path);
  db.exec("CREATE TABLE btc_usd(observed INTEGER,bid REAL,ask REAL)");
  const first = read("coin", { "BTC-USD": coin, "ETH-USD": coin });
  persist(db, "coin", first, now, 1);
  persist(db, "coin", first.slice(0, 1), now + 1, 1);
  persist(db, "coin", [], now + 2, 1, "timeout");
  assert.equal(readAsOf(db, now).rows.length, 2);
  assert.equal(readAsOf(db, now + 2).rows.length, 1);
  assert.equal(
    readAsOf(db, now + 2, "coin", "ETH-USD").rows[0].inLatestBatch,
    false,
  );
  persist(db, "poly", quotes, now, 1);
  assert.equal(persist(db, "poly", quotes, now + 1, 1), 0);
  const snap = snapshot(path, db, now + 2);
  assert.equal(snap.metrics.length, 3);
  assert.equal(snap.health.find((s) => s.id === "coin").ok, 2);
  for (const [n, btc, eth] of [
    [0, 10, 11],
    [60, 11, 10],
    [75, 10, 10],
    [135, 10, 11],
  ]) {
    const t = now + n * minute;
    persist(
      db,
      "bulk",
      [
        ["BTC", btc],
        ["ETH", eth],
      ].map(([name, value]) => ({
        name,
        value,
        unit: "USD",
        time: t - 12,
        link: "https://api.coinbase.com",
      })),
      t,
      12,
    );
    if (n === 60) {
      assert.equal(readLinks(db, t).length, 2);
      db.close();
      db = open(path);
    }
  }
  const row = readLinks(db, now + 135 * minute).find(
    (r) => r.leader === "BTC" && r.state === "marked",
  );
  assert.ok(Math.abs(row.bps - 1000) < 1e-6);
  assert.equal(row.control, -row.bps);
  assert.equal(row.entry, now + 75 * minute);
  db.close();
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(
  "PASS: direct feeds, batch coverage, matched controls, delayed writes and restart",
);
import { positioning } from "./breadth.mjs";
const cot = {
  report_date_as_yyyy_mm_dd: "2026-01-09T00:00:00.000",
  cftc_contract_market_code: "001602",
  market_and_exchange_names: "X",
  noncomm_positions_long_all: "60",
  noncomm_positions_short_all: "30",
  open_interest_all: "100",
};
const measures = read("cot", [cot]);
assert.equal(measures.length, 3);
assert.throws(() => read("cot", [{ ...cot, open_interest_all: "50" }]));
const mapped = measures.map((r, i) => ({
  id: "cot",
  t: r.time,
  previousDate: r.time - 7 * day,
  name: r.name,
  v: r.value,
  prior: [200, 50, 30][i],
}));
assert.equal(positioning(mapped)[0].delta, 20);
mapped[1].previousDate -= day;
assert.equal(positioning(mapped).length, 0);
assert.equal(read("cot",[{...cot,cftc_contract_market_code:"13874+"}]).length,3)

const corn = {date:"2026-01-08T00:00:00.000",grain:"CORN",ams_reg:"GULF",port:"MISSISSIPPI R.",mt:"30"}
const gulf = read("gulf",[corn,{...corn,port:"N. TEXAS",mt:"70"}])
assert.deepEqual(gulf.map(r=>r.value),[100,30])
assert.throws(()=>read("gulf",[{...corn,grain:"WHEAT"}]))
assert.throws(()=>read("gulf",[{...corn,mt:""}]))
assert.throws(()=>read("gulf",[corn,{...corn,date:"2026-01-09"}]))
const bounded = read("gulf",[corn,...Array(4999).fill({...corn,date:"2026-01-01"})])
assert.equal(bounded.length,2)
const trucks=["A","A","A","B","C"].map((origin,i)=>({origin,destination:"ATLANTA",rpm:[1,1,1,2,9][i],date:"2026-01-06"}))
assert.deepEqual(read("reefer",trucks).map(r=>r.value),[3,2])
assert.deepEqual(read("reefer",trucks.slice(0,4)).map(r=>r.value),[2])
console.log("PASS: Gulf report integrity, truncated boundary and equal-origin freight median")
