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

export function evidence(db, now, days=1) {
  if (![1,7,30].includes(days)) throw Error("Unsupported comparison window");
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='forecasts'",
      )
      .get()
  )
    return [];
  const receipt=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='paper_receipts_v1'").get()
    ? db.prepare("SELECT * FROM paper_receipts_v1 WHERE agent=? AND sample=?") : null
  const forecasts = db
    .prepare(
      "SELECT * FROM forecasts WHERE made BETWEEN ? AND ? ORDER BY made DESC, agent",
    )
    .all(now - days * 86400000, now);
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
      sample: f.sample,
      state: "open",
      bps: null,
    };
    const saved=receipt?.get(f.agent,f.sample)
    if (f.result === null || f.resolved > now || (saved && saved.recorded>now)) return item
    item.source=saved?'receipt':'legacy replay'
    if(saved){
      const entry=first.get(f.made+20000,f.made+120000)
      const exit=first.get(f.due,Math.min(now,f.due+120000))
      const matches=(prefix,q)=> saved[prefix+'_ms']===(q?.observed??null)
       && saved[prefix+'_bid']===(q?.bid??null) && saved[prefix+'_ask']===(q?.ask??null)
      if(saved.made!==f.made||saved.side!==f.prediction||saved.outcome!==f.result||
        !matches('entry',entry)||!matches('exit',exit))return {...item,state:'inconsistent'}
    }
    if(f.result==='missing' && now<=f.due+120000)return {...item,state:'open'}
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
