// Fixed hypotheses. Do not pick a direction or a universe from the results.
export const paths = [
  ["etf-GLD", "etf-SLV"],
  ["etf-USO", "stock-XOM"],
  ["etf-TLT", "etf-QQQ"],
  ["etf-HYG", "etf-SPY"],
  ["etf-DBA", "etf-CORN"],
  ["etf-SPY", "stock-CAT"],
  ["stock-NVDA", "etf-QQQ"],
  ["etf-IEF", "etf-LQD"],
];
export const leaders = [
  ["BTC", "ETH"],
  ["ETH", "BTC"],
  ["BTC", "SOL"],
  ["ETH", "LINK"],
  ["BTC", "XRP"],
];
export function linkCalls(db, now) {
  // Pair only calls that were actually issued together. The control is
  // the target's own pre-recorded side at identical entry/exit times.
  const get = db.prepare(
    "SELECT slot,side FROM crypto_calls WHERE name=? AND made=?",
  );
  const insert = db.prepare(
    "INSERT OR IGNORE INTO lead_v1 VALUES(?,?,?,?,?,?)",
  );
  for (const [leader, target] of leaders) {
    const a = get.get(leader, now),
      b = get.get(target, now);
    if (a && b) insert.run(leader, target, b.slot, now, a.side, b.side);
  }
}
export function readLinks(db, now) {
  return db
    .prepare(
      `SELECT l.*,c.state,c.entry,c.exit,c.bps control,
 c.bps*l.side*l.baseline bps FROM lead_v1 l JOIN crypto_calls c ON
 c.name=l.target AND c.slot=l.slot AND c.made=l.made AND c.side=l.baseline
 WHERE l.made BETWEEN ? AND ? AND (c.exit IS NULL OR c.exit<=?) ORDER BY l.made DESC`,
    )
    .all(now - 7 * 86400000, now, now);
}
export function compare(signal, target, now) {
  const day = 86400000;
  const values = (bars) =>
    new Map(
      bars
        .filter((r) => r.t <= now && r.v > 0 && Number.isFinite(r.v))
        .map((r) => [r.t, r.v]),
    );
  const a = values(signal),
    b = values(target),
    marks = [];
  if (!a.size || !b.size) return { marks, gaps: 0, flat: 0 };
  const start = Math.max(Math.min(...a.keys()), Math.min(...b.keys()));
  const end = Math.max(...b.keys());
  let gaps = 0,
    flat = 0;
  for (let t = start + 7 * day; t + 7 * day <= end; t += day) {
    if (new Date(t).getUTCDay() !== 5) continue;
    const entry = b.get(t + 3 * day),
      exit = b.get(t + 7 * day);
    const side = Math.sign(a.get(t) - a.get(t - 7 * day)),
      baseline = Math.sign(b.get(t) - b.get(t - 7 * day));
    if (
      !entry ||
      !exit ||
      !Number.isFinite(side) ||
      !Number.isFinite(baseline)
    ) {
      gaps++;
      continue;
    }
    if (!side || !baseline) {
      flat++;
      continue;
    }
    const move = (10000 * (exit - entry)) / entry;
    marks.push({
      t,
      side,
      baseline,
      entry,
      exit,
      bps: side * move,
      control: baseline * move,
    });
  }
  return { marks, gaps, flat };
}
