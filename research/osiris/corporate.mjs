// Passive corporate disclosures only. Never visit a candidate's website.
import {readFileSync,statSync} from "node:fs";
import {createHash} from "node:crypto";
import {inflateRawSync,crc32} from "node:zlib";
import {join} from "node:path";

const day=86400000, interval=15*60000;
const registry="https://rdap.verisign.com/com/v1/domain/";
const trades={
  "Garage doors":["garagedoor","garage"],"Heating & cooling":["hvac","heating","airconditioning"],
  Plumbing:["plumbing"],Roofing:["roofing"],Dental:["dental","dentistry"],
  Veterinary:["veterinary","veterinarian","vetcare"],"Pest control":["pestcontrol"],
  Landscaping:["landscaping","lawncare"],Fencing:["fencing"],Pools:["poolservice","pools"],
  "Auto glass":["autoglass"],Electrical:["electrical"],Cleaning:["cleaning"],
  Accounting:["accounting","bookkeeping"],"Home care":["homecare"],Construction:["construction","builders"]
};
const suffix=/(group|partners|holdings|alliance|brands)$/;
export function classify(domain){
  if(!/^[a-z][a-z0-9-]{2,61}[a-z0-9]\.com$/.test(domain)||domain.includes("--"))return;
  const key=domain.slice(0,-4).replaceAll("-","");
  const word=key.match(suffix)?.[1];
  const base=key.replace(suffix,"");
  for(const [trade,terms] of Object.entries(trades)){
    const term=terms.find(t=>base.endsWith(t));
    if(term && base.length>=term.length+3)
      return {domain,key,trade,cohort:word?"group":"control"};
  }
}
export function issuer(title){
  const m=/^(D(?:\/A)?) - (.+) \((\d{10})\) \(Filer\)$/.exec(title);
  if(!m)return;
  const key=m[2].toLowerCase().replace(/[.,]/g,"").replace(/\s+(llc|inc|corp|lp|ltd|llp|corporation|limited)$/,"").replace(/[ &'-]/g,"");
  if(!/^[a-z][a-z0-9]{2,62}$/.test(key))return;
  return {key,company:m[2],cik:m[3],form:m[1]};
}
export function initCorporate(db){
  db.exec(`
    CREATE TABLE IF NOT EXISTS corp_names_v1(domain TEXT PRIMARY KEY,slug TEXT,trade TEXT,cohort TEXT,origin TEXT,seen INTEGER);
    CREATE INDEX IF NOT EXISTS corp_slug ON corp_names_v1(slug);
    CREATE TABLE IF NOT EXISTS corp_forms_v1(link TEXT PRIMARY KEY,slug TEXT,company TEXT,cik TEXT,form TEXT,published INTEGER,seen INTEGER,seed INTEGER);
    CREATE INDEX IF NOT EXISTS corp_match ON corp_forms_v1(slug,seen);
    CREATE TABLE IF NOT EXISTS corp_checks_v1(t INTEGER PRIMARY KEY,domain TEXT,status TEXT,registered INTEGER,ms INTEGER);
    CREATE INDEX IF NOT EXISTS corp_checks ON corp_checks_v1(domain,t);
    CREATE TABLE IF NOT EXISTS corp_pairs_v1(brand TEXT,token TEXT,seen INTEGER,names TEXT,PRIMARY KEY(brand,token));
    CREATE TABLE IF NOT EXISTS corp_downloads_v1(t INTEGER PRIMARY KEY,name TEXT,status TEXT,added INTEGER,ms INTEGER);
    CREATE TABLE IF NOT EXISTS corp_lists_v1(digest TEXT PRIMARY KEY,t INTEGER,n INTEGER,added INTEGER);
    CREATE TABLE IF NOT EXISTS corp_trials_v1(domain TEXT PRIMARY KEY,issued INTEGER,due INTEGER);
  `);
}
function add(db,c,origin,now){
  return db.prepare("INSERT OR IGNORE INTO corp_names_v1 VALUES(?,?,?,?,?,?)")
    .run(c.domain,c.key,c.trade,c.cohort,origin,now).changes;
}
export function recordForm(db,row,now,seed){
  const f=issuer(row.name);
  if(!f)return;
  db.prepare("INSERT OR IGNORE INTO corp_forms_v1 VALUES(?,?,?,?,?,?,?,?)")
    .run(row.link,f.key,f.company,f.cik,f.form,row.time,now,seed);
  const c=classify(f.key+".com");
  if(c)add(db,c,"filing",now);
}
// Same-batch co-brand spellings are leads only. No inference of ownership.
const brands=["amazon","microsoft","google","apple","nvidia","adobe","salesforce","oracle","cisco","walmart","netflix","shopify","paypal","uber","samsung"];
export function importNames(db,body,now){
  const digest=createHash("sha256").update(body).digest("hex");
  if(db.prepare("SELECT 1 FROM corp_lists_v1 WHERE digest=?").get(digest))return 0;
  if(body.length>16000000||body.split("\n",300001).length>300000)throw Error("list too large");
  const candidates=new Map(),pairs=new Map();
  let n=0;
  for(const line of body.split(/\r?\n/)){
    const name=line.trim().toLowerCase();
    if(!name.endsWith(".com"))continue;
    n++;
    if(/^[a-z][a-z0-9-]{2,61}[a-z0-9]\.com$/.test(name)){
      const stem=name.slice(0,-4).replaceAll("-","");
      for(const brand of brands){
        const token=stem.startsWith(brand)?stem.slice(brand.length):
          stem.endsWith(brand)?stem.slice(0,-brand.length).replace(/by$/,""):"";
        if(!/^[a-z]{3,20}$/.test(token)||token===brand||/^(app|shop|store|support|login|help|online|cloud|pay|sale|deals)$/.test(token))continue;
        const id=brand+":"+token;
        if(!pairs.has(id))pairs.set(id,new Map());
        pairs.get(id).set(stem,name);
      }
    }
    const c=classify(name);
    if(c)candidates.set(name,c);
    if(candidates.size>5000||pairs.size>10000)throw Error("unexpected list composition");
  }
  if(!n)throw Error("no .com names");
  db.exec("BEGIN IMMEDIATE");
  try{
    const save=db.prepare("INSERT OR IGNORE INTO corp_pairs_v1 VALUES(?,?,?,?)");
    for(const [id,names] of pairs)if(names.size>=2)
      save.run(...id.split(":"),now,JSON.stringify([...names.values()]));
    let added=0;
    for(const c of candidates.values())added+=add(db,c,"list",now);
    db.prepare("INSERT INTO corp_lists_v1 VALUES(?,?,?,?)").run(digest,now,n,added);
    db.exec("COMMIT");
    return added;
  }catch(e){db.exec("ROLLBACK");throw e;}
}
export function registration(domain,body,now){
  if(body?.objectClassName!=="domain"||body.ldhName?.toLowerCase()!==domain)return null;
  const events=body.events?.filter(e=>e.eventAction==="registration")??[];
  const t=Date.parse(events[0]?.eventDate);
  return events.length===1 && t>0 && t<=now?t:null;
}
export async function checkName(db,request=fetch,clock=Date.now){
  const start=clock();
  const last=db.prepare("SELECT t,status FROM corp_checks_v1 ORDER BY t DESC LIMIT 1").get();
  if(last && start-last.t<(last.status==="HTTP 429"?day:interval))return;
  const next=db.prepare(`SELECT n.* FROM corp_names_v1 n LEFT JOIN corp_checks_v1 c USING(domain)
    WHERE n.seen BETWEEN ? AND ? GROUP BY n.domain
    HAVING count(c.t)=0 OR (count(c.t)<3 AND max(c.t)<=? AND
      sum(CASE WHEN status IN ('registered','HTTP 404') THEN 1 ELSE 0 END)=0)
    ORDER BY n.seen DESC,n.domain LIMIT 1`).get(start-7*day,start,start-day);
  if(!next)return;
  let status="unavailable",registered=null;
  try{
    const res=await request(registry+next.domain,{signal:AbortSignal.timeout(10000),redirect:"error"});
    if(!res.ok)status="HTTP "+res.status;
    else{
      registered=registration(next.domain,await res.json(),clock());
      status=registered===null?"invalid record":"registered";
    }
  }catch{}
  const now=clock();
  db.exec("BEGIN IMMEDIATE");
  try{
    db.prepare("INSERT INTO corp_checks_v1 VALUES(?,?,?,?,?)").run(now,next.domain,status,registered,now-start);
    // Never backdate an alert to the registry date, or re-label a filing-derived candidate.
    if(!db.prepare("SELECT 1 FROM corp_trials_v1 JOIN corp_names_v1 USING(domain) WHERE slug=?").get(next.slug)
      && next.origin==="list" && registered!==null && now-registered<=30*day &&
      !db.prepare("SELECT 1 FROM corp_forms_v1 WHERE slug=? AND seen<=?").get(next.slug,now)){
      db.prepare("INSERT OR IGNORE INTO corp_trials_v1 VALUES(?,?,?)").run(next.domain,now,now+90*day);
    }
    db.exec("COMMIT");
  }catch(e){db.exec("ROLLBACK");throw e;}
}
export async function corporateTick(db,dir){
  try{
    const path=join(dir,"domains.txt"),stat=statSync(path);
    if(!stat.isFile()||stat.size>16000000)throw Error("invalid domain list");
    if(stat.mtimeMs>(db.prepare("SELECT max(t) t FROM corp_lists_v1").get().t??0))
      importNames(db,readFileSync(path,"utf8"),Date.now());
  }catch(e){if(e.code!=="ENOENT")console.warn("Domain list skipped");}
  await dailyList(db);
  await checkName(db);
}

// Reconstruct as-of from append-only receipts. The endpoint is a name match in
// the captured feed, never an acquisition, owner attribution or trading signal.
export function corporateView(db,now){
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='corp_trials_v1'").get())return null;
  const pairs=db.prepare("SELECT * FROM corp_pairs_v1 WHERE seen<=? ORDER BY seen DESC,brand LIMIT 50")
    .all(now).map(r=>({...r,names:JSON.parse(r.names)}));
  const list=db.prepare("SELECT t,n,added FROM corp_lists_v1 WHERE t<=? ORDER BY t DESC LIMIT 1").get(now);
  const download=db.prepare("SELECT * FROM corp_downloads_v1 WHERE t<=? ORDER BY t DESC LIMIT 1").get(now);
  const registryHealth=db.prepare(`SELECT count(*) attempts, count(CASE WHEN status='registered' THEN 1 END) verified,
    count(CASE WHEN status='HTTP 404' THEN 1 END) absent, max(t) last
    FROM corp_checks_v1 WHERE t BETWEEN ? AND ?`).get(now-day,now);
  const downloadHealth=db.prepare(`SELECT count(*) attempts,count(CASE WHEN status IN ('parsed','unchanged') THEN 1 END) ok
    FROM corp_downloads_v1 WHERE t BETWEEN ? AND ?`).get(now-7*day,now);
  const checks=db.prepare(`SELECT t FROM runs WHERE id='formd' AND error IS NULL AND t<=? ORDER BY t`).all(now);
  const gaps=[];
  let prior=0;
  for(const {t} of [...checks,{t:now}]){
    if(t-prior>1800000)gaps.push([prior,t]);
    prior=t;
  }
  const windows={};
  for(const days of [7,30,90]){
    windows[days]={};
    for(const group of ["group","control"])
      windows[days][group]={open:0,early:0,matches:0,misses:0,gaps:0,matchedWithGap:0};
  }
  const cohorts=windows[90];
  const scores=new Map();
  let gapIndex=0;
  const trials=db.prepare(`SELECT n.domain,n.cohort,x.issued,x.due,h.seen hit,h.link evidence
    FROM corp_trials_v1 x JOIN corp_names_v1 n USING(domain)
    LEFT JOIN corp_forms_v1 h ON h.link=(SELECT f.link FROM corp_forms_v1 f WHERE f.slug=n.slug AND f.form='D' AND f.seed=0
      AND f.published>x.issued AND f.seen>x.issued AND f.seen<=min(x.due,?)
      ORDER BY f.seen,f.link LIMIT 1) WHERE x.issued<=? ORDER BY x.issued`).all(now,now);
  for(const trial of trials){
    while(gapIndex<gaps.length&&gaps[gapIndex][1]<=trial.issued)gapIndex++;
    for(const days of [7,30,90]){
      const due=trial.issued+days*day,hit=trial.hit && trial.hit<=due;
      // Clip outages to the trial window. A later outage cannot change an expired result.
      let i=gapIndex;
      while(i<gaps.length && gaps[i][0]<due &&
        Math.min(due,gaps[i][1])-Math.max(trial.issued,gaps[i][0])<=1800000)i++;
      const incomplete=i<gaps.length && gaps[i][0]<due;
      const state=now<due?(hit?"early":"open"):incomplete?"gaps":hit?"matches":"misses";
      const counts=windows[days][trial.cohort];
      counts[state]++;
      if(state==="gaps"&&hit)counts.matchedWithGap++;
      if(days===90)scores.set(trial.domain,{...trial,state});
    }
  }
  const sectors=db.prepare(`SELECT trade,origin,cohort,count(*) n,
    count(CASE WHEN seen>? THEN 1 END) week,
    count(CASE WHEN seen<=? AND seen>? THEN 1 END) previous
    FROM corp_names_v1 WHERE seen BETWEEN ? AND ? GROUP BY trade,origin,cohort ORDER BY n DESC,trade`)
    .all(now-7*day,now-7*day,now-14*day,now-90*day,now);
  const candidates=db.prepare(`SELECT n.*,c.t checked,c.status,c.registered,
    f.company,f.cik,f.form,f.published,f.seen filingSeen,f.link,f.seed
    FROM corp_names_v1 n
    LEFT JOIN corp_checks_v1 c ON c.t=(SELECT max(t) FROM corp_checks_v1 WHERE domain=n.domain AND t<=?)
    LEFT JOIN corp_forms_v1 f ON f.link=(SELECT link FROM corp_forms_v1 WHERE slug=n.slug AND seen<=?
      ORDER BY seen DESC,published DESC,link LIMIT 1)
    WHERE n.seen<=? ORDER BY max(n.seen,coalesce(c.t,0),coalesce(f.seen,0)) DESC,n.domain LIMIT 300`)
    .all(now,now,now)
    .map(r=>({...r,registry:registry+r.domain,trial:scores.get(r.domain)}));
  return {schema:"eae.corporate.v1",researchOnly:true,pairs,list,download,downloadHealth,registryHealth,cohorts,windows,sectors,candidates,
    policy:{days:90,horizons:[7,30,90],maxRegistrationAgeDays:30,maxPollGapMinutes:30,outcome:"subsequent observed Form D name match"}};
}

// The public sample contains raw names only. Accept one bounded text member,
// never extract files to disk or follow arbitrary links from the listing.
const listing="https://www.whoisds.com/newly-registered-domains";
export function archiveUrl(html,now){
  for(let i=1;i<=3;i++){
    const name=new Date(now-day*i).toISOString().slice(0,10)+".zip";
    const key=Buffer.from(name).toString("base64");
    for(const m of html.matchAll(/href\s*=\s*["']([^"'<>]+)["']/gi)){
      if(!m[1].includes("newly-registered-domains/"))continue;
      const u=new URL(m[1],listing);
      if(u.origin==="https://www.whoisds.com"&&!u.username&&!u.password&&!u.search&&!u.hash&&
        decodeURIComponent(u.pathname).replace(/^\/+/, "/")==="/whois-database/newly-registered-domains/"+key+"/nrd")
        return {url:u.href,name};
    }
  }
  throw Error("no recent free archive");
}
export function unzipNames(b){
  const end=b.length-22;
  if(end<76||b.readUInt32LE(end)!==0x06054b50||b.readUInt16LE(end+10)!==1||
     b.readUInt32LE(0)!==0x04034b50)throw Error("zip format");
  const c=b.readUInt32LE(end+16);
  if(c+46>end||b.readUInt32LE(c)!==0x02014b50||b.readUInt32LE(c+42)!==0||
     (b.readUInt16LE(c+8)&1))throw Error("directory");
  const size=b.readUInt32LE(c+24),length=b.readUInt32LE(c+20),method=b.readUInt16LE(c+10);
  const offset=30+b.readUInt16LE(26)+b.readUInt16LE(28);
  if(size>16000000||offset+length>c||![0,8].includes(method))throw Error("size or encoding");
  const src=b.subarray(offset,offset+length);
  const raw=method===0?src:inflateRawSync(src,{maxOutputLength:16000000});
  if(raw.length!==size||crc32(raw)!==b.readUInt32LE(c+16))throw Error("integrity");
  const body=raw.toString("utf8");
  if(body.includes("\0")||body.split("\n",1001).length<1001)throw Error("short list");
  return body;
}
async function readBounded(request,url,max){
  const res=await request(url,{redirect:"error",signal:AbortSignal.timeout(20000)});
  if(!res.ok)throw Error("HTTP "+res.status);
  const chunks=[];
  let n=0;
  for await(const chunk of res.body){
    if((n+=chunk.length)>max)throw Error("oversize");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
export async function dailyList(db,request=fetch,clock=Date.now){
  const start=clock();
  const last=db.prepare("SELECT t FROM corp_downloads_v1 ORDER BY t DESC LIMIT 1").get();
  if(last && start-last.t<6*3600000)return;
  let name=null,status="unavailable",added=0;
  try{
    const entry=archiveUrl((await readBounded(request,listing,750000)).toString(),start);
    name=entry.name;
    if(db.prepare("SELECT 1 FROM corp_downloads_v1 WHERE name=? AND status='parsed'").get(name)){
      status="unchanged";
    }else{
      const body=unzipNames(await readBounded(request,entry.url,8000000));
      added=importNames(db,body,clock());
      status="parsed";
    }
  }catch(e){status=/^HTTP \d+$/.test(e.message)?e.message:"download or format error";}
  db.prepare("INSERT INTO corp_downloads_v1 VALUES(?,?,?,?,?)").run(clock(),name,status,added,clock()-start);
}
