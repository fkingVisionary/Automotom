import assert from 'node:assert/strict'
import {createServer, request} from 'node:http'
import {once} from 'node:events'
import {gateway,deviceId} from './access.mjs'
const host='eae-fixture.up.railway.app'
const start=async server=>{server.listen(0,'127.0.0.1');await once(server,'listening');return server}
let reads=0
const backend=await start(createServer((req,res)=>{
  reads++
  assert.equal(req.headers.cookie,undefined)
  res.writeHead(200,{'Content-Security-Policy':"default-src 'none'"}).end('fixture content')
}))
const make=ids=>start(gateway(host,ids,backend.address().port))
let server=await make('')
function get(cookie='',headers={},path='/'){
  return new Promise((resolve,reject)=>{
    request({host:'127.0.0.1',port:server.address().port,path,headers:{host,'x-forwarded-proto':'https',cookie,...headers}},res=>{
      let body=''
      res.on('data',d=>body+=d)
      res.on('end',()=>resolve({body,headers:res.headers,status:res.statusCode}))
    }).on('error',reject).end()
  })
}
try{
 const locked=await get()
 assert.match(locked.body,/Approve this browser/)
 const set=locked.headers['set-cookie'][0]
 assert.match(set,/Secure; HttpOnly; SameSite=Lax/)
 const cookie=set.split(';')[0],value=cookie.split('=')[1],id=deviceId(value)
 assert.ok(!locked.body.includes(value)&&locked.body.includes(id))
 assert.equal((await get(cookie)).body,locked.body)
 assert.equal(reads,0)
 assert.equal((await get('',{},'/snapshot')).status,401)
 server.close();server=await make(id)
 assert.equal((await get(cookie,{host:'wrong.example'})).status,403)
 assert.equal((await get(cookie,{'x-forwarded-proto':'http'})).status,403)
 assert.equal((await get(cookie,{},'/other')).status,403)
 assert.match((await get('__Host-eae='+id)).body,/Approve this browser/)
 assert.equal(reads,0)
 assert.equal((await get('',{},'/snapshot')).status,401)
 const ok=await get(cookie)
 assert.equal(ok.body,'fixture content')
 assert.equal(ok.headers['cache-control'],'private, no-store')
 assert.equal(reads,1)
 server.close();server=await make('')
 assert.match((await get(cookie)).body,/Approve this browser/)
 console.log('PASS: locked preview, cookie isolation, device approval, HTTPS, host, path, revocation')
}finally{server.close();backend.close()}
