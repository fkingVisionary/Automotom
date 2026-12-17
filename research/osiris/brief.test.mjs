import assert from "node:assert/strict";
import { buildBrief, rateBounds } from "./brief.mjs";
const now = 5000000;
const empty = buildBrief({ now });
assert.equal(empty.available, false);
assert.equal(empty.seriesCount, 0);
assert.equal(empty.quoteAudit24h.attempts, null);
assert.deepEqual(rateBounds(0, 0), { rate: null, lower95: null, upper95: null });
assert.equal(rateBounds(8, 10).rate, 0.8);
assert.ok(rateBounds(8, 10).lower95 < 0.8);
const data = {
  now,
  audit: [
    { reason: "delay", gross: 4 },
    { reason: null, gross: 0 },
  ],
  evidence: [{ state: "inconsistent" }, { state: "open" }, { state: "priced" }],
  intelligence: {
    health: [
      { id: "bulk", last: { t: now - 120000 }, minutes: 1, attempts: 10, ok: 8, unchanged: 3 },
      { id: "lag", last: { t: now - 120001 }, minutes: 1 },
      { id: "bad", last: { t: now, error: "timeout" }, minutes: 1 },
      { id: "new", minutes: 1 },
    ],
    metrics: [
      {
        name: "BTC",
        id: "bulk",
        group: "Crypto",
        v: 3,
        t: now - 10,
        seen: now,
        unit: "USD",
      },
      { name: "ETH", group: "Crypto" },
      { name: "Wheat", group: "Crops" },
    ],
    calls: [
      { state: "marked" },
      { state: "missing exit" },
      { state: "pending" },
    ],
    studies: [{ trades: [{}, {}] }],
    comparisons: [{ marks: [{}] }],
    news: [
      { id: "x", name: "</script>" },
      { id: "x", name: "second" },
      { id: "y", name: "new" },
    ],
  },
};
const b = buildBrief(data);
assert.deepEqual(
  b.groups.map((g) => g.count),
  [2, 1],
);
assert.deepEqual(
  b.issues.map((f) => f.state),
  ["overdue", "error", "waiting"],
);
assert.equal(b.watch[0].value, 3);
assert.equal(b.watch[0].firstSeenMs, now);
assert.equal(b.watch[0].feedState, "parsed");
assert.equal(b.watch[0].previousValue, null);
assert.equal(b.feeds[0].measuredReliability24h.state, "measured");
assert.equal(b.feeds[0].measuredReliability24h.rate, 0.8);
assert.equal(b.feeds[1].measuredReliability24h.state, "collecting");
assert.deepEqual(
  b.events.map((e) => e.title),
  ["</script>", "new"],
);
assert.deepEqual(b.quoteAudit24h, { attempts: 2, accepted: 1 });
assert.equal(b.btcPaper30d.inconsistent, 1);
assert.equal(b.btcPaper30d.scored, 1);
assert.deepEqual(b.crypto7d, {
  total: 3,
  scored: 1,
  missing: 1,
  pending: 1,
  inconsistent: 0,
});
assert.deepEqual(b.historical, { replayMarks: 2, pairedMarks: 1 });
const partial={id:"fts",last:{t:now},minutes:30,coverage24h:{rate:0.25}};
const procurement={receipt:{complete:false},leads:[]};
const summary=()=>buildBrief({now,intelligence:{health:[partial],
  research:{deals:[],flights:[],scans:[],forward:[],outcomes:[],procurement}}});
assert.equal(summary().feeds[0].coverage24h.rate,0.25);
assert.equal(summary().issues[0].state,"partial");
partial.last.error="timeout";
assert.equal(summary().research.procurement.feedState,"error");
partial.last={t:now-3600001};
assert.equal(summary().research.procurement.feedState,"overdue");
console.log(
  "PASS: summary counts, feed status boundaries, missing data, matched watch values and event diversity",
);

