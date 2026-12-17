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
const path=join(dir,"temp.sqlite"), original=globalThis.fetch;
let db=open(path);
try {
  assert.throws(()=>parse(src,"{}",now));
  assert.throws(()=>read([{...release,date:date(now+1)}]));
  assert.throws(()=>read([{...release,id:"https://example.invalid"}]));
  const rows=read([release]);
  assert.deepEqual(rows[0].lead.reasons,["Software","Automation"]);
  assert.equal(rows[0].lead.url,"https://www.find-tender.service.gov.uk/Notice/012345-2026");
  for(const change of [{title:"Cleaning"},{procurementMethod:"selective"},
    {status:"cancelled"},{tenderPeriod:{}}])
    assert.equal(read([{...release,tender:{...release.tender,...change}}])[0].lead,null);
  const cpv=read([{...release,tender:{...release.tender,title:"Service",
    classification:{scheme:"CPV",id:"72000000"},value:{currency:"USD",amount:999}}}])[0].lead;
  assert.equal(cpv.amount,null);
  assert.deepEqual(cpv.reasons,["IT services"]);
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
  let called;
  globalThis.fetch=async url=>{called=new URL(url);return Response.json({releases:[]});};
  await poll(db,src);
  assert.equal(called.hostname,"www.find-tender.service.gov.uk");
  assert.ok(called.searchParams.has("publishedFrom"));
  assert.equal(db.prepare("SELECT count(*) n FROM runs WHERE id='fts' AND n=0 AND error IS NULL").get().n,1);
  assert.equal(db.prepare("SELECT count(*) n FROM items").get().n,0);
} finally {
  globalThis.fetch=original;
  db.close();
  rmSync(dir,{recursive:true});
}
