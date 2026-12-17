import { buildBrief } from "./brief.mjs";
import { snapshot } from "./intelligence.mjs";
import { accounts, evidence, reliability } from "./evidence.mjs";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join, isAbsolute } from "node:path";
import { randomBytes } from "node:crypto";

const [, , path, output] = process.argv;
if (!path || !isAbsolute(path))
  throw Error("Supply the absolute path of a monitor database");
const db = new DatabaseSync(path, { readOnly: true });
db.exec("PRAGMA busy_timeout=3000");
const template = readFileSync(
  new URL("./dashboard.html", import.meta.url),
  "utf8",
);
const desk = readFileSync(new URL("./desk.html", import.meta.url), "utf8");
function weather(now) {
  let db;
  try {
    db = new DatabaseSync(join(dirname(path), "weather.sqlite"), {
      readOnly: true,
    });
    db.exec("BEGIN");
    const check = db
      .prepare("SELECT * FROM checks WHERE t<=? ORDER BY t DESC LIMIT 1")
      .get(now);
    const stations = ["YBBN", "KORD", "KJFK", "KLAX"].map((code) => ({
      code,
      obs: db
        .prepare(
          "SELECT t,temp FROM obs WHERE code=? AND seen<=? ORDER BY t DESC LIMIT 1",
        )
        .get(code, now),
      latest: db
        .prepare(
          "SELECT * FROM calls WHERE code=? AND made<=? ORDER BY made DESC LIMIT 1",
        )
        .get(code, now),
      stats: db
        .prepare(
          `SELECT count(actual) n,avg(abs(actual-forecast)) model,avg(abs(actual-base)) baseline,
 sum(state='missing') missed,sum(state='open') pending FROM calls WHERE code=? AND made BETWEEN ? AND ?`,
        )
        .get(code, now - 30 * 86400000, now),
    }));
    return { check, stations };
  } catch {
    return null;
  } finally {
    db?.close();
  }
}
function audit(now) {
  let feed;
  try {
    feed = new DatabaseSync(join(dirname(path), "feed-audit.sqlite"), {
      readOnly: true,
    });
    return feed
      .prepare(
        "SELECT t,json_extract(a,'$.end')-json_extract(a,'$.start') coinMs,json_extract(b,'$.end')-json_extract(b,'$.start') krakenMs,json_extract(a,'$.reason') coin,json_extract(b,'$.reason') kraken,reason,gross FROM samples WHERE t BETWEEN ? AND ? ORDER BY t DESC LIMIT 1440",
      )
      .all(now - 86400000, now);
  } catch {
    return null;
  } finally {
    feed?.close();
  }
}
function data() {
  const report = JSON.parse(
    execFileSync(
      process.execPath,
      [
        fileURLToPath(new URL("./monitor.mjs", import.meta.url)),
        "report",
        path,
      ],
      { timeout: 15000, maxBuffer: 16777216, encoding: "utf8" },
    ),
  );
  const outcomes = new Map(report.rows.map((r) => [r.id, r]));
  const now = Date.now();
  const events = db
    .prepare(
      `
    WITH ranked AS (SELECT *,row_number() OVER(PARTITION BY id ORDER BY observed_ms DESC,source) k
    FROM seismic WHERE event_ms>=? AND observed_ms<=?)
    SELECT id,lat,lng,depth,magnitude,event_ms,observed_ms,
    coalesce(json_extract(raw,'$.properties.place'),json_extract(raw,'$.place'),id) place
    FROM ranked WHERE k=1 ORDER BY event_ms DESC LIMIT 3000
  `,
    )
    .all(now - 86400000, now)
    .map((e) => {
      const r = outcomes.get(e.id);
      return {
        ...e,
        status: r?.status ?? "excluded",
        bps: r?.spreadAdjustedBps,
        firstMag: r?.magnitude,
      };
    });
  const quotes = db
    .prepare(
      "SELECT * FROM btc_usd WHERE observed BETWEEN ? AND ? ORDER BY observed DESC LIMIT 1440",
    )
    .all(now - 86400000, now)
    .reverse();
  const poll = db.prepare("SELECT max(observed_ms) t FROM polls").get().t;
  const samples = audit(now);
  const result = {
    now,
    events,
    quotes,
    poll,
    agents: db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='forecasts'",
      )
      .get()
      ? db
          .prepare("SELECT * FROM forecasts ORDER BY made DESC,agent LIMIT 200")
          .all()
      : [],
    failures: report.failures,
    weather: weather(now),
    audit: samples,
    reliability: reliability(samples ?? []),
    intelligence: snapshot(join(dirname(path), "intelligence.sqlite"), db, now),
    evidence: evidence(db, now, 30),
    paper: accounts(db, now),
    offline: Boolean(output),
  };
  result.brief = buildBrief(result);
  return result;
}
const labs=readFileSync(new URL('./research.html',import.meta.url),'utf8')
function render(nonce, payload=data()) {
  return template
    .replace("<!--DESK-->", () => desk).replace("<!--LABS-->",()=>labs)
    .replaceAll("__NONCE__", nonce)
    .replace("__DATA__", () =>
      JSON.stringify(payload).replaceAll("<", "\\u003c"),
    );
}
if (output === "--research") {
  const x = data();
  console.log(JSON.stringify({schema:"eae.research.v2", researchOnly:true, asOfMs:x.now, available:!!x.intelligence?.research, paper:x.paper, ...x.intelligence?.research}));
} else if (output === "--brief") {
  console.log(JSON.stringify(data().brief));
} else if (output) {
  writeFileSync(output, render(randomBytes(16).toString("hex")), {
    flag: "wx",
    mode: 0o600,
  });
} else {
  const host = "127.0.0.1:4357";
  let cached,
    expires = 0;
  createServer((req, res) => {
    if (
      req.headers.host !== host ||
      req.method !== "GET" ||
      !["/","/snapshot"].includes(req.url) ||
      req.headers["sec-fetch-dest"] === "iframe"
    ) {
      res.writeHead(403).end();
      return;
    }
    try {
      if (Date.now() >= expires) {
        const nonce = randomBytes(16).toString("hex");
        cached = { nonce, payload:data() };
        expires = Date.now() + 10000;
      }
      res.writeHead(200, {
        "Content-Type": req.url==="/snapshot"?"application/json":"text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy":
          "default-src 'none'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; style-src 'unsafe-inline'; script-src 'nonce-" +
          cached.nonce +
          "'",
      });
      res.end(req.url==="/snapshot"?JSON.stringify(cached.payload):render(cached.nonce,cached.payload));
    } catch {
      res
        .writeHead(503)
        .end(
          "Cannot read observations. Check the monitor database and reload.",
        );
    }
  }).listen(4357, "127.0.0.1", () => console.log("http://" + host));
}

