// All monetary columns are simulated AUD cents. Version 1 fixes the policy
// at issuance. USD price ratios assume constant FX during the holding period.
export const accountPolicy = Object.freeze({
  version: 1, currency: "AUD", startingCents: 100000, maxOrderCents: 10000,
  feeBpsPerSide: 60, slippageBpsPerSide: 5, longOnly: true,
});
const names = ["Momentum v1", "Reversal v1"];
export function initAccounts(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS paper_accounts_v1(
    agent TEXT, sample INTEGER, made INTEGER, reserved INTEGER, state TEXT,
    recorded INTEGER, gross INTEGER, fees INTEGER, slip INTEGER, net INTEGER,
    balance INTEGER, PRIMARY KEY(agent,sample));
    CREATE INDEX IF NOT EXISTS paper_account_time ON paper_accounts_v1(agent,made);`);
}

export function reserve(db, agent, sample, made, side) {
  const last = db.prepare("SELECT balance,state FROM paper_accounts_v1 WHERE agent=? ORDER BY made DESC LIMIT 1").get(agent);
  if (last && !["closed","missing entry","cash"].includes(last.state)) return;
  const balance = last?.balance ?? accountPolicy.startingCents;
  const reserved = side === 1 ? Math.min(Math.floor(balance / 10), accountPolicy.maxOrderCents) : 0;
  db.prepare(`INSERT OR IGNORE INTO paper_accounts_v1(agent,sample,made,reserved,state,balance)
    VALUES(?,?,?,?,?,?)`).run(agent,sample,made,reserved,reserved ? "pending" : "cash",balance);
}

export function tradeCost(reserved, ask, bid) {
  const fee = accountPolicy.feeBpsPerSide / 10000;
  const slip = accountPolicy.slippageBpsPerSide / 10000;
  const paid = reserved / (1 + fee);
  const proceeds = paid * (bid / ask) * (1 - slip) / (1 + slip);
  const gross = Math.round(paid * (bid / ask - 1));
  const fees = Math.round((paid + proceeds) * fee);
  const net = Math.round(proceeds * (1 - fee)) - reserved;
  return { gross, fees, slip: gross - fees - net, net };
}

export function settleAccount(db, f, entry, exit, now) {
  const order = db.prepare("SELECT * FROM paper_accounts_v1 WHERE agent=? AND sample=? AND state='pending'").get(f.agent,f.sample);
  if (!order) return;
  const valid = q => q.bid > 0 && q.ask >= q.bid && Number.isFinite(q.ask);
  let state = !entry ? "missing entry" : !exit ? "missing exit" : "closed";
  if (f.prediction !== 1 || order.made !== f.made || (entry && !valid(entry)) || (exit && !valid(exit))) state = "invalid";
  const result = state === "closed" ? tradeCost(order.reserved,entry.ask,exit.bid) : null;
  db.prepare(`UPDATE paper_accounts_v1 SET state=?,recorded=?,gross=?,fees=?,slip=?,net=?,balance=?
    WHERE agent=? AND sample=?`).run(state,now,result?.gross ?? null,result?.fees ?? null,
      result?.slip ?? null,result?.net ?? null,order.balance + (result?.net ?? 0),f.agent,f.sample);
}

export function accounts(db, now) {
  const ready = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='paper_accounts_v1'").get();
  const history = ready && db.prepare(`SELECT a.*,r.entry_ms,r.exit_ms,r.entry_ask,r.exit_bid,
    r.side,r.made AS issued,r.recorded AS saved,r.entry_bid,r.exit_ask,
    q.bid AS eb,q.ask AS ea,q.observed AS et,z.bid AS xb,z.ask AS xa,z.observed AS xt
    FROM paper_accounts_v1 a LEFT JOIN paper_receipts_v1 r USING(agent,sample)
    LEFT JOIN btc_usd q ON q.observed=(SELECT min(observed) FROM btc_usd WHERE observed BETWEEN a.made+20000 AND a.made+120000)
    LEFT JOIN btc_usd z ON z.observed=(SELECT min(observed) FROM btc_usd WHERE observed BETWEEN a.made+300000 AND a.made+420000)
    WHERE a.agent=? AND a.made<=? ORDER BY a.made`);
  const agents = names.map(agent => {
    let balance = accountPolicy.startingCents, peak = balance, drawdown = 0;
    let closed = 0, wins = 0, missed = 0, cash = 0, fees = 0, slip = 0, gross = 0;
    let held = 0, state = "waiting";
    const ledger = [];
    if (ready) for (const a of history.iterate(agent, now)) {
      state = "active";
      if (a.state === "cash") { cash++; continue; }
      held = a.reserved;
      if (a.state === "pending" || a.recorded > now) { state = "pending"; break; }
      const expectedState = a.et == null ? "missing entry" : a.xt == null ? "missing exit" : "closed";
      const matches = a.state === expectedState &&
        held === Math.min(Math.floor(balance / 10),accountPolicy.maxOrderCents) &&
        a.saved === a.recorded && a.issued === a.made && a.side === 1 &&
        a.et === a.entry_ms && a.ea === a.entry_ask && a.eb === a.entry_bid &&
        a.xt === a.exit_ms && a.xb === a.exit_bid && a.xa === a.exit_ask;
      const result = a.et != null && a.xt != null ? tradeCost(held,a.ea,a.xb) : null;
      if (!matches || (!result && [a.net,a.fees,a.slip,a.gross].some(v => v !== null)) ||
          a.balance !== balance + (a.net ?? 0) ||
          (a.state === "closed" && (!result || Object.keys(result).some(k => result[k] !== a[k])))) {
        state = "audit failed"; break;
      }
      ledger.push({ sample:a.sample, made:a.made, state:a.state, reserved:held, entry:a.et,
        exit:a.xt, ask:a.ea, bid:a.xb, gross:a.gross, fees:a.fees, slip:a.slip, net:a.net, balance:a.balance });
      if (a.state !== "closed") {
        missed++;
        if (a.state !== "missing entry") { state = "missing exit"; break; }
      } else {
        balance = a.balance;
        peak = Math.max(peak,balance);
        drawdown = Math.max(drawdown,1-balance/peak);
        closed++;
        if (a.net > 0) wins++;
        fees += a.fees; slip += a.slip; gross += a.gross;
      }
      held = 0;
    }
    return { agent, state, closed, wins, missed, cash, held, balance, net:balance-accountPolicy.startingCents,
      gross, fees, slip, drawdown, ledger:ledger.slice(-50).reverse() };
  });
  return { schema:"eae.paper.v1", researchOnly:true, policy:accountPolicy, agents };
}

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
