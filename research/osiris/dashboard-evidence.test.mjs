import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script, runInNewContext } from "node:vm";

// Execute the actual panel callbacks with minimal controls and row capture.
function panel(file,from,to,context) {
  const html=readFileSync(new URL(file,import.meta.url),"utf8");
  const js=html.split('<script nonce="__NONCE__">')[1].split("</script>")[0];
  new Script(js);
  const start=js.indexOf(from), end=js.indexOf(to,start);
  assert.ok(start>=0 && end>start);
  runInNewContext(js.slice(start,end),context);
}
const nodes={}, rows={};
const $=id=>nodes[id]??={value:"",replaceChildren(){rows[id]=[]}};
const text=(id,value)=>$(id).textContent=value;
const ui={$,text,set:text,date:String,link:String,signed:String,
  row:(id,...cells)=>rows[id].push(cells),cell:(...args)=>args.join(" "),
  match:()=>true,empty:()=>{},bind(ids,fn){for(const id of ids) $(id).oninput=fn;fn();}};
const agent={target:"SPY",market:"Equity indexes",style:"Trend",marked:30,trades:22,
  netBps:99,wins:16,missing:1,pending:0,ledger:[{made:20,entry:21},{made:10,entry:11}],
  screen:{registeredAt:20,state:"collecting",marked:1,trades:1,wins:0,missing:0,
    pending:0,netBps:-12,adjusted:1}};
panel("research.html",'bind(["dailyQuery"','bind(["eventVenue"',{...ui,
  data:{intelligence:{research:{dailyPaper:{agents:[agent]}}}}});
assert.equal(rows.dailyLedger.length,1);
assert.match(rows.dailyRows[0][2],/-12 bp net/);
assert.match(rows.dailyRows[0][3],/0 wins.*adjusted p/);
$("dailyState").value="missing";
$("dailyState").oninput();
assert.equal(rows.dailyRows.length,0);
$("dailyPeriod").value="history";
$("dailyPeriod").oninput();
assert.equal(rows.dailyLedger.length,2);
assert.match(rows.dailyRows[0][2],/99 bp net/);
assert.doesNotMatch(rows.dailyRows[0][3],/adjusted p/);

const health=[{id:"A",label:"Feed A",ok:3,attempts:3,
  coverage24h:{rate:0.25,observedMs:86400000,longestGapMs:3600000}},
  {id:"B",label:"Feed B"}];
panel("dashboard.html","const feedMap=","function lab()",{...ui,health,
  data:{brief:{feeds:[{id:"A",state:"parsed"},{id:"B",state:"partial"}]}}});
assert.equal(rows.providers.length,2);
$("providerScope").value="gaps";
$("providerScope").oninput();
assert.equal(rows.providers.length,1);
assert.match(rows.providers[0][2],/25.0%.*60 min/);
$("providerScope").value="issues";
$("providerScope").oninput();
assert.equal(rows.providers.length,1);
assert.match(rows.providers[0][1],/partial/);

// Exercise the same ranking and chart inputs used on Overview and Paper tests.
const board={};
panel("research.html","function paperRanks(","const books=",board);
const stock=(target,state,netBps,extra={})=>({
  ...agent,target,contract:target,screen:{...agent.screen,state,netBps,...extra},
  ledger:[{made:25,state:"pending",netBps:100},{made:24,state:"marked",netBps:3},
    {made:20,state:"marked",netBps:-1},{made:19,state:"marked",netBps:99}]
});
const daily=board.paperRanks([
  stock("GAP","data gaps",400,{missing:1}),stock("SHORT","collecting",7),
  stock("CASH","collecting",0,{trades:0}),stock("PASS","review",4),
  stock("LOSS","unconfirmed",-1),stock("OLD","unregistered",66,{registeredAt:null}),
  {...agent,contract:"ABSENT",screen:undefined}
],true);
assert.deepEqual(Array.from(daily.filter(r=>r.scored),r=>r.id),["SHORT","PASS","LOSS"]);
assert.deepEqual(Array.from(daily.filter(r=>r.review),r=>r.id),["PASS"]);
assert.equal(daily.find(r=>r.id==="GAP").group,"blocked");
assert.deepEqual(Array.from(board.recentMarks(daily[0],true)),[-1,3]);

const book=board.paperRanks(["paused","audit failed","missing exit","active"].map(state=>({
  agent:state,closed:2,net:state==="active"?-20:1000,state,
  ledger:[{state:"open",net:40},{state:"closed",net:-32},{state:"closed",net:12}]
})),false);
assert.equal(book.filter(r=>r.scored).length,1);
assert.equal(book[0].group,"behind");
assert.deepEqual(Array.from(board.recentMarks(book[0],false)),[12,-32]);
assert.equal(board.paperRanks([{agent:"empty",closed:0,net:0}],false)[0].group,"waiting");
assert.equal(board.paperRanks([{agent:"even",closed:1,net:0}],false)[0].group,"flat");
