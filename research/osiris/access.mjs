import {createGzip} from 'node:zlib'
// Only a browser's public fingerprint is approved. The independent bearer
// cookie stays in the browser and is never included in a link or log.
import { createHash, randomBytes } from 'node:crypto'
import { createServer, request } from 'node:http'
const cookieName='__Host-eae'
export const deviceId=value=>createHash('sha256').update('eae-v1/'+value).digest('hex').slice(0,32)
export function gateway(host,devices,backendPort=4357){
  if(!/^[a-z0-9-]+\.up\.railway\.app$/.test(host)) throw Error('Expected a Railway HTTPS host')
  const allowed=new Set(devices.split(',').map(s=>s.trim().toLowerCase()).filter(Boolean))
  if([...allowed].some(s=>!/^[0-9a-f]{32}$/.test(s))) throw Error('Invalid approved device ID')
  return createServer((req,res)=>{
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; style-src 'unsafe-inline'; form-action 'none'")
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Strict-Transport-Security','max-age=31536000')
    if(req.method!=='GET'||!['/','/snapshot'].includes(req.url)||req.headers.host!==host||req.headers['x-forwarded-proto']!=='https'||req.headers['sec-fetch-dest']==='iframe'){
      res.writeHead(403).end();return
    }
    const json=req.url==='/snapshot'
    const token=(req.headers.cookie||'').split(';').map(c=>c.trim()).find(c=>c.startsWith(cookieName+'='))?.slice(cookieName.length+1)
    const known=/^[a-f0-9]{64}$/.test(token||'')
    const value=known?token:randomBytes(32).toString('hex')
    const id=deviceId(value)
    if(!known||!allowed.has(id)){
      if(json){res.writeHead(401).end();return}
      if(!known)res.setHeader('Set-Cookie',cookieName+'='+value+'; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000; Path=/')
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
      res.end(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>EAE · Device approval</title>
      <style>body{margin:12vh auto;padding:22px;max-width:430px;background:#090e14;color:#eef3fa;font:16px/1.65 system-ui}b,a{color:#66e0c4;letter-spacing:1px}h1{font-size:28px}code{display:block;user-select:all;padding:14px 10px;background:#19232e;border-radius:10px;font-size:clamp(12px,3.5vw,18px);text-align:center}small{color:#a7bacd}</style>
      <b>EAE　 /　 RESEARCH</b><h1>Approve this browser</h1>
      <p>Copy this device ID into your EAE chat to request access. Only approve a device you are using.</p>
      <code>${id}</code><p><a href="/">Check approval →</a></p>
      <small>Use the same browser after approval. Clearing cookies or switching browsers creates a new device ID.</small></html>`)
      return
    }
    const upstream=request({host:'127.0.0.1',port:backendPort,path:req.url,method:'GET',timeout:20000},reply=>{
      if(reply.statusCode!==200||!reply.headers['content-security-policy']){
        reply.resume(); res.writeHead(503).end('Collector warming up. Refresh shortly.');return
      }
      const gzip=/\bgzip\b/.test(req.headers['accept-encoding']||'')
      if(gzip)res.setHeader('Content-Encoding','gzip')
      res.writeHead(200,{'Content-Security-Policy':reply.headers['content-security-policy'],'Content-Type':json?'application/json':'text/html; charset=utf-8'})
      reply.on('error',()=>res.destroy());if(gzip)reply.pipe(createGzip({level:2})).on('error',()=>res.destroy()).pipe(res);else reply.pipe(res)
    })
    upstream.on('timeout',()=>upstream.destroy())
    upstream.on('error',()=>{if(!res.headersSent)res.writeHead(503).end('Collector warming up. Refresh shortly.');else res.destroy()})
    upstream.end()
  })
}
