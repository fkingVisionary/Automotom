import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { open, persist, poll, sources } from "./intelligence.mjs";
import { eventBooks, eventAccounts } from "./research.mjs";

const start = Date.UTC(2026,11,17,16), at = n => start+n*60000;
const dir=mkdtempSync(join(tmpdir(),"eae-event-")), path=join(dir,"events.sqlite");
let db=open(path);
const id="KXHIGHNY", src=sources.find(s=>s.id===id);
function book(bid,ask,extra={}) {
  const px=n=>(n/100).toFixed(4);
  return {markets:[{
    ticker:id+"-26DEC17-T40",event_ticker:id+"-26DEC17",market_type:"binary",
    status:"active",open_time:new Date(at(-100)),close_time:new Date(at(600)),
    notional_value_dollars:"1.0000",strike_type:"greater",floor_strike:40,
    rules_primary:"High (CLINYC)",title:"Over 40?",yes_bid_dollars:px(bid),
    yes_ask_dollars:px(ask),no_bid_dollars:px(100-ask),no_ask_dollars:px(100-bid),
    yes_bid_size_fp:"50.00",yes_ask_size_fp:"10.50",...extra,
  }]};
}
const tick=(n,b,a,extra={},error=null)=>persist(db,id,[],at(n),5,error,eventBooks(id,book(b,a,extra),at(n)));
const get=(n,style="Follow")=>eventAccounts(db,at(n)).agents.find(w=>w.agent===id+" "+style);
const original=globalThis.fetch;
try {
  for(const change of [{status:"closed"},{yes_bid_size_fp:"0.5"},{no_bid_dollars:"0.0100"},
    {ticker:"KXBTC-26DEC17"},{open_time:new Date(at(5))},{yes_bid_dollars:"0.3011"}])
    assert.equal(eventBooks(id,book(30,32,change),start).size,0);
  persist(db,"thermo",[{name:"KNYC temperature",time:start,value:7,link:"test",unit:"°C"}],start,1);
  tick(0,36,38);
  tick(10,40,42);
  assert.equal(get(10,"Depth").ledger[0].side,"YES");
  assert.equal(eventAccounts(db,at(10)).agents.length,14);
  assert.equal(get(10).ledger[0].side,"YES");
  assert.equal(get(10,"Fade").ledger[0].side,"NO");
  assert.equal(get(10,"Station").ledger[0].obs.code,"KNYC");
  tick(14,40,42);
  assert.equal(get(14).state,"waiting");
  tick(16,41,43,{yes_bid_size_fp:"12.00"});
  assert.equal(get(16,"Depth").state,"waiting");
  assert.equal(get(16).state,"open");
  tick(20,41,43);
  assert.equal(get(20,"Depth").held,458);
  assert.equal(get(20).held,458);
  assert.equal(get(20).ledger[0].qty,10);
  assert.ok(get(20,"Fade").held<=2000);
  assert.equal(get(10).ledger[0].entry,undefined);
  db.close();
  db=open(path);
  tick(50,55,57,{yes_bid_size_fp:"9.00"});
  assert.equal(get(50).closed,0);
  tick(60,55,57);
  assert.equal(get(60,"Depth").closed,1);
  const w=get(60);
  assert.equal(w.closed,1);
  assert.equal(w.fees,36);
  assert.equal(w.slip,20);
  assert.equal(w.net,64);
  assert.equal(w.balance,100064);
  assert.equal(get(20).ledger[0].net,undefined);
  assert.equal(get(20).state,"open");
  assert.equal(get(60,"Fade").closed,0);
  tick(81,40,42,{},"timeout");
  assert.equal(get(81,"Fade").state,"missing exit");
  tick(91,30,32);
  tick(101,40,42);
  assert.equal(get(101,"Fade").ledger.length,1);
  assert.equal(get(101,"Station").ledger.length,1);
  tick(111,55,57);
  tick(122,55,57);
  assert.equal(get(122).missed,1);
  for(const n of [132,182,232]){
    tick(n,60+(n-132)/10,62+(n-132)/10);
    tick(n+10,60+(n-132)/10,62+(n-132)/10);
    tick(n+40,60+(n-132)/10,62+(n-132)/10);
  }
  assert.equal(get(272).state,"paused");
  assert.equal(get(272).closed,4);
  globalThis.fetch=async()=>new Response(JSON.stringify(book(30,32)),{headers:{date:new Date(Date.now()-120000).toUTCString()}});
  await poll(db,src);
  assert.ok(db.prepare("SELECT 1 FROM runs WHERE error='stale book'").get());
  console.log("PASS: event depth, station timing, adverse fills, fees, restart, history, outages and loss stop");
} finally {
  globalThis.fetch=original;
  db.close();
  rmSync(dir,{recursive:true,force:true});
}

