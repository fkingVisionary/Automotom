import {initCorporate,recordForm,corporateView,corporateTick} from "./corporate.mjs";
import {filings,filing,init,registerPairs,book,advanceBook,research,venues,eventBooks,advanceEvents,recordEventPoll} from "./research.mjs";
import {
  paths,
  impacts,
  leaders,
  linkCalls,
  readLinks,
  compare,
  initImpactRegistry,
  registerImpactContracts,
  initDaily, issueDaily, dailyAgents, registerDailyContracts,
} from "./relationships.mjs";
import { extraFeeds, wide, ingest, positioning } from "./breadth.mjs";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
const hour = 3600000;
const currencies =
  "BTC ETH SOL XRP ADA DOGE AVAX LINK LTC DOT BCH XLM UNI AAVE NEAR SUI ATOM HBAR SHIB ICP ETC FIL ALGO APT INJ ARB OP POL TRX USDC".split(
    " ",
  );
const series = [
  ["SP500", "S&P 500", "Equity indices", "points"],
  ["NASDAQCOM", "Nasdaq Composite", "Equity indices", "points"],
  ["DJIA", "Dow Jones", "Equity indices", "points"],
  ["VIXCLS", "VIX", "Volatility", "points"],
  ["PWHEAMTUSDM", "Wheat", "Crops", "USD/t"],
  ["PMAIZMTUSDM", "Maize", "Crops", "USD/t"],
  ["PSOYBUSDM", "Soybeans", "Crops", "USD/t"],
  ["PRICENPQUSDM", "Rice", "Crops", "USD/t"],
  ["PCOFFOTMUSDM", "Arabica", "Crops", "¢/lb"],
  ["PCOCOUSDM", "Cocoa", "Crops", "USD/t"],
  ["PSUGAISAUSDM", "Sugar", "Crops", "¢/lb"],
  ["PCOPPUSDM", "Copper", "Metals", "USD/t"],
  ["PALUMUSDM", "Aluminium", "Metals", "USD/t"],
  ["PNICKUSDM", "Nickel", "Metals", "USD/t"],
  ["PZINCUSDM", "Zinc", "Metals", "USD/t"],
  ["PIORECRUSDM", "Iron ore", "Metals", "USD/t"],
  ["DFII10", "US 10Y real yield", "Rates", "%"],
  ["T10YIE", "US 10Y breakeven", "Rates", "%"],
  ["BAMLC0A0CM", "Investment grade OAS", "Credit", "%"],
  ["BAMLH0A0HYM2", "High yield OAS", "Credit", "%"],
  ["UNRATE", "US unemployment", "Economy", "%"],
  ["CPIAUCSL", "US CPI", "Economy", "index"],
  ["ICSA", "Initial claims", "Economy", "claims"],
  ["PAYEMS", "Nonfarm payrolls", "Economy", "thousand"],
];
export const sources = [
  ["fts","UK Find a Tender","Procurement",30,
    "https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages"],
  ...filings,
  ["formd","SEC Form D","Fundraising",10,"https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=D&count=100&output=atom"],
  ...extraFeeds,
  [
    "bulk",
    "Coinbase reference",
    "Crypto",
    15,
    "https://api.coinbase.com/v2/exchange-rates?currency=USD",
  ],
  [
    "fx",
    "ECB reference",
    "FX",
    240,
    "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml",
  ],
  ...["XAU", "XAG", "XPT", "XPD"].map((code) => [
    code,
    { XAU: "Gold", XAG: "Silver", XPT: "Platinum", XPD: "Palladium" }[code],
    "Metals",
    30,
    "https://api.gold-api.com/price/" + code,
  ]),
  ..."TLT IEF SHY BND LQD HYG TIP GLD SLV DBA CORN WEAT SOYB USO SPY QQQ"
    .split(" ")
    .map((code) => [
      "etf-" + code,
      code,
      "ETFs",
      360,
      "https://api.stockanalysis.com/api/symbol/e/" +
        code +
        "/history?range=1Y",
    ]),
  ..."AAPL MSFT NVDA GOOGL AMZN META TSLA JPM XOM CAT BHP WMT"
    .split(" ")
    .map((code) => [
      "stock-" + code,
      code,
      "Stocks",
      360,
      "https://api.stockanalysis.com/api/symbol/s/" +
        code +
        "/history?range=1Y",
    ]),
  ...series.map(([code, label, group]) => [
    code,
    label,
    group,
    360,
    "https://fred.stlouisfed.org/graph/fredgraph.csv?id=" + code,
  ]),
  [
    "btc",
    "BTC / USD",
    "Replay",
    30,
    "https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=3600",
  ],
  [
    "eth",
    "ETH / USD",
    "Replay",
    30,
    "https://api.exchange.coinbase.com/products/ETH-USD/candles?granularity=3600",
  ],
  [
    "rates",
    "New York Fed",
    "Rates",
    60,
    "https://markets.newyorkfed.org/api/rates/all/latest.json",
  ],
  [
    "faa",
    "FAA disruptions",
    "Aviation",
    10,
    "https://nasstatus.faa.gov/api/airport-status-information",
  ],
  [
    "fed",
    "Federal Reserve",
    "Policy",
    15,
    "https://www.federalreserve.gov/feeds/press_all.xml",
  ],
  [
    "sec3",
    "SEC 8-K",
    "Companies",
    10,
    "https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=8-K&count=40&output=atom",
  ],
  ["eia", "EIA", "Energy", 60, "https://www.eia.gov/rss/todayinenergy.xml"],
  [
    "white2",
    "White House",
    "Policy",
    15,
    "https://www.whitehouse.gov/briefings-statements/feed/",
  ],
  [
    "uk",
    "UK Foreign Office",
    "Diplomacy",
    30,
    "https://www.gov.uk/government/organisations/foreign-commonwealth-development-office.atom",
  ],
  ["ecb", "ECB", "Policy", 30, "https://www.ecb.europa.eu/rss/press.html"],
  [
    "rba",
    "RBA",
    "Policy",
    30,
    "https://www.rba.gov.au/rss/rss-cb-media-releases.xml",
  ],
  [
    "sec2",
    "SEC releases",
    "Companies",
    30,
    "https://www.sec.gov/news/pressreleases.rss",
  ],
  [
    "justice",
    "US Justice",
    "Companies",
    30,
    "https://www.justice.gov/news/rss?type=press_release",
  ],
  [
    "bbc",
    "BBC World",
    "World",
    15,
    "https://feeds.bbci.co.uk/news/world/rss.xml",
  ],
  [
    "biz",
    "BBC Business",
    "Business",
    15,
    "https://feeds.bbci.co.uk/news/business/rss.xml",
  ],
  [
    "treasury",
    "US Treasury",
    "Rates",
    120,
    "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value=" +
      new Date().getUTCFullYear(),
  ],
  ...[
    ["fred", "WTI", "DCOILWTICO"],
    ["brent", "Brent", "DCOILBRENTEU"],
    ["gas", "Henry Hub", "DHHNGSP"],
  ].map(([id, label, series]) => [
    id,
    label,
    "Energy",
    240,
    "https://fred.stlouisfed.org/graph/fredgraph.csv?id=" + series,
  ]),
].map(([id, label, group, minutes, url]) => ({
  id,
  label,
  group,
  minutes,
  url,
}));
const clean = (v) =>
  v
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#(?:39|8217);/g, "'")
    .replace(/\s+/g, " ")
    .trim();
function tag(s, key) {
  return clean(
    new RegExp(
      "<" + key + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + key + ">",
      "i",
    ).exec(s)?.[1] ?? "",
  );
}
const tenderTopics=[
  ["Software",/\b(software|saas|web development|application development)\b/i],
  ["Automation",/\b(workflow automation|process automation|robotic process automation|automated reporting)\b/i],
  ["Data",/\b(data (integration|migration|engineering|warehouse|analytics|platform)|business intelligence|dashboards?)\b/i],
];
function tenderRows(body,now) {
  if(!Array.isArray(body?.releases)) throw Error("invalid releases");
  return body.releases.map(r=>{
    const published=Date.parse(r?.date), t=r?.tender;
    if(!Number.isFinite(published)||published>now||!Array.isArray(r.tag)||
      ![r.id,r.ocid].every(v=>typeof v==="string" && /^[\w.-]{1,150}$/.test(v)))
      throw Error("invalid release");
    const title=clean(String(t?.title??"")).slice(0,240);
    const description=clean(String(t?.description??""));
    const buyerParty=Array.isArray(r.parties) && r.parties.find(p=>p?.id===r.buyer?.id);
    const buyer=clean(String(r.buyer?.name??buyerParty?.name??"")).slice(0,160);
    const deadline=Date.parse(t?.tenderPeriod?.endDate);
    const reasons=tenderTopics.filter(([,pattern])=>pattern.test(title+" "+description)).map(([name])=>name);
    const classes=[t?.classification,...(Array.isArray(t?.items)?t.items.flatMap(item=>
      [item?.classification,...(Array.isArray(item?.additionalClassifications)?item.additionalClassifications:[])]):[])];
    if(classes.some(c=>c?.scheme==="CPV" && /^72\d{6}$/.test(c.id))) reasons.push("IT services");
    if(classes.some(c=>c?.scheme==="CPV" && /^48\d{6}$/.test(c.id))) reasons.push("Software");
    const active=t?.status==="active" && ["open","selective"].includes(t.procurementMethod) &&
      r.tag.length>0 && r.tag.every(tag=>["tender","tenderUpdate","tenderAmendment"].includes(tag));
    const notice=r.id.match(/(?:^|-)(\d{6}-\d{4})$/)?.[1];
    const amount=t?.value?.currency==="GBP" && Number.isFinite(t.value.amount) && t.value.amount>0
      ?t.value.amount:null;
    const lead=active && title && notice && reasons.length && deadline>published ?
      {title,buyer,deadline,reasons:[...new Set(reasons)],amount,method:t.procurementMethod,
        url:"https://www.find-tender.service.gov.uk/Notice/"+notice}:null;
    return {ocid:r.ocid,release:r.id,published,lead};
  });
}

export function procurement(db,now) {
  const available=db.prepare("SELECT 1 FROM sqlite_master WHERE name='tenders_v1'").get();
  const leads=[];
  if(available) {
    const rows=db.prepare(`WITH ranked AS (
      SELECT *,row_number() OVER (PARTITION BY ocid ORDER BY published DESC,lead IS NOT NULL,seen DESC,release DESC) rank
      FROM tenders_v1 WHERE seen<=? AND published>=?)
      SELECT * FROM ranked WHERE rank=1 AND lead IS NOT NULL`).all(now,now-90*24*hour);
    for(const {ocid,release,published,seen,lead} of rows) {
      const item=JSON.parse(lead);
      if(item.deadline>now) leads.push({...item,ocid,release,published,seen});
    }
  }
  leads.sort((a,b)=>a.deadline-b.deadline || a.ocid.localeCompare(b.ocid));
  const receipt=available && db.prepare("SELECT * FROM procurement_polls_v1 WHERE t<=? ORDER BY t DESC LIMIT 1").get(now);
  return {schema:"eae.procurement.v1",researchOnly:true,count:leads.length,
    dueWeek:leads.filter(l=>l.deadline<=now+7*24*hour).length,
    receipt:receipt?{at:receipt.t,pages:receipt.pages,releases:receipt.releases,
      complete:!receipt.truncated,windowFrom:receipt.window_from,windowTo:receipt.window_to}:null,
    leads:leads.slice(0,100)};
}

export function parse(src, text, now) {
  const { id, url } = src;
  if(id==="fts") return tenderRows(JSON.parse(text),now);
  const rows = [];
  const push = (name, time, value, link = url, unit = "") => {
    if (
      !name ||
      !Number.isFinite(time) ||
      time <= 0 ||
      time > now ||
      (value !== null && !Number.isFinite(value))
    )
      return;
    let href;
    try {
      const actual = new URL(link, url);
      if (
        actual.protocol !== "https:" ||
        actual.username ||
        actual.password ||
        (actual.hostname !== new URL(url).hostname &&
          !(id === "bbc" || id === "biz"
            ? "www.bbc.co.uk www.bbc.com".split(" ").includes(actual.hostname)
            : false))
      )
        return;
      href = actual.href;
    } catch {
      return;
    }
    rows.push({ name: name.slice(0, 300), time, value, link: href, unit });
  };
  if (wide.has(id)) ingest(src, text, now, push);
  else if (id === "bulk") {
    const body = JSON.parse(text).data;
    if (body.currency !== "USD") throw Error("currency");
    for (const code of currencies) {
      const v = Number(body.rates[code]);
      if (v > 0 && Number.isFinite(v) && typeof body.rates[code] !== "boolean")
        push(code, now, 1 / v, url, "USD");
    }
  } else if (id === "fx") {
    for (const day of text.matchAll(
      /<Cube time=["']([0-9-]+)["']>([\s\S]*?)<\/Cube>/g,
    )) {
      for (const rate of day[2].matchAll(
        /<Cube currency=["']([A-Z]{3})["'] rate=["']([0-9.]+)["']/g,
      ))
        if (+rate[2] > 0)
          push("EUR/" + rate[1], Date.parse(day[1]), +rate[2], url, rate[1]);
    }
  } else if (["XAU", "XAG", "XPT", "XPD"].includes(id)) {
    const r = JSON.parse(text);
    if (r.symbol === id && r.currency === "USD" && r.price > 0)
      push(src.label, Date.parse(r.updatedAt), r.price, url, "USD/oz");
  } else if (id.startsWith("stock-") || id.startsWith("etf-")) {
    const r = JSON.parse(text);
    if (r.status === 200)
      for (const bar of r.data) {
        const t = Date.parse(bar.t);
        if (
          t < Math.floor(now / 86400000) * 86400000 &&
          bar.c > 0 &&
          bar.l <= bar.c &&
          bar.c <= bar.h
        )
          push(src.label, t, bar.c, url, "USD");
      }
  } else if (id === "btc" || id === "eth") {
    for (const [sec, low, high, open, close] of JSON.parse(text)) {
      if (
        ![sec, low, high, open, close].every(Number.isFinite) ||
        sec % 3600 ||
        low <= 0 ||
        Math.min(open, close) < low ||
        Math.max(open, close) > high
      )
        continue;
      push(src.label, sec * 1000 + hour, close, url, "USD");
    }
  } else if (
    ["fred", "brent", "gas"].includes(id) ||
    series.some((r) => r[0] === id)
  ) {
    const unit =
      series.find((r) => r[0] === id)?.[3] ??
      (id === "gas" ? "$/MMBtu" : "$/bbl");
    const lines = text.trim().split(/\r?\n/);
    if (lines[0].split(",")[1] !== new URL(url).searchParams.get("id"))
      throw Error("series");
    for (const line of lines.slice(-400)) {
      const [date, v] = line.split(",");
      if (v?.trim()) push(src.label, Date.parse(date), Number(v), url, unit);
    }
  } else if (id === "rates") {
    for (const r of JSON.parse(text).refRates)
      if (["SOFR", "EFFR", "OBFR", "TGCR", "BGCR"].includes(r.type))
        push(
          r.type,
          Date.parse(r.effectiveDate),
          Number.isFinite(r.percentRate) ? r.percentRate : NaN,
          url,
          "%",
        );
  } else if (id === "treasury") {
    for (const m of text.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)) {
      const t = Date.parse(tag(m[1], "d:NEW_DATE").slice(0, 10));
      for (const k of [
        "1MONTH",
        "1_5MONTH",
        "2MONTH",
        "3MONTH",
        "4MONTH",
        "6MONTH",
        "1YEAR",
        "2YEAR",
        "3YEAR",
        "5YEAR",
        "7YEAR",
        "10YEAR",
        "20YEAR",
        "30YEAR",
      ]) {
        const v = tag(m[1], "d:BC_" + k);
        if (v)
          push(
            "US " +
              k.replace("_", ".").replace("YEAR", "Y").replace("MONTH", "M"),
            t,
            Number(v),
            url,
            "%",
          );
      }
    }
  } else if (id === "faa") {
    if (!text.includes("</AIRPORT_STATUS_INFORMATION>"))
      throw Error("FAA format");
    const codes = [
      ...new Set(
        [...text.matchAll(/<ARPT>([A-Z0-9]+)<\/ARPT>/gi)].map((m) => m[1]),
      ),
    ];
    push(
      "FAA airports listed",
      Date.parse(tag(text, "Update_Time")),
      codes.length,
      url,
      "airports",
    );
  } else {
    for (const m of text.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
      const entry = m[2],
        name = tag(entry, "title"),
        date =
          tag(entry, "pubDate") ||
          tag(entry, "updated") ||
          tag(entry, "dc:date");
      const link =
        tag(entry, "link") || entry.match(/<link\b[^>]*href="([^"]+)"/)?.[1];
      if (src.group==="Deals"&&!filing(id,name))continue;
      if(id==="formd"&&!/^D(?:\/A)? - .+ \(\d{10}\) \(Filer\)$/.test(name))continue;
      if (link) push(name, Date.parse(date), null, clean(link));
    }
  }
  if (!rows.length) throw Error("no valid rows");
  return rows;
}
export function open(path) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS items(id TEXT,name TEXT,t INTEGER,v REAL,link TEXT,unit TEXT,seen INTEGER,seed INTEGER,PRIMARY KEY(id,name,t,link));
 CREATE INDEX IF NOT EXISTS batches ON items(id,seen,name);
 CREATE INDEX IF NOT EXISTS history ON items(id,name,t DESC,seen);
 CREATE INDEX IF NOT EXISTS bylink ON items(id,link);
 CREATE INDEX IF NOT EXISTS bytime ON items(id,t DESC);
 CREATE TABLE IF NOT EXISTS crypto_calls(name TEXT,slot INTEGER,made INTEGER,side INTEGER,state TEXT,entry INTEGER,exit INTEGER,bps REAL,PRIMARY KEY(name,slot));
 CREATE TABLE IF NOT EXISTS lead_v1(leader TEXT,target TEXT,slot INTEGER,made INTEGER,side INTEGER,baseline INTEGER,PRIMARY KEY(leader,target,slot));
 CREATE TABLE IF NOT EXISTS coverage_v1(id TEXT,t INTEGER,names TEXT,PRIMARY KEY(id,t));
 CREATE TABLE IF NOT EXISTS runs(id TEXT,t INTEGER,ms INTEGER,n INTEGER,added INTEGER,error TEXT,PRIMARY KEY(id,t));`);
  init(db);
  initCorporate(db);
  initImpactRegistry(db);
  initDaily(db);
  db.exec("CREATE TABLE IF NOT EXISTS tenders_v1(ocid TEXT,release TEXT,published INTEGER,seen INTEGER,lead TEXT,PRIMARY KEY(ocid,release))");
  db.exec("CREATE TABLE IF NOT EXISTS procurement_polls_v1(t INTEGER PRIMARY KEY,pages INTEGER,releases INTEGER,truncated INTEGER,window_from INTEGER,window_to INTEGER)");
  return db;
}
// One call per asset per UTC hour, using the first successful poll in the
// first 20 minutes. Next poll for entry, then a separate one-hour mark.
function advance(db, now) {
  const slot = Math.floor(now / hour) * hour;
  const next = db.prepare(
    "SELECT t,v FROM items WHERE id='bulk' AND name=? AND t BETWEEN ? AND ? AND seen<=? ORDER BY t LIMIT 1",
  );
  const save = db.prepare(
    "UPDATE crypto_calls SET state=?,entry=?,exit=?,bps=? WHERE name=? AND slot=?",
  );
  for (const row of db
    .prepare("SELECT * FROM crypto_calls WHERE state='pending' AND made<=?")
    .all(now)) {
    const a = next.get(
      row.name,
      row.made + 10 * 60000,
      row.made + 20 * 60000,
      now,
    );
    if (!a && now > row.made + 20 * 60000)
      save.run("missing entry", null, null, null, row.name, row.slot);
    if (!a) continue;
    const b = next.get(row.name, a.t + hour, a.t + hour + 20 * 60000, now);
    if (b)
      save.run(
        "marked",
        a.t,
        b.t,
        row.side * 10000 * (b.v / a.v - 1),
        row.name,
        row.slot,
      );
    else if (now > a.t + hour + 20 * 60000)
      save.run("missing exit", a.t, null, null, row.name, row.slot);
  }
  if (now - slot >= 20 * 60000) return;
  const put = db.prepare(
    "INSERT OR IGNORE INTO crypto_calls(name,slot,made,side,state) VALUES(?,?,?,?,'pending')",
  );
  for (const r of db
    .prepare(
      "SELECT name,v FROM items WHERE id='bulk' AND t=? AND seen=? AND seed=0",
    )
    .all(now, now)) {
    const prior = next.get(r.name, now - 80 * 60000, now - hour, now);
    if (prior && prior.v !== r.v)
      put.run(r.name, slot, now, Math.sign(r.v - prior.v));
  }
}

function batchNames(id, rows) {
  const newest = id === "cot" ? Math.max(...rows.map((r) => r.time)) : null;
  return [
    ...new Set(
      rows
        .filter((r) => newest === null || r.time === newest)
        .map((r) => r.name),
    ),
  ];
}
const registeredConnections=new WeakSet();
export function persist(db, id, rows, now, ms, error = null, quotes = new Map(), receipt = null) {
  db.exec("BEGIN IMMEDIATE");
  try {
    if(!registeredConnections.has(db)) {
      registerImpactContracts(db,now);
      registerDailyContracts(db,now);
    }
    const seed = db
      .prepare("SELECT 1 FROM runs WHERE id=? AND error IS NULL LIMIT 1")
      .get(id)
      ? 0
      : 1;
    const put = db.prepare(
      "INSERT OR IGNORE INTO items VALUES(?,?,?,?,?,?,?,?)",
    );
    let added = 0;
    if(id==="fts" && !error) {
      const save=db.prepare("INSERT OR IGNORE INTO tenders_v1 VALUES(?,?,?,?,?)");
      for(const r of rows) added+=save.run(r.ocid,r.release,r.published,now,r.lead?JSON.stringify(r.lead):null).changes;
      if(receipt) db.prepare("INSERT INTO procurement_polls_v1 VALUES(?,?,?,?,?,?)")
        .run(now,receipt.pages,receipt.releases,Number(receipt.truncated),receipt.windowFrom,receipt.windowTo);
    }
    const duplicate = db.prepare(
      "SELECT 1 FROM items WHERE id=? AND link=? LIMIT 1",
    );
    for (const r of id==="fts"?[]:rows) {
      if (r.value === null && duplicate.get(id, r.link)) continue;
      if(id==="formd"&&!error)recordForm(db,r,now,seed);
      added += put.run(
        id,
        r.name,
        id === "bulk" || id === "coin" ? now : r.time,
        r.value,
        r.link,
        r.unit,
        now,
        seed,
      ).changes;
    }
    db.prepare("INSERT INTO runs VALUES(?,?,?,?,?,?)").run(
      id,
      now,
      ms,
      rows.length,
      added,
      error,
    );
    if(!error && added) issueDaily(db,id,now);
    if(id==="poly")advanceBook(db,error ? new Map() : quotes,now);
    if(Object.hasOwn(venues,id)){
      recordEventPoll(db,id,now,quotes,error,receipt);
      advanceEvents(db,id,error ? new Map() : quotes,now);
    }
    if (id === "bulk") {
      advance(db, now);
      linkCalls(db, now);
      registerPairs(db,now);
    }
    if (wide.has(id) && !error)
      db.prepare("INSERT INTO coverage_v1 VALUES(?,?,?)").run(
        id,
        now,
        JSON.stringify(batchNames(id, rows)),
      );
    db.exec("COMMIT");
    registeredConnections.add(db);
    return added;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export async function poll(db, src) {
  const start = Date.now();
  let quotes=new Map();
  let receipt=null;
  let rows = [],
    error = null;
  try {
    const headers={"User-Agent":"EAE Research Monitor/1.0 (https://github.com/fkingVisionary/Automotom)"};
    const lastWindow=src.id==="fts" ? db.prepare(
      "SELECT max(window_to) t FROM procurement_polls_v1 WHERE truncated=0 AND window_to<=?",
    ).get(start).t : null;
    const windowFrom=src.id==="fts" ? (lastWindow??start-hour) : start-hour, windowTo=start;
    let url=src.url;
    if(src.id==="fts") url+="?"+new URLSearchParams({
      updatedFrom:new Date(windowFrom).toISOString().replace(/\.\d{3}Z$/,"Z"),
      updatedTo:new Date(windowTo).toISOString().replace(/\.\d{3}Z$/,"Z"),limit:"100"});
    let res = await fetch(url,{signal:AbortSignal.timeout(18000),headers});
    if (!res.ok) error = "HTTP " + res.status;
    else {
      const bytes = await res.arrayBuffer();
      if (bytes.byteLength > (src.id==="airports"?6e6:4e6)) throw Error("oversize");
      let html = new TextDecoder(
        ["eia", "sec3"].includes(src.id)||src.group==="Deals" ? "windows-1252" : "utf-8",
      ).decode(bytes);
      const seen=Date.now();
      if(src.id==="fts") {
        const all=[], keys=new Set();
        let body=JSON.parse(html), pages=0, next;
        while(true) {
          pages++;
          for(const row of tenderRows(body,seen)) {
            const key=row.ocid+"|"+row.release;
            if(!keys.has(key)) {keys.add(key);all.push(row);}
          }
          next=body?.links?.next;
          if(!next || pages===4) break;
          const page=new URL(next,src.url);
          if(page.protocol!=="https:" || page.hostname!=="www.find-tender.service.gov.uk" ||
            page.pathname!=="/api/1.0/ocdsReleasePackages" || !page.searchParams.get("cursor"))
            throw Error("invalid next page");
          res=await fetch(page,{signal:AbortSignal.timeout(18000),headers});
          if(!res.ok) throw Error("page HTTP "+res.status);
          const pageBytes=await res.arrayBuffer();
          if(pageBytes.byteLength>4e6) throw Error("oversize");
          body=JSON.parse(new TextDecoder().decode(pageBytes));
        }
        rows=all;
        receipt={pages,releases:all.length,truncated:!!next,windowFrom,windowTo};
        html="";
      }
      if(Object.hasOwn(venues,src.id)){
        const age=seen-Date.parse(res.headers.get("date"));
        if (!(age>=-5000 && age<=60000) || Number(res.headers.get("age"))>60) throw Error("stale book");
        const page=JSON.parse(html);
        quotes=eventBooks(src.id,page,seen);
        receipt={returned:page.markets.length,partial:!!page.cursor};
      }
      if(src.id==="poly")quotes=book(html,seen);
      if(src.id!=="fts") rows = parse(src, html, seen);
    }
  } catch (e) {
    error =
      e.message === "stale book" ? "stale book" : e.name === "TimeoutError"
        ? "timeout"
        : e.message === "no valid rows"
          ? e.message
          : "fetch or format";
  }
  const now = Date.now(),
    added = persist(db, src.id, rows, now, now - start, error, quotes, receipt);
  console.log(src.label, error ?? rows.length + " valid, " + added + " new");
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.umask(0o077);
  const dir = join(homedir(), ".eae-observations");
  mkdirSync(dir, { recursive: true });
  const db = open(join(dir, "intelligence.sqlite"));
  const watching = process.argv[2] === "watch";
  const priorityHosts = new Set(
    sources.filter((s) => s.minutes <= 30).map((s) => new URL(s.url).hostname),
  );
  async function schedule(pool, concurrency) {
    do {
      const queue = pool
        .filter(
          (s) =>
            !watching ||
            Date.now() -
              (db.prepare("SELECT max(t) last FROM runs WHERE id=?").get(s.id)
                .last ?? 0) >=
              s.minutes * 60000,
        )
        .sort((a, b) => a.minutes - b.minutes);
      const lanes = new Map();
      for (const src of queue) {
        const host = new URL(src.url).hostname;
        if (!lanes.has(host)) lanes.set(host, []);
        lanes.get(host).push(src);
      }
      const groups = [...lanes.values()];
      await Promise.all(
        Array.from({ length: concurrency }, async () => {
          while (groups.length) {
            const lane = groups.shift();
            for (const [index, src] of lane.entries()) {
              if (index) await wait(1200);
              await poll(db, src);
            }
          }
        }),
      );
      if (watching) await wait(60000);
    } while (watching);
  }
  async function scout(){
    do{
      try{await corporateTick(db,dir);}catch{console.warn("Corporate check unavailable");}
      if(watching)await wait(15*60000);
    }while(watching);
  }
  const priority = (s) => priorityHosts.has(new URL(s.url).hostname);
  await Promise.all([
    scout(),
    schedule(sources.filter(priority), 3),
    schedule(
      sources.filter((s) => !priority(s)),
      2,
    ),
  ]);
  db.close();
}

// At hour T use only closes up to T. Wait until T+1h to enter, exit T+4h.
// UTC grid fixes sample selection independently of the start of a download.
export function replay(bars, now) {
  const values = new Map(
    bars
      .filter(
        (b) =>
          b.t <= now && b.t % hour === 0 && Number.isFinite(b.v) && b.v > 0,
      )
      .map((b) => [b.t, b.v]),
  );
  const trades = [];
  let gaps = 0,
    flat = 0;
  const times = [...values.keys()].sort((a, b) => a - b);
  if (!times.length) return { trades, gaps, flat };
  const first =
    Math.ceil(
      Math.max(times[0] + 3 * hour, now - 30 * 24 * hour) / (4 * hour),
    ) *
    4 *
    hour;
  for (
    let t = first;
    t + 4 * hour <= Math.min(now, times.at(-1));
    t += 4 * hour
  ) {
    const sequence = Array.from({ length: 8 }, (_, i) =>
      values.get(t + (i - 3) * hour),
    );
    if (sequence.some((v) => v === undefined)) {
      gaps++;
      continue;
    }
    const direction = Math.sign(sequence[3] - sequence[0]);
    if (!direction) {
      flat++;
      continue;
    }
    const start = sequence[4],
      end = sequence[7];
    trades.push({
      t,
      direction,
      start,
      end,
      bps: (direction * 10000 * (end - start)) / start,
    });
  }
  return { trades, gaps, flat };
}
// Fixed weekday anchors prevent a different download start from rephasing
// every sample. Holiday closures and missing bars are both counted as gaps.
export function weekly(bars, now) {
  const day = 86400000;
  const prices = new Map(
    bars
      .filter((r) => r.t <= now && r.v > 0 && Number.isFinite(r.v))
      .map((r) => [r.t, r.v]),
  );
  const times = [...prices.keys()].sort((a, b) => a - b),
    trades = [];
  let gaps = 0,
    flat = 0;
  for (let t = times[0] + 7 * day; t + 7 * day <= times.at(-1); t += day) {
    if (new Date(t).getUTCDay() !== 5) continue;
    const [prev, signal, start, end] = [-7, 0, 3, 7].map((delta) =>
      prices.get(t + delta * day),
    );
    if (!prev || !signal || !start || !end) {
      gaps++;
      continue;
    }
    const direction = Math.sign(signal - prev);
    if (!direction) {
      flat++;
      continue;
    }
    trades.push({
      t,
      direction,
      start,
      end,
      bps: (direction * 10000 * (end - start)) / start,
    });
  }
  return { trades, gaps, flat };
}

export function response(item, now, next) {
  if (item.seed) return { state: "initial archive" };
  if (item.seen - item.t > 3600000 || item.t > item.seen)
    return { state: "late" };
  const a = next.get(item.seen + 20000, Math.min(now, item.seen + 120000));
  if (!a)
    return { state: now > item.seen + 120000 ? "missing entry" : "waiting" };
  const due = a.observed + hour;
  const b = next.get(due, Math.min(now, due + 120000));
  if (!b) return { state: now > due + 120000 ? "missing exit" : "waiting" };
  if (
    ![a, b].every((q) => q.bid > 0 && q.ask >= q.bid && Number.isFinite(q.ask))
  )
    return { state: "bad quote" };
  return {
    state: "observed",
    bps: 10000 * (b.bid / a.ask - 1),
    entry: a.observed,
    exit: b.observed,
  };
}
// A parsed poll covers at most one interval. Merge overlapping intervals so
// bursts cannot compensate for outages. Time before first use is unobserved.
export function pollCoverage(history,first,minutes,now) {
  const interval=minutes*60000, start=Math.max(now-86400000,first??now);
  let cursor=start, coveredMs=0, longestGapMs=0;
  for(const {t} of history) {
    if(t>now || t+interval<=cursor) continue;
    const end=Math.min(now,t+interval);
    longestGapMs=Math.max(longestGapMs,t-cursor);
    coveredMs+=end-Math.max(cursor,t);
    cursor=end;
  }
  const observedMs=now-start;
  return {start,observedMs,coveredMs,uncoveredMs:observedMs-coveredMs,
    longestGapMs:Math.max(longestGapMs,now-cursor),
    rate:observedMs?coveredMs/observedMs:null};
}
export function snapshot(path, study, now) {
  let db;
  try {
    db = new DatabaseSync(path, { readOnly: true });
    db.exec("PRAGMA busy_timeout=1500; BEGIN");
    const next = study.prepare(
      "SELECT observed,bid,ask FROM btc_usd WHERE observed BETWEEN ? AND ? ORDER BY observed LIMIT 1",
    );
    const runs = db.prepare(
      "SELECT * FROM runs WHERE id=? AND t<=? ORDER BY t DESC LIMIT 1",
    );
    const firstRun=db.prepare("SELECT min(t) t FROM runs WHERE id=? AND t<=?");
    const successes=db.prepare("SELECT t FROM runs WHERE id=? AND error IS NULL AND t BETWEEN ? AND ? ORDER BY t");
    const recent = db.prepare(
      "SELECT count(*) attempts,count(*)-count(error) ok,count(CASE WHEN error IS NULL AND added=0 THEN 1 END) unchanged FROM runs WHERE id=? AND t BETWEEN ? AND ?",
    );
    const read = db.prepare(
      "SELECT * FROM items WHERE id=? AND t<=? AND seen<=? ORDER BY t DESC LIMIT 1800",
    );
    // Limit by series, not by provider. Missing symbols in the newest
    // successful batch must not be displayed as fresh market coverage.
    const batch = db.prepare(
      "SELECT max(t) t FROM runs WHERE id=? AND error IS NULL AND t<=?",
    );
    const names = db.prepare(
      "SELECT value name FROM json_each((SELECT names FROM coverage_v1 WHERE id=? AND t=?))",
    );
    const history = db.prepare(
      "SELECT * FROM items WHERE id=? AND name=? AND seen<=? AND t<=? ORDER BY t DESC LIMIT 32",
    );
    const seriesById = new Map();
    const health = [],
      news = [],
      metrics = [],
      studies = [];
    for (const src of sources) {
      const last = runs.get(src.id, now),
        rows = wide.has(src.id)
          ? names
              .all(src.id, batch.get(src.id, now).t)
              .flatMap((r) => history.all(src.id, r.name, now, now))
              .sort((a, b) => b.t - a.t)
          : read.all(src.id, now, now);
      if (["Stocks", "ETFs"].includes(src.group)) seriesById.set(src.id, rows);
      health.push({
        ...src,
        ...recent.get(src.id, now - 86400000, now),
        coverage24h:pollCoverage(successes.all(src.id,now-86400000-src.minutes*60000,now),
          firstRun.get(src.id,now).t,src.minutes,now),
        last,
        latest: src.id==="fts" ? (db.prepare("SELECT 1 FROM sqlite_master WHERE name='tenders_v1'").get()
          ? db.prepare("SELECT max(published) latest FROM tenders_v1 WHERE seen<=?").get(now).latest : null) : rows[0]?.t ?? null,
      });
      if (["Stocks", "ETFs"].includes(src.group)) {
        studies.push({
          weekly: true,
          label: src.label,
          latest: rows[0]?.t,
          bars: rows.length,
          ...weekly(rows, now),
        });
      }
      if (src.group === "Replay") {
        studies.push({
          label: src.label,
          latest: rows[0]?.t,
          bars: rows.length,
          ...replay(rows, now),
        });
      } else if (rows[0]?.v === null) {
        for (const item of rows.slice(0, 60))
          news.push({
            ...item,
            label: src.label,
            group: src.group,
            ...response(item, now, next),
          });
      } else {
        for (const series of Object.values(
          Object.groupBy(rows, (r) => r.name),
        )) {
          const [current, prior] = series;
          metrics.push({
            ...current,
            prior: prior?.v,
            previousDate: prior?.t,
            label: src.label,
            group: src.group,
            times: series.slice(0, 32).reverse().map((r) => r.t),
            points: series
              .slice(0, 32)
              .reverse()
              .map((r) => r.v),
          });
        }
      }
    }
    const calls = db
      .prepare(
        "SELECT name,made,side,state,entry,exit,bps FROM crypto_calls WHERE made BETWEEN ? AND ? AND (exit IS NULL OR exit<=?) ORDER BY made DESC,name",
      )
      .all(now - 7 * 86400000, now, now);
    return {
      calls,
      research:{...research(db,now,seriesById,news), impacts:impacts(db,study,now,seriesById),
        corporate:corporateView(db,now),dailyPaper:dailyAgents(db,now),procurement:procurement(db,now)},
      positioning: positioning(metrics),
      links: readLinks(db, now),
      leaders,
      comparisons: paths.map(([a, b]) => ({
        label: a.split("-")[1] + " → " + b.split("-")[1],
        ...compare(seriesById.get(a), seriesById.get(b), now),
      })),
      health,
      news: news.sort((a, b) => b.t - a.t),
      metrics,
      studies,
    };
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

