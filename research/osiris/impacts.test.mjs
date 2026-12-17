import assert from "node:assert/strict";
import { open } from "./intelligence.mjs";
import { impacts, measureImpact, registerImpactContracts } from "./relationships.mjs";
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
assert.equal(tests.length,518);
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
assert.equal(measureImpact(new Map([[1,true]]),new Map()).eventMean,null);
assert.equal(measureImpact(new Map([[1,true]]),new Map([[1,0]])).difference,null);
db.close();
study.close();
console.log("PASS: first-seen signals, deduplication, feed gaps, weather, seismic, delayed prices and daily sessions");

