import assert from "node:assert/strict";
import {open,parse,persist,poll,procurement,sources} from "./intelligence.mjs";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

const src=sources.find(s=>s.id==="fts");
const now=Date.UTC(2026,11,16), day=86400000;
const date=t=>new Date(t).toISOString();
const release={ocid:"ocds-test-1",id:"012345-2026",date:date(now-1000),tag:["tender"],
  buyer:{name:"Test Council"},tender:{title:"Software for automated reporting",
    status:"active",procurementMethod:"open",value:{amount:12000,currency:"GBP"},
    tenderPeriod:{endDate:date(now+day)}}};
const read=(releases,t=now)=>parse(src,JSON.stringify({releases}),t);
const dir=mkdtempSync(join(tmpdir(),"eae-tenders-"));
const path=join(dir,"temp.sqlite"), original=globalThis.fetch, originalNow=Date.now;
let db=open(path);
try {
  assert.throws(()=>parse(src,"{}",now));
  assert.throws(()=>read([{...release,date:date(now+1)}]));
  assert.throws(()=>read([{...release,id:"https://example.invalid"}]));
  const rows=read([release]);
  assert.deepEqual(rows[0].lead.reasons,["Software","Automation"]);
  assert.equal(rows[0].lead.url,"https://www.find-tender.service.gov.uk/Notice/012345-2026");
  for(const change of [{title:"Cleaning"},{procurementMethod:"direct"},
    {status:"cancelled"},{tenderPeriod:{}}])
    assert.equal(read([{...release,tender:{...release.tender,...change}}])[0].lead,null);
  const selective=read([{...release,tender:{...release.tender,procurementMethod:"selective"}}])[0].lead;
  assert.equal(selective.method,"selective");
  const cpv=read([{...release,buyer:{id:"buyer"},parties:[{id:"buyer",name:"Party Buyer"}],
    tender:{...release.tender,title:"Service",description:"Data platform migration",
      items:[{classification:{scheme:"CPV",id:"72000000"},
        additionalClassifications:[{scheme:"CPV",id:"48000000"}]}],
      value:{currency:"USD",amount:999}}}])[0].lead;
  assert.equal(cpv.amount,null);
  assert.equal(cpv.buyer,"Party Buyer");
  assert.deepEqual(cpv.reasons,["Data","IT services","Software"]);
  assert.equal(persist(db,"fts",rows,now,1),1);
  assert.equal(persist(db,"fts",rows,now+1,1),0);
  assert.equal(procurement(db,now-1).count,0);
  assert.equal(procurement(db,now+day).count,0);
  db.close();
  db=open(path);
  assert.equal(procurement(db,now+1).leads[0].seen,now);
  const update={...release,id:"012346-2026",date:date(now+2),tag:["tenderUpdate"],
    tender:{...release.tender,tenderPeriod:{endDate:date(now+14*day)}}};
  persist(db,"fts",read([update],now+2),now+2,1);
  assert.equal(procurement(db,now+2).dueWeek,0);
  assert.equal(procurement(db,now+2).count,1);
  const award={...release,id:"012347-2026",date:date(now+3),tag:["award"]};
  persist(db,"fts",read([award],now+3),now+3,1);
  assert.equal(procurement(db,now+3).count,0);
  assert.equal(procurement(db,now).dueWeek,1);
  const liveAt=Date.now(), live={...release,ocid:"ocds-live-1",id:"654321-2026",
    date:date(liveAt-1000),tender:{...release.tender,tenderPeriod:{endDate:date(liveAt+day)}}};
  const calls=[];
  Date.now=()=>liveAt;
  globalThis.fetch=async url=>{
    const called=new URL(url);calls.push(called);
    return Response.json(called.searchParams.has("cursor") ? {releases:[live]} :
      {releases:[live],links:{next:src.url+"?cursor=next"}});
  };
  await poll(db,src);
  assert.equal(calls.length,2);
  assert.equal(calls[0].hostname,"www.find-tender.service.gov.uk");
  assert.ok(calls[0].searchParams.has("updatedFrom"));
  assert.ok(calls[0].searchParams.has("updatedTo"));
  assert.ok(!calls[0].searchParams.has("publishedFrom"));
  assert.equal(calls[1].searchParams.get("cursor"),"next");
  const receipt=procurement(db,Date.now()).receipt;
  assert.equal(receipt.pages,2);
  assert.equal(receipt.releases,1);
  assert.equal(receipt.complete,true);
  const lastRun=db.prepare("SELECT n,error FROM runs WHERE id='fts' ORDER BY t DESC LIMIT 1").get();
  assert.equal(lastRun.n,1);
  assert.equal(lastRun.error,null);
  assert.equal(db.prepare("SELECT count(*) n FROM items").get().n,0);
  const retry=[];
  Date.now=()=>liveAt+10000;
  globalThis.fetch=async url=>{
    const called=new URL(url);retry.push(called);
    return Response.json({releases:[live],links:{next:src.url+"?cursor=again"}});
  };
  await poll(db,src);
  assert.equal(retry.length,4);
  assert.equal(retry[0].searchParams.get("updatedFrom"),
    new Date(receipt.windowTo).toISOString().replace(/\.\d{3}Z$/,"Z"));
  const partial=procurement(db,liveAt+10000).receipt;
  assert.equal(partial.pages,4);
  assert.equal(partial.complete,false);
  assert.equal(partial.releases,1);
} finally {
  globalThis.fetch=original;
  Date.now=originalNow;
  db.close();
  rmSync(dir,{recursive:true});
}
