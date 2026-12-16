import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { evidence } from './evidence.mjs'

const dir=mkdtempSync(join(tmpdir(),'eae-recovery-'))
const path=join(dir,'study.sqlite')
const t=Date.now()-900000
function run(name,args,ms,expected=0){
  const prelude='Date.now=()=>'+(t+ms)+';globalThis.fetch=async()=>{throw Error("offline test")}'
  const result=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(prelude),fileURLToPath(new URL(name,import.meta.url)),...args],{encoding:'utf8',env:{...process.env,OSIRIS_ORIGIN:'http://127.0.0.1:1',NODE_OPTIONS:'--import=data:text/javascript,'+encodeURIComponent(prelude)}})
  assert.equal(result.status,expected,result.stderr)
  return result.stdout
}
let db
try {
  const first=JSON.parse(run('monitor.mjs',['once',path],0,1))
  assert.equal(first.events,0)
  assert.equal(first.failures.length,2)
  db=new DatabaseSync(path)
  const tick=(ms,bid,ask)=>db.prepare('INSERT INTO btc_usd VALUES(?,?,?,?)').run(t+ms,t+ms,bid,ask)
  tick(-120000,98,100)
  tick(0,99,101)
  run('monitor.mjs',['once',path],1000,1)
  assert.equal(db.prepare('SELECT count(*) n FROM forecasts').get().n,0)
  run('agents.mjs',[path],2000)
  tick(23000,100,102)
  tick(305000,104,106)
  // Collector wrote the exit but the process stopped before settlement.
  run('monitor.mjs',['once',path],500000,1)
  run('monitor.mjs',['once',path],501000,1)
  assert.equal(db.prepare('SELECT count(*) n FROM paper_receipts_v1').get().n,2)
  assert.equal(evidence(db,t+499999)[0].state,'open')
  const rows=evidence(db,t+502000)
  assert.equal(rows[0].source,'receipt')
  assert.equal(rows[0].bps,20000/102)
  assert.equal(rows[1].bps,-600)
  const out=join(dir,'snapshot.html')
  run('dashboard.mjs',[path,out],502000)
  assert.match(readFileSync(out,'utf8'),/"source":"receipt"/)
  db.prepare('UPDATE btc_usd SET bid=103,ask=107 WHERE observed=?').run(t+305000)
  assert.ok(evidence(db,t+502000).every(r=>r.state==='inconsistent'))
  db.prepare('UPDATE btc_usd SET bid=104,ask=106 WHERE observed=?').run(t+305000)
  tick(22000,80,82)
  assert.ok(evidence(db,t+502000).every(r=>r.state==='inconsistent'))
  console.log('PASS: cold outage, stale issuance prevention, delayed recovery, duplicate restart, snapshot, quote revision and backfill')
} finally {
  db?.close()
  rmSync(dir,{recursive:true,force:true})
}
