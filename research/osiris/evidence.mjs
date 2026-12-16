// Read-only replay of durable forecast and quote rows. Never infer a fill.
export function reliability(samples) {
  return [
    ["Coinbase", "coin"],
    ["Kraken", "kraken"],
  ].map(([venue, key]) => {
    let usable = 0;
    const reasons = new Map();
    const times = [];
    for (const row of samples) {
      const ms = row[key + "Ms"];
      if (Number.isFinite(ms) && ms >= 0) times.push(ms);
      const reason = row[key];
      if (reason === null && Number.isFinite(ms) && ms >= 0) usable++;
      else
        reasons.set(
          reason || "invalid",
          (reasons.get(reason || "invalid") || 0) + 1,
        );
    }
    times.sort((a, b) => a - b);
    return {
      venue,
      attempts: samples.length,
      usable,
      p95: times[Math.ceil(0.95 * times.length) - 1] ?? null,
      reasons: [...reasons],
    };
  });
}

export function evidence(db, now) {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='forecasts'",
      )
      .get()
  )
    return [];
  const forecasts = db
    .prepare(
      "SELECT * FROM forecasts WHERE made BETWEEN ? AND ? ORDER BY made DESC, agent",
    )
    .all(now - 86400000, now);
  const first = db.prepare(
    "SELECT observed,bid,ask FROM btc_usd WHERE observed BETWEEN ? AND ? ORDER BY observed LIMIT 1",
  );
  const valid = (q) =>
    q && Number.isFinite(q.ask) && q.ask >= q.bid && q.bid > 0;
  return forecasts.map((f) => {
    const item = {
      agent: f.agent,
      made: f.made,
      side: f.prediction,
      state: "open",
      bps: null,
    };
    if (f.result === null || f.resolved > now) return item;
    if (f.result === "missing") return { ...item, state: "missing exit" };
    const entry = first.get(f.made + 20000, f.made + 120000);
    if (!valid(entry)) return { ...item, state: "missing entry" };
    const exit = first.get(f.due, Math.min(now, f.due + 120000));
    if (
      !valid(exit) ||
      exit.observed !== f.resolved ||
      exit.observed <= entry.observed ||
      (exit.ask + exit.bid) / 2 !== f.final_mid ||
      f.due !== f.made + 300000 ||
      ![1, -1].includes(f.prediction)
    )
      return { ...item, state: "inconsistent" };
    const buy = f.prediction === 1;
    const start = buy ? entry.ask : entry.bid,
      end = buy ? exit.bid : exit.ask;
    return {
      ...item,
      state: "priced",
      entry: entry.observed,
      exit: exit.observed,
      start,
      end,
      bps: (10000 * f.prediction * (end - start)) / start,
    };
  });
}
