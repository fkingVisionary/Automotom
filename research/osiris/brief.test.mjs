import assert from "node:assert/strict";
import { buildBrief } from "./brief.mjs";
const now = 5000000;
const empty = buildBrief({ now });
assert.equal(empty.available, false);
assert.equal(empty.seriesCount, 0);
assert.equal(empty.quoteAudit24h.attempts, null);
const data = {
  now,
  audit: [
    { reason: "delay", gross: 4 },
    { reason: null, gross: 0 },
  ],
  evidence: [{ state: "inconsistent" }, { state: "open" }, { state: "priced" }],
  intelligence: {
    health: [
      { id: "bulk", last: { t: now - 120000 }, minutes: 1 },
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
console.log(
  "PASS: summary counts, feed status boundaries, missing data, matched watch values and event diversity",
);
