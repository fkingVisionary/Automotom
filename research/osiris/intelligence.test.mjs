import assert from "node:assert/strict";
import { weekly } from "./intelligence.mjs";
import {
  open,
  parse,
  sources,
  persist,
  replay,
  response,
  snapshot,
  pollCoverage,
} from "./intelligence.mjs";
import { readAsOf } from "./market.mjs";
const h = 3600000,
  now = Date.UTC(2026, 0, 10),
  db = open(":memory:");
const read = (id, text) =>
  parse(
    sources.find((s) => s.id === id),
    text,
    now,
  );
assert.equal(new Set(sources.map((s) => s.id)).size, sources.length);
// Duplicate successful attempts cannot fill a later outage.
const coverage=pollCoverage([0,0,0.5,8,23,25].map(n=>({t:now+(n-24)*h})),now-30*h,60,now);
assert.equal(coverage.coveredMs,3.5*h);
assert.equal(coverage.longestGapMs,14*h);
assert.equal(coverage.uncoveredMs,20.5*h);
assert.equal(coverage.rate,3.5/24);
assert.equal(pollCoverage([],null,60,now).rate,null);
assert.equal(pollCoverage([],now-h,60,now).rate,0);
assert.equal(pollCoverage([{t:now-24.5*h}],now-30*h,60,now).coveredMs,h/2);
assert.equal(pollCoverage([{t:now-h}],now-h,60,now).rate,1);
const rows = read(
  "fred",
  "observation_date,DCOILWTICO\n2026-01-01,60\n2026-01-02,\n2027-01-01,88",
);
assert.equal(rows.length, 1);
assert.throws(() => read("fred", "date,DCOILBRENTEU\n2026-01-01,4"));
persist(db, "fred", [], now - 1, 100, "timeout");
persist(db, "fred", rows, now, 105);
assert.equal(readAsOf(db, now - 1).rows.length, 0);
assert.equal(readAsOf(db, now).rows[0].initialArchive, true);
persist(
  db,
  "fred",
  [
    { ...rows[0], value: 150 },
    { ...rows[0], time: now, value: 85 },
  ],
  now + 1,
  80,
);
assert.deepEqual(
  readAsOf(db, now + 1, "fred", "WTI").rows.map((x) => x.value),
  [85, 60],
);
assert.equal(readAsOf(db, now).rows[0].value, 60);
assert.throws(() => readAsOf(db, now, "fred"));
assert.throws(() => readAsOf(db, now, "fred", "WTI", -1));
const rss =
  "<item><title>New &amp; latest</title><link>https://www.federalreserve.gov/a</link><pubDate>2026-01-09</pubDate></item>";
assert.throws(() =>
  read("fed", rss.replace("www.federalreserve.gov", "evil.example")),
);
const news = read("fed", rss);
assert.equal(news[0].name, "New & latest");
persist(db, "fed", news, now, 10);
assert.equal(
  persist(db, "fed", [{ ...news[0], name: "update" }], now + 1, 11),
  0,
);
assert.equal(
  read("bulk", '{"data":{"currency":"USD","rates":{"BTC":0.01,"ETH":0}}}')[0]
    .value,
  100,
);
assert.equal(
  read(
    "fx",
    "<Cube time='2026-01-01'><Cube currency='AUD' rate='1.7'/></Cube>",
  )[0].value,
  1.7,
);
assert.equal(
  read(
    "etf-TLT",
    '{"status":200,"data":[{"t":"2026-01-09","c":82,"h":83,"l":81}]}',
  )[0].value,
  82,
);
assert.throws(() =>
  read(
    "XAU",
    '{"symbol":"XAG","currency":"USD","updatedAt":"2026-01-01","price":10}',
  ),
);
assert.throws(() => read("btc", JSON.stringify([[now / 1000, 1, 3, 1, 2]])));
const bars = Array.from({ length: 8 }, (_, i) => ({
  t: now + (i - 3) * h,
  v: 100 + i,
}));
assert.equal(replay(bars, now + 4 * h).trades[0].start, 104);
assert.equal(replay(bars, now + 4 * h - 1).trades.length, 0);
assert.equal(
  replay(
    bars.filter((_, i) => i !== 5),
    now + 4 * h,
  ).gaps,
  1,
);
const item = { t: now, seen: now },
  next = {
    get: (a, b) => (a <= b ? { observed: a, bid: 99, ask: 100 } : null),
  };
assert.equal(
  response({ ...item, seed: 1 }, now, next).state,
  "initial archive",
);
assert.equal(response(item, now + 20000, next).state, "waiting");
assert.equal(response(item, now + 2 * h, next).state, "observed");
assert.equal(snapshot("nonexistent.sqlite", db, now), null);
db.close();
console.log(
  "Market adapters, first-seen contract, delayed replay, news and recovery OK",
);
const forward = open(":memory:");
for (const [minute, price] of [
  [0, 90],
  [60, 100],
  [75, 110],
  [135, 121],
]) {
  const t = now + minute * 60000;
  persist(
    forward,
    "bulk",
    [
      {
        name: "BTC",
        time: t,
        value: price,
        link: "https://api.coinbase.com",
        unit: "USD",
      },
    ],
    t,
    3,
  );
}
const first = forward.prepare("SELECT * FROM crypto_calls ORDER BY made").get();
assert.equal(first.entry, now + 75 * 60000);
assert.equal(first.exit, now + 135 * 60000);
assert.ok(Math.abs(first.bps - 1000) < 1e-8);
persist(forward, "bulk", [], now + 170 * 60000, 200, "timeout");
assert.equal(
  forward
    .prepare("SELECT count(*) n FROM crypto_calls WHERE state='missing entry'")
    .get().n,
  1,
);
forward.close();
const week = [0, 7, 10, 14].map((n, i) => ({
  t: Date.UTC(2025, 0, 3 + n),
  v: [100, 110, 120, 126][i],
}));
assert.equal(weekly(week, now).trades[0].bps, 500);
assert.equal(weekly(week.slice(0, -1), now).trades.length, 0);
assert.equal(
  weekly(
    week.filter((_, i) => i !== 2),
    now,
  ).gaps,
  1,
);
