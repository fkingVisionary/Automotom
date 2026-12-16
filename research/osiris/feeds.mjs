// Public, independent observation audit. No accounts, keys, execution or dependencies.
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { join } from "node:path";
import { homedir } from "node:os";
import { mkdirSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";
process.umask(0o077);
const [, , mode = "once", feeText] = process.argv;
const fee = feeText === undefined ? null : Number(feeText);
if (
  !["test", "once", "watch", "report"].includes(mode) ||
  (fee !== null &&
    (!Number.isFinite(fee) || fee < 0 || fee > 10000 || !feeText.trim()))
)
  throw Error(
    "Use node feeds.mjs once|watch|report [combined costs in basis points]",
  );
const sources = {
  Coinbase: "https://api.exchange.coinbase.com/products/BTC-USD/book?level=1",
  Kraken: "https://api.kraken.com/0/public/Depth?pair=XBTUSD&count=1",
};
function parse(venue, b, start, end) {
  const k = venue === "Kraken";
  if (k ? !Array.isArray(b.error) || b.error.length : b.auction_mode !== false)
    throw Error("market unavailable");
  const book = k ? b.result.XXBTZUSD : b;
  const [bid, bs, bt] = book.bids[0].map(Number),
    [ask, as, at] = book.asks[0].map(Number);
  const times = k ? [bt * 1000, at * 1000] : [Date.parse(b.time)];
  if (
    ![bid, ask, bs, as, ...times].every((v) => Number.isFinite(v) && v > 0) ||
    ask < bid
  )
    throw Error("invalid book");
  const reason =
    end < start || Math.max(...times) > end
      ? "clock"
      : end - start > 2500
        ? "slow"
        : end - Math.min(...times) > 5000
          ? "stale"
          : null;
  return { venue, start, end, bid, ask, bs, as, times, reason };
}
async function fetchBook([venue, url]) {
  const start = Date.now();
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(12000),
      cache: "no-store",
      redirect: "error",
    });
    if (!res.ok)
      return { venue, start, end: Date.now(), reason: "HTTP " + res.status };
    const b = await res.json();
    return parse(venue, b, start, Date.now());
  } catch (e) {
    return {
      venue,
      start,
      end: Date.now(),
      reason: e.name === "TimeoutError" ? "timeout" : "feed error",
    };
  }
}
function compare(a, b) {
  if (a.reason || b.reason) return { reason: "rejected feed" };
  const times = [...a.times, ...b.times];
  if (
    Math.abs(a.end - b.end) > 1000 ||
    Math.max(...times) - Math.min(...times) > 1500 ||
    Math.max(a.end, b.end) - Math.min(...times) > 5000
  )
    return { reason: "unsynchronised" };
  const [low, high] = b.bid / a.ask >= a.bid / b.ask ? [a, b] : [b, a];
  return {
    reason: null,
    askVenue: low.venue,
    bidVenue: high.venue,
    displayedBTC: Math.min(low.as, high.bs),
    grossBps: 10000 * (high.bid / low.ask - 1),
  };
}
if (mode === "test") {
  const coin = {
    auction_mode: false,
    time: new Date(100000).toISOString(),
    bids: [[99, 1]],
    asks: [[100, 2]],
  };
  const kr = {
    error: [],
    result: { XXBTZUSD: { bids: [[101, 1, 100]], asks: [[102, 1, 100]] } },
  };
  const a = parse("Coinbase", coin, 100000, 100100),
    b = parse("Kraken", kr, 100000, 100200);
  assert.equal(compare(a, b).displayedBTC, 1);
  assert.ok(Math.abs(compare(a, b).grossBps - 100) < 1e-8);
  assert.equal(compare(a, { ...b, end: 102000 }).reason, "unsynchronised");
  assert.equal(parse("Kraken", kr, 106000, 106100).reason, "stale");
  assert.equal(parse("Coinbase", coin, 95000, 100100).reason, "slow");
  assert.throws(() =>
    parse("Coinbase", { ...coin, auction_mode: true }, 100000, 100100),
  );
  assert.equal(compare(a, { ...b, reason: "timeout" }).grossBps, undefined);
  console.log("Feed tests passed");
} else {
  const home = join(homedir(), ".eae-observations");
  mkdirSync(home, { recursive: true });
  const db = new DatabaseSync(join(home, "feed-audit.sqlite"));
  db.exec(
    "CREATE TABLE IF NOT EXISTS samples(t INTEGER PRIMARY KEY,a TEXT,b TEXT,reason TEXT,gross REAL)",
  );
  do {
    if (mode !== "report") {
      const [a, b] = await Promise.all(Object.entries(sources).map(fetchBook));
      const pair = compare(a, b);
      db.prepare("INSERT INTO samples VALUES(?,?,?,?,?)").run(
        Date.now(),
        JSON.stringify(a),
        JSON.stringify(b),
        pair.reason,
        pair.grossBps ?? null,
      );
      console.log({
        a,
        b,
        pair,
        afterCostsBps:
          fee !== null && !pair.reason ? pair.grossBps - fee : null,
      });
    }
    console.table(
      db
        .prepare(
          `SELECT coalesce(reason,'accepted') status,count(*) samples, max(gross) peakGrossBps,sum(gross>?) aboveCost FROM samples WHERE t>=? GROUP BY reason`,
        )
        .all(fee, Date.now() - 86400000),
    );
    if (mode !== "watch") break;
    await pause(60000);
  } while (true);
  db.close();
}
