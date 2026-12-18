// Public filings and aggregate flight counts. No aircraft or passenger identifiers.
export const forms = {
  stake: ["SCHEDULE 13D", "Ownership disclosure"],
  offer: ["425", "Combination communication"],
  register: ["S-4", "Registration statement"],
  prelim: ["PREM14A", "Preliminary merger proxy"],
  proxy: ["DEFM14A", "Definitive merger proxy"],
};
export const filings = Object.entries(forms).map(([id, [form]]) => [
  id,
  "SEC " + form,
  "Deals",
  30,
  "https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=" +
    encodeURIComponent(form) +
    "&count=40&output=atom",
]);
export function filing(id, name) {
  const m = /^(.+?) - (.+) \((\d{10})\) \((Subject|Filer|Filed by)\)$/.exec(
    name,
  );
  if (!m || !forms[id] || m[1].replace(/\/A$/, "") !== forms[id][0]) return;
  if (m[4] === "Filed by" || (id === "stake" && m[4] !== "Subject")) return;
  return { company: m[2], cik: m[3], form: m[1], stage: forms[id][1] };
}
const day = 86400000;
export const scoringPolicy = Object.freeze({
  cryptoRoundTripBps: 15,
  predictionExtraCostCents: 0.5,
  minimumScored: 30,
  confidenceZ: 1.96,
});

// Descriptive uncertainty for forward observations. This is deliberately
// separate from trade promotion and never substitutes missing outcomes.
export function estimate(n, mean, squares, cost = 0) {
  if (!(n > 0) || !Number.isFinite(mean) || !Number.isFinite(squares))
    return {
      n: 0,
      mean: null,
      cost,
      net: null,
      lower: null,
      upper: null,
      state: "collecting",
    };
  const variance = n > 1 ? Math.max(0, (squares - n * mean * mean) / (n - 1)) : null;
  const margin = variance === null ? null : scoringPolicy.confidenceZ * Math.sqrt(variance / n);
  const lower = margin === null ? null : mean - cost - margin;
  const upper = margin === null ? null : mean - cost + margin;
  const state = n < scoringPolicy.minimumScored
    ? "collecting"
    : lower > 0
      ? "bounded-positive"
      : upper < 0
        ? "bounded-negative"
        : "inconclusive";
  return { n, mean, cost, net: mean - cost, lower, upper, state };
}

export function outcomeEvidence(rows, cost = scoringPolicy.predictionExtraCostCents) {
  const marked = rows.filter(
    (r) => r.state === "marked" && [1, -1].includes(r.signal) &&
      Number.isFinite(r.pnlA) && Number.isFinite(r.pnlB),
  );
  const values = (follow) => marked.map((r) => {
    const chooseA = follow ? r.signal === 1 : r.signal === -1;
    return 100 * (chooseA ? r.pnlA : r.pnlB);
  }).filter(Number.isFinite);
  const score = (xs) => estimate(
    xs.length,
    xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null,
    xs.reduce((a, b) => a + b * b, 0),
    cost,
  );
  return { follow: score(values(true)), reverse: score(values(false)) };
}
export function dealWatch(rows) {
  const records = rows
    .map((r) => ({ ...r, ...filing(r.id, r.name) }))
    .filter((x) => x.cik)
    .sort((a, b) => b.t - a.t);
  return records.map((x) => {
    const prior = records.find(
      (p) =>
        p.cik === x.cik &&
        p.id === "stake" &&
        p.seen < x.seen &&
        p.t < x.t &&
        p.t >= x.t - 90 * day &&
        !p.seed &&
        p.seen < x.t,
    );
    return {
      ...x,
      prior: x.id !== "stake" && !x.seed && prior ? prior.link : null,
    };
  });
}
export function flightRows(body, add) {
  const head = body[0];
  if (head?.[0] !== "Entity" || head[2] !== "Day" || head[4] !== "Flights")
    throw Error("flight format");
  for (const r of body.slice(1)) {
    if (
      typeof r[0] !== "string" ||
      !r[0].trim() ||
      !/^\d{4}-\d\d-\d\d$/.test(r[2]) ||
      !/^\d+$/.test(String(r[4]).trim())
    )
      continue;
    const t = Date.parse(r[2]);
    if (Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === r[2])
      add(r[0].trim(), t, Number(r[4]), "flights");
  }
}
export function airports(records) {
  const result = [];
  for (const [name, rows] of Object.entries(
    Object.groupBy(records, (r) => r.name),
  )) {
    const values = new Map(rows.map((r) => [r.t, r.v])),
      t = Math.max(...values.keys());
    const past = Array.from({ length: 8 }, (_, j) =>
      values.get(t - (j + 1) * 7 * day),
    )
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    if (past.length !== 8) continue;
    const base = (past[3] + past[4]) / 2;
    if (base > 0)
      result.push({
        name,
        t,
        value: values.get(t),
        base,
        change: 100 * (values.get(t) / base - 1),
      });
  }
  return result.sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
}

export function corr(rows) {
  if (rows.length < 30) return null;
  let x = 0,
    y = 0,
    xx = 0,
    yy = 0,
    xy = 0,
    n = 0;
  for (const [a, b] of rows) {
    n++;
    const dx = a - x,
      dy = b - y;
    x += dx / n;
    y += dy / n;
    xx += dx * (a - x);
    yy += dy * (b - y);
    xy += dx * (b - y);
  }
  return xx > 0 && yy > 0
    ? Math.max(-1, Math.min(1, xy / Math.sqrt(xx * yy)))
    : null;
}
// Anchor to a common calendar. Missing prices invalidate adjoining returns.
// For the delayed test both slices end before the next unavailable return.
export function scan(series, clock = "daily") {
  const names = [...series.keys()].sort();
  const times = [
    ...new Set([...series.values()].flatMap((rows) => rows.map((r) => r.t))),
  ]
    .sort((a, b) => a - b)
    .slice(-122);
  const changes = new Map(
    names.map((name) => {
      const values = new Map(series.get(name).map((r) => [r.t, r.v]));
      return [
        name,
        times.slice(1).map((t, i) => {
          const gap = t - times[i],
            a = values.get(times[i]),
            b = values.get(t);
          if (
            !(a > 0 && b > 0) ||
            (clock === "daily"
              ? gap > 4 * day
              : gap < 10 * 60000 || gap > 25 * 60000)
          )
            return null;
          return b / a - 1;
        }),
      ];
    }),
  );
  const pairs = [];
  for (const a of names)
    for (const b of names) {
      if (a === b) continue;
      const x = changes.get(a),
        y = changes.get(b);
      const valid = (rows) =>
        rows.filter((pair) => pair.every(Number.isFinite));
      const lag = x.slice(0, -1).map((v, k) => [v, y[k + 1]]);
      const same = x.map((v, k) => [v, y[k]]);
      const recent = valid(lag.slice(-60)),
        past = valid(lag.slice(-120, -60)),
        sync = valid(same.slice(-60));
      pairs.push({
        a,
        b,
        n: recent.length,
        prevN: past.length,
        sameN: sync.length,
        lag: corr(recent),
        previous: corr(past),
        same: corr(sync),
      });
    }
  return { clock, end: times.at(-1) ?? null, names, pairs };
}

// Match outcome labels exactly across polls, including non-YES/NO events.
// Complementary prices approximate the opposite leg. No settlement inference.
export function book(text, now) {
  const quotes = new Map();
  for (const m of JSON.parse(text)) {
    if (
      !/^\d+$/.test(m.id) ||
      m.active !== true ||
      m.closed !== false ||
      m.acceptingOrders !== true ||
      typeof m.question !== "string"
    )
      continue;
    let labels;
    try {
      labels = JSON.parse(m.outcomes);
    } catch {
      continue;
    }
    if (
      !Array.isArray(labels) ||
      labels.length !== 2 ||
      labels.some(
        (x) => typeof x !== "string" || !x.trim() || x.length > 120,
      ) ||
      labels[0] === labels[1]
    )
      continue;
    const t = Date.parse(m.updatedAt),
      end = Date.parse(m.endDate),
      bid = Number(m.bestBid),
      ask = Number(m.bestAsk);
    if (!(
      t <= now &&
      now - t <= 1800000 &&
      end > now &&
      bid > 0 &&
      bid <= ask &&
      ask < 1
    ))
      continue;
    const id = String(m.id);
    quotes.set(id, {
      id,
      t,
      end,
      bid,
      ask,
      title: m.question.slice(0, 240),
      labels: JSON.stringify(labels),
    });
  }
  return quotes;
}
export function init(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS event_books_v1(series TEXT PRIMARY KEY, seen INTEGER, books TEXT);
    CREATE TABLE IF NOT EXISTS event_poll_v1(series TEXT,t INTEGER,error TEXT,returned INTEGER,
      valid INTEGER,eligible INTEGER,partial INTEGER,PRIMARY KEY(series,t));
    CREATE TABLE IF NOT EXISTS event_orders_v1(agent TEXT, made INTEGER, state TEXT,
      receipt TEXT, PRIMARY KEY(agent,made));
    CREATE INDEX IF NOT EXISTS event_states ON event_orders_v1(agent,state,made);`);
  db.exec(`CREATE TABLE IF NOT EXISTS outcomes_v1(
 id TEXT, made INTEGER, title TEXT, labels TEXT, signal INTEGER, ref INTEGER,
 state TEXT, entered INTEGER, costA REAL,costB REAL,closed INTEGER, pnlA REAL,pnlB REAL,
 PRIMARY KEY(id,made));
 CREATE INDEX IF NOT EXISTS outcome_state ON outcomes_v1(state,made);
 CREATE TABLE IF NOT EXISTS scan_v1(made INTEGER,a TEXT,b TEXT,r REAL,n INTEGER,side INTEGER,control INTEGER,PRIMARY KEY(made,a,b));
 CREATE INDEX IF NOT EXISTS calls_by_made ON crypto_calls(made,name);
 CREATE TABLE IF NOT EXISTS prior_v1(id TEXT PRIMARY KEY, labels TEXT, t INTEGER, seen INTEGER, mid REAL);`);
}
export function advanceBook(db, quotes, now) {
  const minute = 60000;
  const update = db.prepare(
    "UPDATE outcomes_v1 SET state=?,entered=?,costA=?,costB=?,closed=?,pnlA=?,pnlB=?,ref=? WHERE id=? AND made=?",
  );
  const active = new Set();
  for (const row of db
    .prepare("SELECT * FROM outcomes_v1 WHERE state IN ('waiting','open')")
    .all()) {
    active.add(row.id);
    const q = quotes.get(row.id),
      wait = row.state === "waiting",
      elapsed = now - (wait ? row.made : row.entered);
    if (elapsed > (wait ? 35 : 90) * minute) {
      update.run(
        wait ? "missing entry" : "missing exit",
        row.entered,
        row.costA,
        row.costB,
        now,
        null,
        null,
        row.ref,
        row.id,
        row.made,
      );
      continue;
    }
    if (
      !q ||
      q.labels !== row.labels ||
      q.t <= row.ref ||
      q.t <= (wait ? row.made : row.entered) ||
      elapsed < (wait ? 10 : 60) * minute
    )
      continue;
    if (wait)
      update.run(
        "open",
        now,
        q.ask,
        1 - q.bid,
        null,
        null,
        null,
        q.t,
        row.id,
        row.made,
      );
    else
      update.run(
        "marked",
        row.entered,
        row.costA,
        row.costB,
        now,
        q.bid - row.costA,
        1 - q.ask - row.costB,
        q.t,
        row.id,
        row.made,
      );
  }
  const prior = db.prepare("SELECT * FROM prior_v1 WHERE id=?");
  const save = db.prepare("INSERT OR REPLACE INTO prior_v1 VALUES(?,?,?,?,?)");
  const insert = db.prepare(
    "INSERT OR IGNORE INTO outcomes_v1(id,made,title,labels,signal,ref,state) VALUES(?,?,?,?,?,?,'waiting')",
  );
  for (const q of quotes.values()) {
    const last = prior.get(q.id),
      mid = (q.bid + q.ask) / 2;
    if (last && last.t >= q.t) continue;
    if (
      last &&
      !active.has(q.id) &&
      last.labels === q.labels &&
      now - last.seen >= 10 * minute &&
      now - last.seen <= 35 * minute &&
      q.end - now >= 125 * minute
    ) {
      insert.run(q.id, now, q.title, q.labels, Math.sign(mid - last.mid), q.t);
    }
    save.run(q.id, q.labels, q.t, now, mid);
  }
  db.prepare("DELETE FROM prior_v1 WHERE seen<?").run(now - day);
}
export function research(db, now, prices, news) {
  const flights = db
    .prepare(
      "SELECT name,t,v FROM items WHERE id='airports' AND seen<=? AND t BETWEEN ? AND ?",
    )
    .all(now, now - 100 * day, now);
  const crypto = cryptoPanel(db, now);
  const stocks = new Map(
    [...prices]
      .filter(([, rows]) => rows.length)
      .map(([id, rows]) => [id.split("-")[1], rows]),
  );
  const outcomes = db
    .prepare(
      "SELECT * FROM outcomes_v1 WHERE made BETWEEN ? AND ? AND (closed IS NULL OR closed<=?) ORDER BY made DESC",
    )
    .all(now - 7 * day, now, now);
  const forward = pairSummary(db, now);
  return {
    forward,
    eventPaper: eventAccounts(db, now),
    flights: airports(flights),
    deals: dealWatch(news.filter((r) => r.group === "Deals")),
    scans: [scan(stocks), scan(crypto, "crypto")],
    outcomes,
    scoring: {
      policy: scoringPolicy,
      cryptoScreen: {
        method: "paired-block-sign-v1",
        family: forward.length,
        flagged: forward.filter(p => p.screen.state === "review").length,
        collecting: forward.filter(p => p.screen.state === "collecting").length,
        promotionAllowed: false,
      },
      prediction: outcomeEvidence(outcomes),
    },
  };
}

// Public event books. All monetary fields are simulated USD cents.
export const venues = {
  KXHIGHNY: ["New York high", "KNYC", "America/New_York", "CLINYC"],
  KXHIGHCHI: ["Chicago high", "KMDW", "America/Chicago", "CLIMDW"],
  KXNBAGAME: ["NBA winner"],
  KXBTC: ["Bitcoin range"],
};
export const eventFeeds = Object.entries(venues).map(([id,[label]]) => [
  id, "Kalshi · " + label, "Event books", 10,
  "https://api.elections.kalshi.com/trade-api/v2/markets?limit=100&status=open&series_ticker=" + id,
]);
const minute = 60000;
const rules = Object.freeze({ currency:"USD", start:100000, cap:2000, maxSize:50,
  slip:1, feeFactor:0.07, maxSpread:4, stop:0.1, maxLosses:3 });
const strategies = id => venues[id][1] ? ["Follow","Fade","Depth","Station"] : ["Follow","Fade","Depth"];
const fee = (n,p) => Math.ceil(7*n*p*(100-p)/10000);
const price = v => typeof v === "string" && /^0\.\d{2}0{0,2}$/.test(v) ? Number(v.slice(2,4)) : NaN;
const size = v => typeof v === "string" && /^\d{1,9}(\.\d{1,2})?$/.test(v) ? Math.floor(Number(v)) : 0;

export function eventBooks(id, body, now) {
  const quotes = new Map();
  if (!Object.hasOwn(venues,id) || !Array.isArray(body?.markets)) throw Error("invalid event feed");
  for (const m of body.markets) {
    const close = Date.parse(m?.close_time), key = m?.ticker;
    if (m?.status !== "active" || m.market_type !== "binary" || m.result ||
        typeof key !== "string" || !key.startsWith(id+"-") || !/^[A-Z0-9.-]{4,100}$/.test(key) ||
        !(close > now) || !(Date.parse(m.open_time) <= now) || m.notional_value_dollars !== "1.0000") continue;
    const bid=price(m.yes_bid_dollars), ask=price(m.yes_ask_dollars);
    const bids=size(m.yes_bid_size_fp), asks=size(m.yes_ask_size_fp);
    if (!(bid>0 && bid<ask && ask<100 && bids && asks &&
        bid+price(m.no_ask_dollars)===100 && ask+price(m.no_bid_dollars)===100)) continue;
    if (quotes.has(key)) throw Error("duplicate ticker");
    quotes.set(key,{ key, close, bid, ask, bids, asks,
      title:String(m.title || key).slice(0,160), strike:m.strike_type,
      low:m.floor_strike, high:m.cap_strike,
      station:!!venues[id][3] && String(m.rules_primary).includes("("+venues[id][3]+")"),
      event:m.event_ticker });
  }
  return quotes;
}

function stationSignal(db,id,now) {
  const [,code,timeZone]=venues[id];
  const obs=db.prepare("SELECT t,v,seen FROM items WHERE id='thermo' AND name=? AND t BETWEEN ? AND ? AND seen<=? ORDER BY t DESC LIMIT 1")
    .get(code+" temperature",now-75*minute,now,now);
  if (!obs || !Number.isFinite(obs.v)) return;
  const fmt=new Intl.DateTimeFormat("en-US",{timeZone,year:"2-digit",month:"short",day:"2-digit"});
  const stamp=t=>Object.fromEntries(fmt.formatToParts(t).map(x=>[x.type,x.value]));
  const key=t=>{const d=stamp(t);return id+"-"+d.year+d.month.toUpperCase()+d.day};
  if (key(obs.t)!==key(now)) return;
  return {code, t:obs.t, seen:obs.seen, fahrenheit:obs.v*1.8+32, event:key(now)};
}

const supportsSide=(book,side)=>side==="YES"?book.bids>=2*book.asks:book.asks>=2*book.bids;
function candidate(q,old,style,obs) {
  if (q.ask-q.bid>rules.maxSpread || old.close!==q.close || old.ask-old.bid>rules.maxSpread ||
      old.event!==q.event || old.low!==q.low || old.high!==q.high || old.strike!==q.strike) return;
  const change=(q.bid+q.ask-old.bid-old.ask)/2;
  let side;
  if (style==="Station") {
    if (!obs || !q.station || q.event!==obs.event) return;
    if (q.strike==="greater" && Number.isFinite(q.low) && obs.fahrenheit>=q.low+2) side="YES";
    else if (["less","between"].includes(q.strike) && Number.isFinite(q.high) && obs.fahrenheit>=q.high+2) side="NO";
    else return;
  } else {
    if (Math.abs(change)<3) return;
    side=(change>0)===(style!=="Fade") ? "YES" : "NO";
    if(style==="Depth" && (!supportsSide(old,side)||!supportsSide(q,side))) return;
  }
  const ask=side==="YES"?q.ask:100-q.bid;
  if (ask<5 || ask>90) return;
  return { key:q.key,side,change, previous:old, signal:q, obs,
    rank:style==="Station"?100-ask:Math.abs(change)-(q.ask-q.bid) };
}

// A successful HTTP response can still contain no usable prices. Keep this
// receipt in the same transaction as the book and the agent decisions.
export function recordEventPoll(db,id,now,quotes,error,receipt){
  const valid=error?[]:[...quotes.values()];
  const eligible=valid.filter(q=>q.close-now>=90*minute &&
    q.ask-q.bid<=rules.maxSpread &&
    [q.ask,100-q.bid].some(p=>p>=5&&p<=90));
  db.prepare("INSERT INTO event_poll_v1 VALUES(?,?,?,?,?,?,?)").run(
    id,now,error,receipt?.returned??null,valid.length,eligible.length,
    receipt?.partial==null?null:Number(receipt.partial));
}

function eventQuality(db,now){
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='event_poll_v1'").get())return [];
  const read=db.prepare(`SELECT count(*) attempts,count(error) errors,
    count(CASE WHEN valid>0 THEN 1 END) priced,
    count(CASE WHEN eligible>0 THEN 1 END) usable,
    count(CASE WHEN partial=1 THEN 1 END) partial,
    max(CASE WHEN eligible>0 THEN t END) lastUsable
    FROM event_poll_v1 WHERE series=? AND t>? AND t<=?`);
  return Object.keys(venues).map(id=>({id,label:venues[id][0],
    ...read.get(id,now-day,now)}));
}

// Reprice the recorded side against the original displayed size. This checks
// internal consistency, not exchange execution or the integrity of the source.
function validEventOrder(t,id,style,made){
  const yes=t.side==="YES", q=t.signal;
  if(t.made!==made || (!yes && t.side!=="NO") || !t.key?.startsWith(id+"-") ||
    !Number.isSafeInteger(t.priorTime) || made-t.priorTime<5*minute ||
    made-t.priorTime>20*minute || !(q?.close>=made+90*minute))return false;
  const same=b=>b?.key===t.key && b.close===q.close && b.event===q.event &&
    b.low===q.low && b.high===q.high && b.strike===q.strike &&
    [b.bid,b.ask,b.bids,b.asks].every(Number.isSafeInteger) &&
    b.bids>0 && b.asks>0 && b.bid>0 && b.bid<b.ask && b.ask<100;
  if(!same(q)||!same(t.previous))return false;
  const pick=candidate(q,t.previous,style,t.obs);
  if(!pick || pick.side!==t.side || pick.change!==t.change)return false;
  if(style==="Station" && !(Number.isFinite(t.obs?.fahrenheit) && t.obs.code===venues[id][1] &&
    t.obs.t<=t.obs.seen && t.obs.seen<=made && made-t.obs.t<=75*minute))return false;
  if(t.state==="waiting"||t.state==="missed entry"){
    return t.entry==null && t.entered==null && t.net==null && t.exit==null &&
      (t.state==="waiting"?t.finished==null:Number.isSafeInteger(t.finished)&&t.finished-made>20*minute);
  }
  const a=t.entry;
  if(!same(a)||!Number.isSafeInteger(t.entered)||t.entered-made<5*minute||t.entered-made>20*minute||
     a.ask-a.bid>rules.maxSpread||(style==="Depth"&&!supportsSide(a,t.side)))return false;
  const buy=(yes?a.ask:100-a.bid)+rules.slip;
  if(buy<6 || buy>91 || buy>(yes?q.ask:100-q.bid)+3)return false;
  let n=Math.min(rules.maxSize,yes?a.asks:a.bids,Math.floor(rules.cap/buy));
  while(n && n*buy+fee(n,buy)>rules.cap)n--;
  if(!n||n!==t.qty||t.entryFee!==fee(n,buy)||t.paid!==n*buy+t.entryFee)return false;
  if(t.state==="open"||t.state==="missing exit")
    return t.exit==null && t.net==null && (t.state==="open"?t.finished==null:
      Number.isSafeInteger(t.finished)&&t.finished-t.entered>60*minute);
  const b=t.exit;
  if(t.state!=="closed"||!same(b)||!Number.isSafeInteger(t.finished)||
     t.finished-t.entered<30*minute||t.finished-t.entered>60*minute||
     (yes?b.bids:b.asks)<n)return false;
  const sell=(yes?b.bid:100-b.ask)-rules.slip;
  return sell>=0 && t.exitFee===fee(n,sell) && t.net===n*sell-t.exitFee-t.paid;
}

function eventHistory(db,agent,now) {
  const [id,style]=agent.split(" ");
  const events=new Set();
  let auditFailureAt=null, contracts=0, stressWins=0;
  const rows=db.prepare("SELECT made,state,receipt FROM event_orders_v1 WHERE agent=? AND made<=? ORDER BY made").all(agent,now);
  let balance=rules.start, peak=balance, drawdown=0, closed=0, missed=0, fees=0, slip=0, wins=0, held=0, losses=0;
  const ledger=[];
  for (const r of rows) {
    let t;
    try{
      t=JSON.parse(r.receipt);
      if(t.state!==r.state || !["waiting","open","missed entry","missing exit","closed"].includes(r.state))throw Error("state mismatch");
      if (t.entered>now) for(const k of ["entered","entry","qty","paid","entryFee","state"]) delete t[k];
      if (t.finished>now) for(const k of ["finished","exit","net","exitFee","state"]) delete t[k];
      t.state ??= t.entered ? "open" : "waiting";
      delete t.stressNet;
      if(!validEventOrder(t,id,style,r.made) || (ledger.length &&
        (!["closed","missed entry"].includes(ledger.at(-1).state) ||
         ledger.at(-1).finished>=r.made || drawdown>=rules.stop || losses>=rules.maxLosses)))
        throw Error("receipt mismatch");
    }catch{
      auditFailureAt=r.made;
      break;
    }
    ledger.push(t);
    if (t.state==="closed") {
      contracts+=t.qty;
      t.stressNet=t.net-2*t.qty;
      stressWins+=Number(t.stressNet>0);
      if(t.signal.event)events.add(t.signal.event);
      balance+=t.net; closed++; wins+=Number(t.net>0);
      fees+=t.entryFee+t.exitFee; slip+=2*t.qty*rules.slip;
      peak=Math.max(peak,balance); drawdown=Math.max(drawdown,1-balance/peak);
      losses=t.net<0?losses+1:0;
    } else if (t.state==="missed entry") missed++;
    else held=t.paid??rules.cap;
  }
  const latest=ledger.at(-1);
  const auditFailed=auditFailureAt!==null;
  const state=auditFailed?"audit failed":latest && !["closed","missed entry"].includes(latest.state) ? latest.state :
    drawdown>=rules.stop || losses>=rules.maxLosses ? "paused" : "scanning";
  return {agent,label:venues[id][0],state,balance:auditFailed?null:balance,held,closed,missed,wins,fees,slip,drawdown,net:auditFailed?null:balance-rules.start,
    auditFailureAt,contracts,distinctEvents:events.size,stressWins,
    stressNet:closed&&!auditFailed?balance-rules.start-2*contracts:null,
    ledger:ledger.slice(-20).reverse()};
}

export function eventAccounts(db,now) {
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='event_orders_v1'").get())
    return {schema:"eae.events.v1",researchOnly:true,rules,agents:[]};
  const agents=Object.keys(venues).flatMap(id=>strategies(id).map(style=>eventHistory(db,id+" "+style,now)));
  return {schema:"eae.events.v1",researchOnly:true,rules,agents,quality24h:eventQuality(db,now),
    costTest:{id:"event-extra-cost-v1",extraCentsPerContractPerSide:1,fixedQuantity:true}};
}

export function advanceEvents(db,id,quotes,now) {
  const prior=db.prepare("SELECT * FROM event_books_v1 WHERE series=?").get(id);
  if (prior && prior.seen>=now) return;
  const old=prior && now-prior.seen>=5*minute && now-prior.seen<=20*minute ?
    new Map(JSON.parse(prior.books)) : new Map();
  const save=db.prepare("INSERT INTO event_orders_v1 VALUES(?,?,?,?) ON CONFLICT(agent,made) DO UPDATE SET state=excluded.state,receipt=excluded.receipt");
  for(const style of strategies(id)){
    const agent=id+" "+style, wallet=eventHistory(db,agent,now);
    if (wallet.state==="audit failed" || wallet.state==="paused" || wallet.state==="missing exit") continue;
    let t=wallet.ledger[0];
    if (wallet.state==="scanning") {
      const obs=style==="Station"?stationSignal(db,id,now):undefined;
      if(style==="Station" && (!obs || (t?.obs && t.obs.t>=obs.t))) continue;
      const picks=[];
      for(const q of quotes.values()){
        if (!old.has(q.key) || q.close-now<90*minute) continue;
        const pick=candidate(q,old.get(q.key),style,obs);
        if(pick)picks.push(pick);
      }
      picks.sort((a,b)=>b.rank-a.rank || a.key.localeCompare(b.key));
      if (!picks.length) continue;
      t={...picks[0],priorTime:prior.seen,made:now,state:"waiting"};
    } else {
      const wait=t.state==="waiting", elapsed=now-(wait?t.made:t.entered);
      const q=quotes.get(t.key), yes=t.side==="YES";
      if(elapsed>(wait?20:60)*minute){
        t.state=wait?"missed entry":"missing exit";t.finished=now;
      } else if(!q || q.close!==t.signal.close || q.event!==t.signal.event ||
        q.low!==t.signal.low || q.high!==t.signal.high || q.strike!==t.signal.strike ||
        elapsed<(wait?5:30)*minute) continue;
      else if(wait){
        if(style==="Depth" && !supportsSide(q,t.side)) continue;
        const p=(yes?q.ask:100-q.bid)+rules.slip;
        if(q.ask-q.bid>rules.maxSpread || p>91 || p<6 ||
          p>(yes?t.signal.ask:100-t.signal.bid)+3) continue;
        let n=Math.min(rules.maxSize,yes?q.asks:q.bids,Math.floor(rules.cap/p));
        while(n && n*p+fee(n,p)>rules.cap)n--;
        if(!n)continue;
        Object.assign(t,{state:"open",entry:q,entered:now,qty:n,entryFee:fee(n,p),paid:n*p+fee(n,p)});
      } else {
        const p=(yes?q.bid:100-q.ask)-rules.slip;
        if((yes?q.bids:q.asks)<t.qty || p<0)continue;
        const exitFee=fee(t.qty,p);
        Object.assign(t,{state:"closed",exit:q,finished:now,exitFee,net:t.qty*p-exitFee-t.paid});
      }
    }
    save.run(agent,t.made,t.state,JSON.stringify(t));
  }
  db.prepare("INSERT OR REPLACE INTO event_books_v1 VALUES(?,?,?)").run(id,now,JSON.stringify([...quotes]));
}

// Freeze every eligible lead/target hypothesis before any target entry.
// Reuse the existing delayed reference marks, including its missing-window rules.
export function cryptoPanel(db, now, exclusive = false) {
  const op = exclusive ? "<" : "<=";
  const rows = db
    .prepare(
      "SELECT name,t,v FROM items WHERE id='bulk' AND t>=? AND t" +
        op +
        "? AND seen" +
        op +
        "? ORDER BY t",
    )
    .all(now - 3 * day, now, now);
  return new Map(Object.entries(Object.groupBy(rows, (r) => r.name)));
}
export function registerPairs(db, now) {
  const calls = new Map(
    db
      .prepare("SELECT name,side FROM crypto_calls WHERE made=?")
      .all(now)
      .map((x) => [x.name, x.side]),
  );
  if (calls.size < 2) return;
  const history = scan(cryptoPanel(db, now, true), "crypto");
  const add = db.prepare("INSERT OR IGNORE INTO scan_v1 VALUES(?,?,?,?,?,?,?)");
  for (const p of history.pairs) {
    if (!calls.has(p.a) || !calls.has(p.b) || p.lag === null || p.lag === 0)
      continue;
    add.run(
      now,
      p.a,
      p.b,
      p.lag,
      p.n,
      Math.sign(p.lag) * calls.get(p.a),
      calls.get(p.b),
    );
  }
}
// Exact one-sided binomial tail for at most 28 complete six-hour blocks.
// Treat zero and incomplete blocks as non-wins. Independence between
// blocks remains an assumption. This screen is exploratory at each snapshot.
export function blockScreen(blocks, family) {
  let netWins = 0, pairedWins = 0, complete = 0, scored = 0;
  let total = 0, edge = 0;
  const cost = scoringPolicy.cryptoRoundTripBps;
  for (const b of blocks) {
    if (b.n !== b.valid || !Number.isFinite(b.lead) || !Number.isFinite(b.control)) continue;
    complete++;
    scored += b.n;
    total += b.lead - cost * b.n;
    edge += b.lead - b.control;
    if (b.lead > cost * b.n) netWins++;
    if (b.lead > b.control) pairedWins++;
  }
  const n = blocks.length;
  const wins = Math.min(netWins, pairedWins);
  let term = 2 ** -n, tail = 0;
  for (let k = 0; k <= n; k++) {
    if (k >= wins) tail += term;
    term *= (n - k) / (k + 1);
  }
  // Intersection-union test requires both hurdles. Adjust across all
  // registered pairs before applying any display filter.
  const adjusted = n ? Math.min(1, tail * family) : null;
  const state = complete < 12 || scored < scoringPolicy.minimumScored
    ? "collecting"
    : adjusted <= 0.05 && total > 0 && edge > 0 ? "review" : "unconfirmed";
  return { blocks: n, complete, scored, netWins, pairedWins, family, adjusted,
    netBps: scored ? total / scored : null, edgeBps: scored ? edge / scored : null, state };
}

function closedBlocks(db, now) {
  const span = day / 4;
  // Hours 4 and 5 are reserved so even a 100-minute delayed mark
  // from an hourly call made at :19 can finish inside its own block.
  const rows = db.prepare(`
    WITH calls AS (
      SELECT p.a,p.b,p.made, (p.made / 21600000) * 21600000 AS start,
        CASE WHEN c.state='marked' AND typeof(c.bps) IN ('integer','real')
          AND p.side IN (-1,1) AND p.control IN (-1,1)
          AND c.entry BETWEEN p.made+600000 AND p.made+1200000
          AND c.exit BETWEEN c.entry+3600000 AND c.entry+4800000
          THEN c.bps END AS mark, p.side*p.control AS sign
      FROM scan_v1 p LEFT JOIN crypto_calls c
        ON p.made=c.made AND p.b=c.name AND p.control=c.side
      WHERE p.made BETWEEN ? AND ? AND p.made % 21600000 < 14400000
    )
    SELECT a,b,start,count(*) n,count(mark) valid,sum(mark*sign) lead,sum(mark) control
    FROM calls WHERE start>=? AND start+21600000<=?
    GROUP BY a,b,start
  `).all(now - 28 * span, now, now - 28 * span, now);
  return Map.groupBy(rows, r => JSON.stringify([r.a, r.b]));
}

export function pairSummary(db, now) {
  const blocks = closedBlocks(db, now);
  const pairs = db
    .prepare(
      `SELECT p.a,p.b,count(*) calls,count(CASE WHEN c.state='marked' THEN c.bps END) scored,
 sum(CASE WHEN c.state='pending' THEN 1 ELSE 0 END) pending,
 sum(CASE WHEN c.state LIKE 'missing%' THEN 1 ELSE 0 END) missing,
 avg(CASE WHEN c.state='marked' THEN c.bps*p.side*p.control END) gross,
 sum(CASE WHEN c.state='marked' THEN (c.bps*p.side*p.control)*(c.bps*p.side*p.control) END) grossSquares,
 avg(CASE WHEN c.state='marked' THEN c.bps END) baseline,
 sum(CASE WHEN c.state='marked' THEN c.bps*c.bps END) baselineSquares
 FROM scan_v1 p LEFT JOIN crypto_calls c ON p.made=c.made AND p.b=c.name AND p.control=c.side
 AND (c.exit IS NULL OR c.exit<=?)
 WHERE p.made BETWEEN ? AND ?
 GROUP BY p.a,p.b`,
    )
    .all(now, now - 7 * day, now);
  return pairs.map((row) => ({
      ...row,
      inconsistent: row.calls - row.pending - row.missing - row.scored,
      screen: blockScreen(blocks.get(JSON.stringify([row.a, row.b])) ?? [], pairs.length),
      coverage: row.calls ? row.scored / row.calls : 0,
      leaderEvidence: estimate(
        row.scored,
        row.gross,
        row.grossSquares,
        scoringPolicy.cryptoRoundTripBps,
      ),
      baselineEvidence: estimate(
        row.scored,
        row.baseline,
        row.baselineSquares,
        scoringPolicy.cryptoRoundTripBps,
      ),
    }));
}

