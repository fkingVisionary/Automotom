// Node 22+. Run node eae-osiris.mjs --test or node eae-osiris.mjs /absolute/private/data.sqlite
// One snapshot per invocation. Schedule every five minutes outside the repo.
// Optional OSIRIS_ORIGIN=http://127.0.0.1:3000 uses your trusted OSIRIS server.
// Defaults to the upstream USGS feed used by simplifaisoul/osiris.
// For research use observed_ms, never event_ms, as the availability cutoff.
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { isAbsolute } from 'node:path'
import { createHash } from 'node:crypto'
process.umask(0o077)
const test = process.argv[2] === '--test'
const path = test ? ':memory:' : process.argv[2]
if (!test && !isAbsolute(path || '')) throw Error('Supply an absolute path to a dedicated SQLite file')
const db = new DatabaseSync(path)
db.exec(`CREATE TABLE IF NOT EXISTS seismic (
 source TEXT, id TEXT, observed_ms INTEGER, event_ms INTEGER, lat REAL, lng REAL,
 magnitude REAL, depth REAL, fingerprint TEXT, raw TEXT,
 PRIMARY KEY(source,id,observed_ms));
 CREATE TABLE IF NOT EXISTS polls(source TEXT, observed_ms INTEGER, received INTEGER, changes INTEGER)`)
function record(source, body, now, direct=false) {
 const rows = direct ? body.features : body.earthquakes
 if(body.error || !Array.isArray(rows) || (direct && body.type!=='FeatureCollection'))
   throw Error('Feed unavailable or invalid')
 const last = db.prepare('SELECT fingerprint FROM seismic WHERE source=? AND id=? ORDER BY observed_ms DESC LIMIT 1')
 const insert = db.prepare('INSERT INTO seismic VALUES(?,?,?,?,?,?,?,?,?,?)')
 let count=0
 db.exec('BEGIN IMMEDIATE')
 try {
  for(const row of rows){
   const [lng,lat,depth]=direct ? row.geometry.coordinates : [row.lng,row.lat,row.depth]
   const {time,mag}=direct ? row.properties : {time:row.time,mag:row.magnitude}
   if(typeof row.id!=='string'||!row.id.trim()||![lng,lat,depth,mag].every(Number.isFinite)
     ||Math.abs(lat)>90||Math.abs(lng)>180||!Number.isSafeInteger(time)||time<0||time>now)
      throw Error('Invalid event')
   const fields=[time,lat,lng,mag,depth]
   const hash=createHash('sha256').update(JSON.stringify(fields)).digest('hex')
   if(last.get(source,row.id)?.fingerprint===hash) continue
   insert.run(source,row.id,now,...fields,hash,JSON.stringify(row))
   count++
  }
  db.prepare('INSERT INTO polls VALUES(?,?,?,?)').run(source,now,rows.length,count)
  db.exec('COMMIT')
  return count
 }catch(e){db.exec('ROLLBACK');throw e}
}
if(test){
 const q={id:'a',time:1,lng:3,lat:4,depth:5,magnitude:6}
 const snap=(t,...earthquakes)=>record('local',{earthquakes},t)
 assert.equal(snap(2,q),1)
 assert.equal(snap(3,q),0)
 assert.equal(snap(4,{...q,magnitude:7}),1)
 assert.equal(snap(5,q),1)
 assert.throws(()=>snap(6,{...q,id:'b'},{...q,lat:91}))
 assert.throws(()=>record('local',{error:'offline',earthquakes:[]},7))
 assert.equal(db.prepare('SELECT count(*) n FROM seismic').get().n,3)
 assert.equal(record('usgs',{type:'FeatureCollection',features:[{id:'a',properties:{time:1,mag:6},geometry:{coordinates:[3,4,5]}}]},8,true),1)
 assert.deepEqual([...Object.values(db.prepare("SELECT lat,lng,observed_ms FROM seismic WHERE source='usgs'").get())],[4,3,8])
 console.log('All fixture checks passed')
}else{
 const origin=process.env.OSIRIS_ORIGIN
 const url=origin?new URL('/api/earthquakes',origin):new URL('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson')
 const res=await fetch(url,{signal:AbortSignal.timeout(15000),redirect:'error'})
 if(!res.ok) throw Error('HTTP '+res.status)
 const body=await res.json()
 console.log({changes:record(url.href,body,Date.now(),!origin)})
}
db.close()
