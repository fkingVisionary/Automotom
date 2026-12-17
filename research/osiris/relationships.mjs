import { corr, blockScreen, scoringPolicy } from "./research.mjs";

const hourMs = 3600000;
const dayMs = 24 * hourMs;
const floorTime = (t, step) => Math.floor(t / step) * step;
const topics = [
  ["World", "Conflict reports", "bbc", /\b(war|wars|missiles?|airstrikes?|invasion|attacks?|military|terrorism|troops)\b/i],
  ["World", "Ceasefire and peace talks", "bbc", /\b(cease-?fire|truce|peace talks|peace deal)\b/i],
  ["World", "Sanctions and tariffs", "bbc", /\b(sanctions?|tariffs?|embargo|export bans?)\b/i],
  ["World", "Storm and flood reports", "bbc", /\b(floods?|flooding|hurricanes?|typhoons?|cyclones?|wildfires?|storms?)\b/i],
  ["World", "UK diplomatic releases", "uk"],
  ["Policy", "Federal Reserve releases", "fed"],
  ["Policy", "ECB releases", "ecb"],
  ["Policy", "RBA releases", "rba"],
  ["Policy", "White House statements", "white2"],
  ["Energy", "EIA releases", "eia"],
  ["Companies", "SEC ownership filings", "stake"],
  ["Companies", "SEC merger proxies", "proxy"],
  ["Companies", "SEC 8-K filings", "sec3"],
];
const weatherTests = [
  ["KORD", "wind", 15], ["KJFK", "wind", 15], ["KLAX", "wind", 15],
  ["KDFW", "wind", 15], ["KATL", "wind", 15], ["KSEA", "wind", 15],
  ["YBBN", "wind", 15], ["EGLL", "wind", 15],
  ...["KDSM","KOMA","KICT","KFAR","KMSP"].flatMap(code => [[code,"freeze",0],[code,"heat",30]]),
];
const combinedTests = [
  ["US crop freeze breadth ≥2", ["KDSM freeze ≤0°C","KOMA freeze ≤0°C","KICT freeze ≤0°C","KFAR freeze ≤0°C","KMSP freeze ≤0°C"], 2],
  ["Major-airport wind breadth ≥2", ["KORD wind ≥15 kt","KJFK wind ≥15 kt","KLAX wind ≥15 kt","KDFW wind ≥15 kt","KATL wind ≥15 kt","KSEA wind ≥15 kt"], 2],
  ["Conflict + White House", ["Conflict reports","White House statements"], 2],
  ["Sanctions + UK diplomacy", ["Sanctions and tariffs","UK diplomatic releases"], 2],
  ["SEC ownership + 8-K", ["SEC ownership filings","SEC 8-K filings"], 2],
];
const markets = {
  "Equity indexes":"SPY QQQ",
  "Bonds and credit":"TLT IEF SHY BND LQD HYG TIP",
  "Metals":"GLD SLV",
  "Energy":"USO",
  "Agriculture":"DBA CORN WEAT SOYB",
  "Stocks":"AAPL MSFT NVDA GOOGL AMZN META TSLA JPM XOM CAT BHP WMT",
};
const dailyTargets=Object.entries(markets).flatMap(([market,list])=>
  list.split(" ").map(target=>({target,market,window:"Daily",unit:"bp",
    source:(market==="Stocks"?"stock-":"etf-")+target})));
const dailyCost=10, stressCost=30;
const dailyStyles=["Trend","Reversal","Breakout"];
const allDailyStyles=[...dailyStyles,"Selector"];
const dailyFamily=dailyTargets.length*allDailyStyles.length;
const selectorPolicy=Object.freeze({version:1,marks:scoringPolicy.minimumScored,minTrades:10,
  cost:dailyCost,stress:stressCost,windowDays:90});
const weekdayAfter=t=>t+(new Date(t).getUTCDay()===5?3:1)*dayMs;
const dailyContract=(source,style)=>"daily-agent-v1|"+source+"|"+style.toLowerCase();

export function initDaily(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS daily_calls_v1(
    source TEXT, signal INTEGER, made INTEGER, entry INTEGER, exit INTEGER,
    history TEXT, decisions TEXT, PRIMARY KEY(source,signal));
    CREATE TABLE IF NOT EXISTS daily_contracts_v1(
      contract TEXT PRIMARY KEY, source TEXT NOT NULL, style TEXT NOT NULL,
      registered INTEGER NOT NULL, version INTEGER NOT NULL)`);
}

export function registerDailyContracts(db,now) {
  initDaily(db);
  const put=db.prepare("INSERT OR IGNORE INTO daily_contracts_v1 VALUES(?,?,?,?,?)");
  let added=0;
  for(const {source} of dailyTargets) for(const style of allDailyStyles)
    added+=put.run(dailyContract(source,style),source,style,now,1).changes;
  return added;
}

// Freeze all three decisions on first receipt, before the next US session.
// Seed closes may supply lookback only. Never reconstruct a missed call.
export function issueDaily(db,source,now) {
  const spec=dailyTargets.find(x=>x.source===source);
  if(!spec) return;
  const bars=db.prepare(`SELECT t,v,seen,seed FROM items WHERE id=? AND name=?
    AND seen<=? AND t<? ORDER BY t DESC LIMIT 6`).all(source,spec.target,now,floorTime(now,dayMs));
  if(bars.length!==6 || bars[0].seed!==0 || bars[0].seen!==now) return;
  for(const [i,b] of bars.entries()) {
    const day=new Date(b.t).getUTCDay();
    if(!(b.v>0 && Number.isFinite(b.v)) || b.t%dayMs || !day || day===6 ||
      b.seen<b.t+dayMs || (i && weekdayAfter(b.t)!==bars[i-1].t)) return;
  }
  const [last,prior]=bars, entry=weekdayAfter(last.t);
  if(now>=entry+12*hourMs || now>=last.t+2*dayMs) return;
  const decisions={Trend:last.v>bars[5].v, Reversal:last.v<prior.v,
    Breakout:last.v>Math.max(...bars.slice(1).map(b=>b.v))};
  const previousCalls=dailyRows(db,source,spec.target,now).filter(r=>r.made<now);
  decisions.selector=selectDaily(previousCalls,decisions);
  db.prepare("INSERT OR IGNORE INTO daily_calls_v1 VALUES(?,?,?,?,?,?,?)")
    .run(source,last.t,now,entry,weekdayAfter(entry),JSON.stringify(bars),JSON.stringify(decisions));
}

// Rank only completed calls in receipt order. A tie keeps the fixed style
// order. Today's signals are consulted only after choosing the style.
function selectDaily(prior,decisions) {
  const finished=prior.filter(r=>r.state==="marked" || r.state.startsWith("missing")).slice(0,selectorPolicy.marks);
  const sample=finished.filter(r=>r.state==="marked");
  const receipt={version:1,marks:sample.length,through:sample[0]?.made??null,
    missing:finished.length-sample.length,
    selected:null,long:false,reason:"collecting",scores:[]};
  if(receipt.missing) return {...receipt,reason:"price gaps"};
  if(sample.length<selectorPolicy.marks) return receipt;
  for(const style of dailyStyles) {
    let trades=0,older=0,recent=0,edge=0;
    for(const [i,r] of sample.entries()) {
      if(r.decisions[style]) {
        trades++;
        if(i<sample.length/2) recent+=r.gross-stressCost;
        else older+=r.gross-stressCost;
      } else edge-=r.gross-dailyCost;
    }
    const eligible=trades>=selectorPolicy.minTrades && older>0 && recent>0 && edge>0;
    receipt.scores.push({style,trades,eligible,older,recent,edgeBps:edge/sample.length,
      stressBps:(recent+older)/sample.length});
  }
  const best=receipt.scores.filter(s=>s.eligible).sort((a,b)=>b.stressBps-a.stressBps)[0];
  if(!best) return {...receipt,reason:"no qualifying strategy"};
  return {...receipt,selected:best.style,long:decisions[best.style],
    reason:decisions[best.style]?"buy signal":"cash signal"};
}

function dailyRows(db,source,target,now) {
  const calls=db.prepare(`SELECT * FROM daily_calls_v1
    WHERE source=? AND made BETWEEN ? AND ? ORDER BY made DESC`);
  const close=db.prepare(`SELECT v FROM items WHERE id=? AND name=? AND t=? AND seed=0
    AND seen>=? AND seen<? AND seen<=? AND v>0 ORDER BY seen LIMIT 1`);
  return calls.all(source,now-selectorPolicy.windowDays*dayMs,now).map(r=>{
      const read=t=>close.get(source,target,t,t+dayMs,t+2*dayMs,now)?.v;
      const a=read(r.entry), b=read(r.exit);
      const gross=10000*(b/a-1);
      const state=!Number.isFinite(a)?(now>=r.entry+2*dayMs?"missing entry":"waiting"):
        !Number.isFinite(gross)?(now>=r.exit+2*dayMs?"missing exit":"open"):"marked";
      return {made:r.made,signal:r.signal,entry:r.entry,exit:r.exit,a,b,state,
        gross:state==="marked"?gross:null,decisions:JSON.parse(r.decisions)};
    });
}

export function signTail(wins,losses) {
  const n=wins+losses;
  if(!n) return null;
  let term=2**-n, tail=0;
  for(let k=0;k<=n;k++) {
    if(k>=wins) tail+=term;
    term*= (n-k)/(k+1);
  }
  return Math.min(1,tail);
}

export function dailyAgentScreen(calls,style,registeredAt,family=dailyFamily) {
  if(!Number.isFinite(registeredAt)) return {state:"unregistered",registeredAt:null,family};
  const eligible=calls.filter(r=>r.made>=registeredAt);
  const sample=eligible.filter(r=>r.state==="marked" || r.state.startsWith("missing"))
    .sort((a,b)=>b.made-a.made);
  const marked=sample.filter(r=>r.state==="marked"), missing=sample.length-marked.length;
  let trades=0,wins=0,net=0,stress=0,edge=0,netWins=0,netLosses=0,edgeWins=0,edgeLosses=0;
  const halves=[0,0];
  for(const [i,r] of marked.entries()) {
    const choice=style==="Selector"?r.decisions.selector:undefined;
    const long=style==="Selector"?!!choice?.long:!!r.decisions[style];
    const strategy=long?r.gross-dailyCost:0, stressed=long?r.gross-stressCost:0;
    const control=r.gross-dailyCost, difference=strategy-control;
    if(long) {
      trades++; stress+=stressed;
      if(strategy>0) wins++;
      if(stressed>0) netWins++; else netLosses++;
    }
    net+=strategy; edge+=difference;
    halves[Number(i>=marked.length/2)]+=stressed;
    if(difference>0) edgeWins++; else if(difference<0) edgeLosses++;
  }
  const netP=signTail(netWins,netLosses), edgeP=signTail(edgeWins,edgeLosses);
  const adjusted=netP===null||edgeP===null?null:Math.min(1,Math.max(netP,edgeP)*family);
  const state=missing?"data gaps":marked.length<scoringPolicy.minimumScored ||
    trades<selectorPolicy.minTrades || edgeWins+edgeLosses<selectorPolicy.minTrades ? "collecting" :
    adjusted<=0.05 && stress>0 && edge>0 && halves.every(x=>x>0) ? "review" : "unconfirmed";
  return {state,registeredAt,family,calls:eligible.length,pending:eligible.length-sample.length,
    marked:marked.length,missing,trades,wins,netWins,netLosses,
    edgeWins,edgeLosses,netP,edgeP,adjusted,netBps:marked.length?net/marked.length:null,
    stressBps:marked.length?stress/marked.length:null,edgeBps:marked.length?edge/marked.length:null,
    recentStressBps:marked.length?halves[0]/Math.ceil(marked.length/2):null,
    olderStressBps:marked.length>1?halves[1]/Math.floor(marked.length/2):null};
}

export function dailyAgents(db,now) {
  const ready=db.prepare("SELECT 1 FROM sqlite_master WHERE name='daily_calls_v1'").get();
  const contractTable=db.prepare("SELECT 1 FROM sqlite_master WHERE name='daily_contracts_v1'").get();
  const contracts=new Map((contractTable?db.prepare(
    "SELECT contract,registered FROM daily_contracts_v1 WHERE registered<=?",
  ).all(now):[]).map(r=>[r.contract,r.registered]));
  const agents=[];
  for(const {source,target,market} of dailyTargets) {
    const rows=ready?dailyRows(db,source,target,now):[];
    for(const style of allDailyStyles) {
      const adaptive=style==="Selector";
      const calls=adaptive?rows.filter(r=>r.decisions.selector?.version===1):rows;
      const paired=Object.fromEntries(dailyStyles.map(s=>[s,0]));
      let marked=0,trades=0,wins=0,missing=0,net=0,benchmark=0;
      const ledger=[];
      for(const {decisions,...r} of calls) {
        const choice=adaptive?decisions.selector:undefined;
        const long=adaptive?choice.long:decisions[style];
        const result=r.gross===null?null:long?r.gross-dailyCost:0;
        if(result!==null) {
          marked++;
          if(long) trades++;
          if(result>0) wins++;
          net+=result;
          benchmark+=r.gross-dailyCost;
          if(adaptive) for(const s of dailyStyles)
            paired[s]+=result-(decisions[s]?r.gross-dailyCost:0);
        } else if(r.state.startsWith("missing")) missing++;
        if(ledger.length<10) ledger.push({...r,long,netBps:result,choice});
      }
      const comparison=adaptive?Object.fromEntries(dailyStyles.map(s=>[s,marked?paired[s]/marked:null])):undefined;
      const contract=dailyContract(source,style), screen=dailyAgentScreen(calls,style,contracts.get(contract));
      agents.push({source,target,market,style,calls:calls.length,marked,trades,wins,missing,
        contract,screen,comparison,latestChoice:ledger[0]?.choice,
        pending:calls.length-marked-missing,netBps:marked?net/marked:null,
        stressBps:marked?(net-trades*(stressCost-dailyCost))/marked:null,
        edgeBps:marked?(net-benchmark)/marked:null,ledger});
    }
  }
  return {schema:"eae.daily-agents.v2",researchOnly:true,cost:dailyCost,stressCost,
    selectorPolicy,screenPolicy:{family:dailyFamily,minimumMarked:scoringPolicy.minimumScored,
      minimumTrades:selectorPolicy.minTrades,adjustedAlpha:0.05},
    screens:{registered:agents.filter(a=>a.screen.registeredAt!==null).length,
      review:agents.filter(a=>a.screen.state==="review").length,
      collecting:agents.filter(a=>a.screen.state==="collecting").length,
      gaps:agents.filter(a=>a.screen.state==="data gaps").length},agents};
}
const dailyKey=key=>"daily-long-week-v1|"+dailyCost+"|"+stressCost+"|"+key;
const outcomeTests = [
  ...[["BTC","bp"],["ETH","bp"],["SOL","bp"],["Gold","bp"],["Silver","bp"],["FAA airports listed","airports"]]
    .map(([target,unit])=>({target,window:"Hourly",unit})),
  ...dailyTargets,
];
const signalContracts = [
  ...topics.map(([group,label,id])=>({group,label,id})),
  ...weatherTests.map(([code,kind])=>({group:"Weather",id:"metar",label:code+" "+(kind==="wind"?"wind ≥15 kt":kind==="freeze"?"freeze ≤0°C":"heat ≥30°C")})),
  {group:"Natural hazards",label:"USGS earthquake M5+",id:"usgs"},
  ...combinedTests.map(([label])=>({group:"Combined",label,id:"combined"})),
];
const contractKey = (signal,outcome) => ["v1",signal.group,signal.label,signal.id,outcome.window,outcome.target,outcome.unit].join("|");
const cryptoTargets = new Set(["BTC","ETH","SOL"]);
const family = signalContracts.length * cryptoTargets.size;
const cost = scoringPolicy.cryptoRoundTripBps;
const screenKey = key => "long-week-v1|" + cost + "|" + key;
const avg = xs => xs.length ? xs.reduce((s,x)=>s+x,0)/xs.length : null;

export function initImpactRegistry(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS impact_contracts_v1(
    contract TEXT PRIMARY KEY, registered INTEGER NOT NULL, version INTEGER NOT NULL,
    signal_group TEXT NOT NULL, signal_label TEXT NOT NULL, signal_id TEXT NOT NULL,
    outcome TEXT NOT NULL, window TEXT NOT NULL, unit TEXT NOT NULL)`);
}

// INSERT OR IGNORE is deliberate: a restart cannot move the pre-registration
// boundary backwards, while a newly added hypothesis starts at its first run.
export function registerImpactContracts(db, now) {
  initImpactRegistry(db);
  const put=db.prepare("INSERT OR IGNORE INTO impact_contracts_v1 VALUES(?,?,?,?,?,?,?,?,?)");
  let added=0;
  for(const signal of signalContracts) for(const outcome of outcomeTests) {
    const key=contractKey(signal,outcome);
    const args=[signal.group,signal.label,signal.id,outcome.target,outcome.window,outcome.unit];
    added+=put.run(key,now,1,...args).changes;
    if(cryptoTargets.has(outcome.target)) added+=put.run(screenKey(key),now,2,...args).changes;
    if(outcome.window==="Daily") added+=put.run(dailyKey(key),now,3,...args).changes;
  }
  return added;
}

// Fixed weekday schedule. Do not silently extend a holding period across a
// missing close. Holidays count as unavailable, including in the control.
export function dailyEvidence(flags, closes, registeredAt, start, end) {
  const first=Math.ceil(Math.max(start,registeredAt??end)/dayMs)*dayMs;
  let eligible=0, uncovered=0, events=0, missingPrice=0, noControl=0,
    activeControl=0, missingControlPrice=0, matched=0, total=0, edge=0, wins=0;
  for(let at=first;at<end;at+=dayMs) {
    const entry=at+dayMs, weekday=new Date(entry).getUTCDay();
    if(weekday===0 || weekday===6) continue;
    const exit=entry+(weekday===5?3:1)*dayMs;
    // Allow a full day after the exit date for the daily file to arrive.
    if(exit+2*dayMs>end) continue;
    eligible++;
    if(!flags.has(at)) { uncovered++; continue; }
    if(!flags.get(at)) continue;
    events++;
    const move=lag=>10000*(closes.get(exit-lag)/closes.get(entry-lag)-1);
    const gross=move(0);
    if(!Number.isFinite(gross)) { missingPrice++; continue; }
    total+=gross;
    if(gross>dailyCost) wins++;
    const prior=at-7*dayMs;
    if(prior<first || !flags.has(prior)) { noControl++; continue; }
    if(flags.get(prior)) { activeControl++; continue; }
    const control=move(7*dayMs);
    if(!Number.isFinite(control)) { missingControlPrice++; continue; }
    matched++;
    edge+=gross-control;
  }
  const scored=events-missingPrice;
  return {registeredAt,eligible,uncovered,events,missingPrice,scored,wins,
    noControl,activeControl,missingControlPrice,matched,cost:dailyCost,stressCost,
    netBps:scored?total/scored-dailyCost:null,
    stressedNetBps:scored?total/scored-stressCost:null,
    edgeBps:matched?edge/matched:null};
}

// Long-only sensitivity study. Reserve the last two signal hours so both
// prices are observable before the UTC day closes. Never search for a better
// control. A failed match invalidates the entire event day for the sign test.
export function eventScreen(flags, changes, registeredAt, start, end) {
  const days=[];
  let uncovered=0, events=0, noControl=0, missingPrice=0, activeControl=0, eligible=0;
  const week=7*dayMs;
  const first=Math.ceil(Math.max(start, registeredAt ?? end)/dayMs)*dayMs+week;
  for(let day=first;day+dayMs<=end;day+=dayMs) {
    const block={n:0,valid:0,lead:0,control:0};
    let gap=false;
    for(let h=0;h<22;h++) {
      const at=day+h*hourMs, prior=at-week;
      eligible++;
      if(!flags.has(at)) { uncovered++; gap=true; continue; }
      if(!flags.get(at)) continue;
      events++;
      block.n++;
      if(!flags.has(prior)) { noControl++; continue; }
      if(flags.get(prior)) { activeControl++; continue; }
      const a=changes.get(at), b=changes.get(prior);
      if(!Number.isFinite(a)||!Number.isFinite(b)) { missingPrice++; continue; }
      block.valid++;
      block.lead+=a;
      block.control+=b;
    }
    if(gap) block.valid=-1;
    if(block.n || gap) days.push(block);
  }
  const result=blockScreen(days,family);
  return {...result, registeredAt, cost, eligible, uncovered, events, noControl,
    activeControl, missingPrice, stressedNetBps:result.scored?result.netBps-cost:null};
}

// A binary signal paired with a continuous outcome gives a point-biserial
// correlation. Unobserved intervals have no entry in the signal map.
export function measureImpact(flags, outcomes) {
  const pairs = [], yes = [], no = [];
  let missing = 0, last = null;
  for (const [at,flag] of flags) {
    const change = outcomes.get(at);
    if (!Number.isFinite(change)) { missing++; continue; }
    (flag ? yes : no).push(change);
    pairs.push([Number(flag),change]);
    if (flag && (!last || last.at < at)) last = {at,change};
  }
  const eventMean = avg(yes), quietMean = avg(no);
  const r = yes.length >= 8 && no.length >= 8 ? corr(pairs) : null;
  return { events:yes.length, quiet:no.length, missing, eventMean, quietMean,
    difference:yes.length && no.length ? eventMean-quietMean : null, r, last };
}

export function impacts(db,study,now,prices) {
  const end = floorTime(now,hourMs), start = end-90*dayMs, hourlyStart=end-30*dayMs;
  const rows = db.prepare(`SELECT name,t,v,seen FROM items
    WHERE id=? AND seen>=? AND seen<=? AND t<=seen AND seed=0 ORDER BY seen,t`);
  const signals = [];
  const cache = new Map();
  const read = id => {
    if(!cache.has(id)) cache.set(id,rows.all(id,["bulk","XAU","XAG","faa"].includes(id)?hourlyStart:start,now));
    return cache.get(id);
  };
  // Require a previous successful poll, a successful poll inside this
  // hour and no known failure in the hour before recording absence.
  const runs = db.prepare(`SELECT t,error FROM runs WHERE id=? AND t BETWEEN ? AND ? ORDER BY t`);
  for (const [group,label,id,pattern] of topics) {
    const flags = new Map(), bad = new Set();
    let last;
    for (const run of runs.all(id,start-2*hourMs,end-1)) {
      const at=floorTime(run.t,hourMs);
      if (run.error || !last || run.t-last>2*hourMs) bad.add(at);
      if (!run.error) { last=run.t; if(at>=start) flags.set(at,false); }
    }
    for (const row of read(id)) {
      const at=floorTime(row.seen,hourMs);
      if (flags.has(at) && (!pattern || pattern.test(row.name))) {
        if (row.seen-row.t>24*hourMs) bad.add(at);
        else flags.set(at,true);
      }
    }
    for (const at of bad) flags.delete(at);
    signals.push({group,label,id,flags});
  }
  for(const [code,kind,limit] of weatherTests) {
    const flags=new Map(), wind=kind==="wind";
    for(const row of read("metar")) {
      if(row.name!==code+(wind?" wind":" temperature") || row.seen>=end ||
        row.seen-row.t>75*60000 || !Number.isFinite(row.v)) continue;
      const at=floorTime(row.seen,hourMs);
      flags.set(at,!!flags.get(at) || (kind==="freeze" ? row.v<=limit : row.v>=limit));
    }
    signals.push({group:"Weather",label:code+" "+(wind?"wind ≥15 kt":kind==="freeze"?"freeze ≤0°C":"heat ≥30°C"),id:"metar",flags});
  }
  const quakes=new Map();
  if(study.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name IN ('seismic','polls')").get().n===2) {
    const usgs="https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson";
    const polls=study.prepare(`SELECT observed_ms t FROM polls WHERE source=? AND observed_ms>=? AND observed_ms<?`).all(usgs,start,end);
    const buckets=Map.groupBy(polls,r=>floorTime(r.t,hourMs));
    for(const [at,list] of buckets)
      if(new Set(list.map(x=>floorTime(x.t,60000))).size>=45) quakes.set(at,false);
    const first=study.prepare(`SELECT id, min(observed_ms) t, event_ms,magnitude FROM seismic
      WHERE source=? AND observed_ms<? GROUP BY id HAVING t>=?`).all(usgs,end,start);
    for(const q of first) {
      const at=floorTime(q.t,hourMs);
      if(quakes.has(at) && q.magnitude>=5 && q.t>=q.event_ms && q.t-q.event_ms<=900000)
        quakes.set(at,true);
    }
  }
  signals.push({group:"Natural hazards",label:"USGS earthquake M5+",id:"usgs",flags:quakes});

  // Conjunctions and breadth signals only exist where every constituent feed
  // was independently observed in the same hour. A missing feed is never quiet.
  const signalByLabel=new Map(signals.map(signal=>[signal.label,signal]));
  for(const [label,members,threshold] of combinedTests) {
    const parts=members.map(member=>signalByLabel.get(member)?.flags);
    const flags=new Map();
    if(parts.every(Boolean)) for(const at of parts[0].keys())
      if(parts.every(part=>part.has(at))) flags.set(at,parts.reduce((n,part)=>n+Number(part.get(at)),0)>=threshold);
    const signal={group:"Combined",label,id:"combined",flags};
    signals.push(signal); signalByLabel.set(label,signal);
  }

  const outcomes=[];
  // Pick the first observation in each subsequent UTC hour. Both ends
  // must be near the boundary and separated by approximately one hour.
  for(const [id,target,tolerance] of [["bulk","BTC",20],["bulk","ETH",20],["bulk","SOL",20],
      ["XAU","Gold",35],["XAG","Silver",35],["faa","FAA airports listed",15]]) {
    const points=new Map(), changes=new Map();
    for(const r of read(id)) {
      if(r.name!==target || !Number.isFinite(r.v) || (id!=="faa" && r.v<=0)) continue;
      const at=floorTime(r.seen,hourMs);
      if(!points.has(at) && r.seen-at<=tolerance*60000 && r.t>=at) points.set(at,r);
    }
    for(const [at,a] of points) {
      const b=points.get(at+hourMs);
      if(b && Math.abs(b.seen-a.seen-hourMs)<=15*60000)
        changes.set(at-hourMs,id==="faa"?b.v-a.v:10000*(b.v/a.v-1));
    }
    outcomes.push({target,window:"Hourly",unit:id==="faa"?"airports":"bp",changes});
  }
  for(const descriptor of dailyTargets) {
    const bars=(prices.get(descriptor.source)??[]).filter(r=>r.seed===0 && r.seen<=now && r.t>=start && r.v>0 && Number.isFinite(r.v))
      .sort((a,b)=>a.t-b.t);
    const closes=new Map();
    for(const bar of bars)
      if(bar.seen>=bar.t+dayMs && bar.seen<bar.t+2*dayMs && !closes.has(bar.t))
        closes.set(bar.t,bar.v);
    const changes=new Map();
    for(let i=1;i<bars.length;i++) {
      const a=bars[i-1],b=bars[i];
      if(b.t-a.t<=4*dayMs && b.t>a.t && b.t+dayMs<=now)
        changes.set(a.t-dayMs,10000*(b.v/a.v-1));
    }
    outcomes.push({...descriptor,changes,closes});
  }
  const registered=new Map();
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='impact_contracts_v1'").get()) {
    for(const row of db.prepare("SELECT contract,registered FROM impact_contracts_v1 WHERE registered<=?").all(now))
      registered.set(row.contract,row.registered);
  }
  const tests=[];
  for(const {group,label,id,flags} of signals) {
    const daily=new Map();
    const hourly=new Map([...flags].filter(([at])=>at>=hourlyStart));
    for(const [at,entries] of Map.groupBy([...flags],([t])=>floorTime(t,dayMs)))
      if(at>=start && at+dayMs<=end && entries.length>=16) daily.set(at,entries.some(([,v])=>v));
    for(const {target,window,unit,changes,market,source,closes} of outcomes) {
      const signal={group,label,id}, outcome={target,window,unit};
      const contract=contractKey(signal,outcome), registeredAt=registered.get(contract)??null;
      const observed=window==="Hourly"?hourly:daily;
      const forwardFlags=registeredAt===null?new Map():new Map([...observed].filter(([at])=>at>=registeredAt));
      const since=registered.get(screenKey(contract));
      const screen=cryptoTargets.has(target) ? eventScreen(hourly,changes,
        registeredAt===null || since===undefined ? null : Math.max(registeredAt,since),
        hourlyStart,end) : null;
      const dailySince=registered.get(dailyKey(contract));
      const dailyScreen=closes ? dailyEvidence(daily,closes,
        registeredAt===null || dailySince===undefined ? null : Math.max(registeredAt,dailySince),
        start,end) : undefined;
      tests.push({group,label,id,target,window,unit,contract,registeredAt,screen,market,source,dailyScreen,
        ...measureImpact(observed,changes),forward:measureImpact(forwardFlags,changes)});
    }
  }
  return {schema:"eae.impacts.v2", start,hourlyStart,end, researchOnly:true,
    dailyScreen:{family:dailyTargets.length*signalContracts.length,cost:dailyCost,stressCost,
      descriptiveOnly:true,markets:Object.keys(markets),
      registered:tests.filter(x=>Number.isFinite(x.dailyScreen?.registeredAt)).length,
      scoredContracts:tests.filter(x=>x.dailyScreen?.scored>0).length,
      matchedContracts:tests.filter(x=>x.dailyScreen?.matched>0).length},
    cryptoScreen:{family,cost,registered:tests.filter(x=>Number.isFinite(x.screen?.registeredAt)).length,
      review:tests.filter(x=>x.screen?.state==="review").length,
      scoredContracts:tests.filter(x=>x.screen?.scored>0).length},
    registered:tests.filter(x=>x.registeredAt!==null).length,
    measured:tests.filter(x=>x.forward.r!==null).length,
    exploratoryMeasured:tests.filter(x=>x.r!==null).length,tests};
}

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

