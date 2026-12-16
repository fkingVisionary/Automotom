import { DatabaseSync } from 'node:sqlite'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { isAbsolute } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'

process.umask(0o077)
const [, , mode, path] = process.argv
const test = mode === 'test'
if (!test && (!['once', 'watch', 'report'].includes(mode) || !path || !isAbsolute(path))) {
  throw Error('Use monitor.mjs test or monitor.mjs once|watch|report /absolute/dedicated.sqlite')
}
const db = new DatabaseSync(test ? ':memory:' : path, { readOnly: mode === 'report' })
db.exec('PRAGMA busy_timeout=5000')
if (mode !== 'report') db.exec(`
  CREATE TABLE IF NOT EXISTS seismic (
    source TEXT, id TEXT, observed_ms INTEGER, event_ms INTEGER, lat REAL, lng REAL,
    magnitude REAL, depth REAL, fingerprint TEXT, raw TEXT,
    PRIMARY KEY(source,id,observed_ms));
  CREATE TABLE IF NOT EXISTS polls(source TEXT, observed_ms INTEGER, received INTEGER, changes INTEGER);
  CREATE TABLE IF NOT EXISTS btc_usd (
    observed INTEGER PRIMARY KEY, trade_ms INTEGER, bid REAL, ask REAL);
  CREATE TABLE IF NOT EXISTS failures (at_ms INTEGER, feed TEXT);
`)
const minute = 60000
function save(ticker, now) {
  const bid = Number(ticker.bid)
  const ask = Number(ticker.ask)
  const trade = Date.parse(ticker.time)
  if (!(bid > 0 && ask >= bid && Number.isFinite(ask) &&
        trade <= now && now - trade <= minute)) throw Error('Invalid or stale ticker')
  db.prepare('INSERT INTO btc_usd VALUES (?,?,?,?)').run(now, trade, bid, ask)
}
async function quote() {
  const res = await fetch('https://api.exchange.coinbase.com/products/BTC-USD/ticker',
    { signal: AbortSignal.timeout(12000), redirect: 'error' })
  if (!res.ok) throw Error('Ticker HTTP ' + res.status)
  const body = await res.json()
  save(body, Date.now())
}
async function cycle() {
  let ok = true, gotQuote = false
  for (const [feed, task] of [
    ['seismic', () => promisify(execFile)(process.execPath,
      [fileURLToPath(new URL('./eae-osiris.mjs', import.meta.url)), path], { timeout: 25000 })],
    ['BTC-USD', async () => { await quote(); gotQuote = true }],
    ['agents', () => promisify(execFile)(process.execPath,
      [fileURLToPath(new URL('./agents.mjs', import.meta.url)), path, ...(gotQuote ? [] : ['--settle-only'])], {timeout: 10000})]
  ]) {
    try { await task() } catch {
      ok = false
      db.prepare('INSERT INTO failures VALUES (?,?)').run(Date.now(), feed)
      console.error(new Date().toISOString(), feed, 'collection failed')
    }
  }
  return ok
}
function report(now) {
  const events = db.prepare(`
    WITH first_seen AS (
      SELECT *, row_number() OVER (PARTITION BY id ORDER BY observed_ms,source) AS rn
      FROM seismic WHERE observed_ms <= ?
    ) SELECT id, observed_ms, magnitude FROM first_seen
      WHERE rn=1 AND observed_ms-event_ms BETWEEN 0 AND 900000
      ORDER BY observed_ms,id`).all(now)
  const next = db.prepare('SELECT * FROM btc_usd WHERE observed BETWEEN ? AND ? ORDER BY observed LIMIT 1')
  const rows = events.map(event => {
    const t = event.observed_ms
    const entry = next.get(t, Math.min(now,t+2*minute))
    const target = entry && entry.observed + 60*minute
    const exit = entry && next.get(target, Math.min(now,target+2*minute))
    if (!exit) return { ...event, status: now > (target ?? t)+2*minute ? 'missing' : 'pending' }
    return { ...event, status:'complete', entry, exit, spreadAdjustedBps:10000*(exit.bid/entry.ask-1) }
  })
  return {
    quotes: db.prepare('SELECT count(*) n,max(observed) latest FROM btc_usd WHERE observed<=?').get(now),
    events: db.prepare('SELECT count(distinct id) n FROM seismic WHERE observed_ms<=?').get(now).n,
    failures: db.prepare('SELECT feed,count(*) n FROM failures WHERE at_ms<=? GROUP BY feed').all(now),
    rows
  }
}
if (test) {
  db.exec(`INSERT INTO seismic(id,source,observed_ms,event_ms,magnitude) VALUES ('a','usgs',1000000,990000,4),('a','osiris',1000010,990000,6),
      ('old','usgs',1000000,1,5),('b','usgs',2000000,1999999,4)`)
  const tick = (t,bid=100,ask=101,lag=0) => save({bid,ask,time:new Date(t-lag).toISOString()},t)
  assert.throws(()=>tick(1,102))
  assert.throws(()=>tick(2,100,101,61000))
  tick(999999,1,2)
  tick(1001000)
  tick(4601000,102,103)
  assert.equal(report(4600999).rows[0].status,'pending')
  const rows=report(5000000).rows
  assert.equal(rows.length,2)
  assert.equal(rows[0].magnitude,4)
  assert.equal(rows[0].entry.observed,1001000)
  assert.equal(rows[0].spreadAdjustedBps,10000*(102/101-1))
  assert.equal(rows[1].status,'missing')
  console.log('Monitor checks passed')
} else if (mode === 'report') {
  console.log(JSON.stringify(report(Date.now()),null,2))
} else {
  do {
    const start = Date.now()
    const ok = await cycle()
    if (mode === 'once') {
      if (!ok) process.exitCode = 1
      console.log(JSON.stringify(report(Date.now())))
      break
    }
    await wait(Math.max(1000, start+minute-Date.now()))
  } while (true)
}
db.close()
