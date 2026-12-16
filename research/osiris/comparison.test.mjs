import {DatabaseSync} from 'node:sqlite'
import {evidence} from './evidence.mjs'
import assert from 'node:assert/strict'
const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE forecasts(agent,made,prediction,result,due,resolved,final_mid,sample);CREATE TABLE btc_usd(observed INTEGER PRIMARY KEY,bid,ask)')
const day=86400000, now=40*day
for(const age of [1,6,23,31]){
 const t=now-age*day
 for(const [name,side] of [['Momentum v1',1],['Reversal v1',-1]])
 db.prepare('INSERT INTO forecasts VALUES(?,?,?,?,?,?,?,?)').run(name,t,side,side===1?'hit':'miss',t+300000,t+301000,105,t)
 db.prepare('INSERT INTO btc_usd VALUES(?,?,?)').run(t+20000,100,102)
 db.prepare('INSERT INTO btc_usd VALUES(?,?,?)').run(t+301000,104,106)
}
for(const [days,n] of [[1,2],[7,4],[30,6]]){
 const rows=evidence(db,now,days)
 assert.equal(rows.length,n)
 assert.equal(new Set(rows.map(r=>r.sample)).size,n/2)
 assert(rows.every(r=>r.source==='legacy replay'&&r.state==='priced'))
}
assert.throws(()=>evidence(db,now,0))
db.close()
console.log('PASS: 1/7/30 day windows, inclusive cutoff, sample identities, legacy labelling')
