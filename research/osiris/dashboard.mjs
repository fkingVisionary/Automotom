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
function audit(now) {
  let feed
  try {
    feed=new DatabaseSync(join(dirname(path),'feed-audit.sqlite'),{readOnly:true})
    return feed.prepare("SELECT t,json_extract(a,'$.reason') coin,json_extract(b,'$.reason') kraken,reason,gross FROM samples WHERE t BETWEEN ? AND ? ORDER BY t DESC LIMIT 1440").all(now-86400000,now)
  } catch {return null} finally {feed?.close()}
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
  return {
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
    audit:audit(now), offline: Boolean(output),
  };
}
function render(nonce) {
  return template
    .replaceAll("__NONCE__", nonce)
    .replace("__DATA__", () =>
      JSON.stringify(data()).replaceAll("<", "\\u003c"),
    );
}
if (output) {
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
      req.url !== "/" ||
      req.headers["sec-fetch-dest"] === "iframe"
    ) {
      res.writeHead(403).end();
      return;
    }
    try {
      if (Date.now() >= expires) {
        const nonce = randomBytes(16).toString("hex");
        cached = { nonce, html: render(nonce) };
        expires = Date.now() + 10000;
      }
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy":
          "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; style-src 'unsafe-inline'; script-src 'nonce-" +
          cached.nonce +
          "'",
      });
      res.end(cached.html);
    } catch {
      res
        .writeHead(503)
        .end(
          "Cannot read observations. Check the monitor database and reload.",
        );
    }
  }).listen(4357, "127.0.0.1", () => console.log("http://" + host));
}
