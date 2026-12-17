import assert from "node:assert/strict";
import { open, persist, sources } from "./intelligence.mjs";
import { impacts, measureImpact, registerImpactContracts, eventScreen, dailyEvidence,
  dailyAgents, dailyAgentScreen, signTail } from "./relationships.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";

const db=open(":memory:"), study=new DatabaseSync(":memory:");
const hour=3600000, day=24*hour, base=Date.UTC(2026,8,1);
const add=db.prepare("INSERT INTO items VALUES(?,?,?,?,?,?,?,?)");
const poll=db.prepare("INSERT INTO runs VALUES(?,?,1,1,1,?)");
const usgs="https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson";
study.exec("CREATE TABLE polls(source TEXT,observed_ms INTEGER); CREATE TABLE seismic(source TEXT,id TEXT,observed_ms INTEGER,event_ms INTEGER,magnitude REAL)");
for(let k=0;k<45;k++) study.prepare("INSERT INTO polls VALUES(?,?)").run(usgs,base+k*60000);
const quake=study.prepare("INSERT INTO seismic VALUES(?,?,?,?,?)");
quake.run(usgs,"old",base-2*hour,base-2*hour,4);
quake.run(usgs,"old",base,base-2*hour,6);
quake.run(usgs,"new",base+1000,base,5);
const bars=[];
for(let d=0;d<40;d++) {
  const t=base+d*day;
  bars.push({t,v:d%2?100:101,seen:t+day,seed:0});
  for(let h=0;h<16;h++) {
    const seen=t+hour*h;
    add.run("metar","KORD wind",seen,d%2?3:25,"station","kt",seen,0);
  }
}
const prices=new Map([["etf-CORN",bars]]);
registerImpactContracts(db,base+10*hour);
assert.equal(registerImpactContracts(db,base+20*hour),0);
poll.run("bbc",base-hour,null);
poll.run("white2",base-hour,null);
for(let h=0;h<42;h++){
  const t=base+h*hour;
  poll.run("bbc",t,h===5?"timeout":null);
  poll.run("white2",t,null);
  if(h%2===0) for(const k of [1,2]) {
    // Publication in a different hour must not move the signal backwards.
    add.run("bbc","Missile attack "+k,t-hour,null,"news"+h+k,"",t+1000,0);
  }
  if(h%2===0) add.run("white2","President statement",t,null,"statement"+h,"",t+2000,0);
  add.run("bulk","BTC",t,h%2?100:101,"price","USD",t,0);
  add.run("faa","FAA airports listed",t,h%2?3:6,"flight","airports",t,0);
}
add.run("bbc","Military attack",base+hour,null,"seed","",base+hour,1);
add.run("bbc","War",base+3*hour,null,"future","",base+90*hour,0);
const snapshot=when=>impacts(db,study,when,prices).tests;
const get=(tests,label,target)=>tests.find(x=>x.label.startsWith(label)&&x.target===target);
const tests=snapshot(base+42*hour);
assert.equal(tests.length,1258);
assert.equal(tests.filter(t=>t.dailyScreen).length,1036);
assert.deepEqual(new Set(tests.filter(t=>t.dailyScreen).map(t=>t.source)),
  new Set(sources.filter(s=>["Stocks","ETFs"].includes(s.group)).map(s=>s.id)));
assert.equal(tests.filter(t=>t.screen).length,111);
assert.equal(get(tests,"Conflict","BTC").screen.eligible,0);
assert.equal(get(tests,"Conflict","FAA airports listed").screen,null);
const world=get(tests,"Conflict","BTC");
assert.equal(world.events,20);
assert.equal(world.quiet,19);
assert.equal(world.missing,2);
assert.ok(world.r>0.999);
assert.equal(world.registeredAt,base+10*hour);
assert.equal(world.forward.events,15);
assert.equal(world.forward.quiet,15);
assert.ok(world.forward.r>0.999);
const joined=get(tests,"Conflict + White House","BTC");
assert.equal(joined.events,20);
assert.equal(joined.quiet,19);
assert.ok(joined.forward.r>0.999);
assert.equal(get(tests,"Conflict","FAA airports listed").eventMean,3);
assert.equal(get(tests,"USGS","BTC").events,1);
assert.equal(get(tests,"USGS","BTC").quiet,0);
assert.equal(get(tests,"KORD","CORN").r,null);
assert.equal(get(tests,"KORD","BTC").events,16);
assert.equal(get(tests,"US crop freeze breadth","BTC").events,0);
const later=snapshot(base+41*day);
assert.ok(get(later,"KORD","CORN").r>0.999);
assert.equal(get(later,"Conflict","BTC").events,0);
assert.equal(get(later,"KORD","CORN").events,19);
assert.equal(get(later,"KORD","CORN").quiet,19);
assert.ok(get(later,"KORD","CORN").dailyScreen.matched>0);
assert.equal(get(later,"KORD","CORN").market,"Agriculture");
assert.equal(get(later,"KORD","AAPL").dailyScreen.scored,0);
prices.set("stock-AAPL",bars.map(r=>({...r,seen:r.t+2*day})));
assert.equal(get(snapshot(base+41*day),"KORD","AAPL").dailyScreen.scored,0);
prices.set("stock-AAPL",bars);
const report=impacts(db,study,base+41*day,prices);
assert.equal(report.dailyScreen.registered,1036);
assert.equal(report.dailyScreen.matchedContracts,2);
assert.deepEqual(get(report.tests,"KORD","AAPL").dailyScreen,get(later,"KORD","CORN").dailyScreen);
const thursday=Date.UTC(2026,8,10);
const seen=new Map([[thursday-7*day,false],[thursday,true]]);
const closes=new Map([[thursday-6*day,100],[thursday-3*day,100],
  [thursday+day,100],[thursday+4*day,100.2],[thursday+5*day,110]]);
const check=(since=base,end=thursday+6*day)=>dailyEvidence(seen,closes,since,base,end);
const friday=check();
assert.equal(friday.matched,1);
assert.equal(Math.round(friday.netBps),10);
assert.equal(Math.round(friday.stressedNetBps),-10);
assert.equal(Math.round(friday.edgeBps),20);
assert.equal(check(null).eligible,0);
assert.equal(check(thursday+1).events,0);
assert.equal(check(thursday).noControl,1);
assert.equal(check(base,thursday+6*day-1).events,0);
closes.delete(thursday-3*day);
assert.equal(check().missingControlPrice,1);
assert.equal(check().scored,1);
assert.equal(check().edgeBps,null);
closes.delete(thursday+4*day);
assert.equal(check().missingPrice,1);
assert.equal(check().netBps,null);
assert.equal(measureImpact(new Map([[1,true]]),new Map()).eventMean,null);
assert.equal(measureImpact(new Map([[1,true]]),new Map([[1,0]])).difference,null);
db.close();
study.close();
const flags=new Map(), moves=new Map();
for(let d=0;d<30;d++) for(let h=0;h<24;h++){
  const t=base+d*day+h*hour;
  const event=d>=7 && (h%10===Math.floor(d/7) || h>=22);
  flags.set(t,event);
  moves.set(t,h>=22?-900:event?25:5);
}
const score=(since=base,end=base+30*day)=>eventScreen(flags,moves,since,base,end);
const good=score();
assert.equal(good.state,"review");
assert.equal(good.complete,23);
assert.equal(good.family,111);
assert.equal(good.netBps,10);
assert.equal(good.stressedNetBps,-5);
assert.equal(good.edgeBps,20);
assert.equal(score(null).eligible,0);
assert.equal(score(base+1).complete,22);
assert.equal(score(base,base+30*day-1).complete,22);
assert.equal(score(base,base+18*day).state,"collecting");
assert.equal(score(base,base+19*day).adjusted,111/4096);
flags.delete(base+7*day);
flags.delete(base+day+hour);
flags.set(base+2*day+hour,true);
moves.delete(base+10*day+hour);
const broken=score();
assert.equal(broken.uncovered,1);
assert.equal(broken.noControl,1);
assert.equal(broken.activeControl,1);
assert.equal(broken.missingPrice,1);
assert.equal(broken.complete,19);
assert.equal(broken.blocks,23);
assert.equal(broken.state,"unconfirmed");
assert.equal(signTail(2,2),11/16);
assert.equal(signTail(0,0),null);
const agentMarks=Array.from({length:40},(_,i)=>({made:base+i*day,state:"marked",
  gross:i%2===0?100:-100,decisions:{Trend:i%2===0}}));
const agentScreen=dailyAgentScreen(agentMarks,"Trend",base);
assert.equal(agentScreen.state,"review");
assert.equal(agentScreen.marked,40);
assert.equal(agentScreen.trades,20);
assert.equal(agentScreen.netBps,45);
assert.equal(agentScreen.stressBps,35);
assert.equal(agentScreen.edgeBps,55);
const subset=dailyAgentScreen([...agentMarks,{made:base+41*day,state:"waiting"}],"Trend",base+37*day);
assert.equal(subset.calls,4);
assert.equal(subset.pending,1);
assert.equal(subset.marked,3);
assert.equal(subset.wins,1);
assert.equal(subset.trades,1);
assert.equal(subset.olderStressBps,0);
assert.equal(subset.recentStressBps,35);
assert.deepEqual(dailyAgentScreen(agentMarks,"Trend",base+37*day),
  dailyAgentScreen(agentMarks.toReversed(),"Trend",base+37*day));
assert.ok(agentScreen.adjusted<0.001);
assert.equal(dailyAgentScreen(agentMarks.slice(0,29),"Trend",base).state,"collecting");
assert.equal(dailyAgentScreen([...agentMarks,{made:base+41*day,state:"missing exit",
  decisions:{Trend:true}}],"Trend",base).state,"data gaps");
assert.equal(dailyAgentScreen(agentMarks,"Trend",null).state,"unregistered");
const dir=mkdtempSync(join(tmpdir(),"impact-registry-"));
try {
  const path=join(dir,"test.sqlite");
  let disk=open(path);
  disk.exec("CREATE TRIGGER fail BEFORE INSERT ON runs BEGIN SELECT RAISE(ABORT,'rollback'); END");
  assert.throws(()=>persist(disk,"bbc",[],base,1),/rollback/);
  disk.exec("DROP TRIGGER fail");
  persist(disk,"bbc",[],base+hour,1);
  disk.close();
  disk=open(path);
  persist(disk,"bbc",[],base+2*hour,1);
  assert.equal(disk.prepare("SELECT count(*) n FROM impact_contracts_v1 WHERE version=2 AND registered=?").get(base+hour).n,111);
  assert.equal(disk.prepare("SELECT count(*) n FROM impact_contracts_v1 WHERE version=3 AND registered=?").get(base+hour).n,1036);
  assert.equal(disk.prepare("SELECT count(*) n FROM daily_contracts_v1 WHERE version=1 AND registered=?").get(base+hour).n,112);
  const quote=(d,v,seen=d+1,offset=1)=>persist(disk,"stock-AAPL",
    [{name:"AAPL",value:v,time:base+d*day,link:"test",unit:"USD"}],base+seen*day+offset*hour,1);
  const read=(d,style="Trend")=>dailyAgents(disk,base+d*day+3*hour).agents.find(a=>a.target==="AAPL"&&a.style===style);
  // Tuesday through Monday, with the first Tuesday as the archive.
  for(const d of [0,1,2,3,6]) quote(d,100+d);
  assert.equal(read(7).calls,0);
  quote(7,110);
  quote(7,90,8,2);
  assert.equal(read(8).calls,1);
  assert.equal(read(8).ledger[0].long,true);
  assert.equal(read(8,"Reversal").ledger[0].long,false);
  assert.equal(read(8,"Breakout").ledger[0].long,true);
  quote(8,100);
  disk.close();
  disk=open(path);
  assert.equal(read(9).ledger[1].state,"open");
  assert.equal(read(9,"Reversal").ledger[0].long,true);
  quote(9,101);
  assert.equal(read(9).marked,0);
  assert.equal(Math.round(read(10).netBps),90);
  assert.equal(read(10).screen.registeredAt,base+hour);
  assert.equal(read(10).screen.state,"collecting");
  assert.equal(Math.round(read(10).stressBps),70);
  assert.equal(read(10).edgeBps,0);
  assert.equal(read(10,"Reversal").netBps,0);
  assert.equal(Math.round(read(10,"Reversal").edgeBps),-90);
  quote(10,102,12);
  assert.equal(read(13).calls,3);
  assert.equal(read(13).missing,2);
  assert.equal(dailyAgents(disk,base+13*day).agents.length,112);
  assert.equal(read(10,"Selector").latestChoice.reason,"collecting");
  assert.equal(read(10,"Selector").trades,0);
  // Older fixed calls are valid training data, never retroactive selector trades.
  const issue=Date.UTC(2026,10,10); // Tuesday
  const weekdays=[];
  for(let t=issue-9*day;weekdays.length<31;t-=day)
    if(![0,6].includes(new Date(t).getUTCDay())) weekdays.unshift(t);
  const history=disk.prepare("INSERT INTO daily_calls_v1 VALUES(?,?,?,?,?,?,?)");
  const price=disk.prepare("INSERT INTO items VALUES(?,?,?,?,?,?,?,?)");
  for(const ticker of ["TLT","GLD","USO","CORN"]) {
    const source="etf-"+ticker;
    persist(disk,source,[],issue,1);
    let v=100;
    for(const [i,t] of weekdays.entries()){
      if(ticker!=="GLD" || i!==15)
        price.run(source,ticker,t,v,"test","USD",t+day+hour,0);
      if(i===30) break;
      const up=i%2===0;
      history.run(source,t-day,t,t,weekdays[i+1],"[]",JSON.stringify({
        Trend:up,Reversal:!up,Breakout:up}));
      v*=ticker==="USO" && i>=15?(up?0.99:1.01):(up?1.02:0.99);
    }
    for(const i of [-7,-6,-5,-4,-1])
      price.run(source,ticker,issue+i*day,100+i,"test","USD",issue+hour,1);
    const tick=(i,value)=>persist(disk,source,[{name:ticker,time:issue+i*day,value,
      link:"test",unit:"USD"}],issue+(i+1)*day+hour,1);
    tick(0,ticker==="CORN"?80:110);
    tick(1,100);
    tick(2,101);
  }
  disk.close();
  disk=open(path);
  const selected=(target,d=1)=>dailyAgents(disk,issue+d*day+2*hour).agents
    .find(a=>a.style==="Selector"&&a.target===target);
  assert.equal(selected("TLT").calls,1);
  assert.equal(selected("TLT").marked,0);
  assert.equal(selected("TLT").latestChoice.selected,"Trend");
  assert.equal(selected("TLT").latestChoice.long,true);
  assert.equal(selected("GLD").latestChoice.reason,"price gaps");
  assert.equal(selected("USO").latestChoice.reason,"no qualifying strategy");
  assert.equal(selected("CORN").latestChoice.reason,"cash signal");
  assert.equal(selected("CORN").latestChoice.selected,"Trend");
  const settled=selected("TLT",3);
  assert.deepEqual(settled.ledger[2].choice,selected("TLT").latestChoice);
  assert.equal(settled.marked,1);
  assert.equal(settled.comparison.Trend,0);
  assert.equal(Math.round(settled.comparison.Reversal),90);
  disk.close();
} finally { rmSync(dir,{recursive:true}); }
console.log("PASS: first-seen signals, deduplication, feed gaps, weather, seismic, delayed prices and daily sessions");

