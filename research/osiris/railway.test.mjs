import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { validate } from './railway.mjs'

const env = { RAILWAY_GIT_BRANCH:'research/osiris-observations', RAILWAY_VOLUME_MOUNT_PATH:'/data' }
const mounts='1 2 3:4 / /data rw - ext4 /dev/example rw'
validate(env,mounts)
for(const override of [{RAILWAY_GIT_BRANCH:'main'},{RAILWAY_PUBLIC_DOMAIN:'example.invalid'},
  {RAILWAY_TCP_PROXY_DOMAIN:'example.invalid'},{RAILWAY_VOLUME_MOUNT_PATH:'/tmp'}]){
  assert.throws(()=>validate({...env,...override},mounts))
}
assert.throws(()=>validate(env,mounts.replace('/data','/data2')))
const dir=mkdtempSync(join(tmpdir(),'eae-private-'))
try {
 const run=spawnSync(process.execPath,['--input-type=module','-e',
  'import {prepare} from "./railway.mjs"; prepare(process.argv[1]); console.log(process.env.HOME)',dir],
  {cwd:new URL('.',import.meta.url),encoding:'utf8'})
 assert.equal(run.status,0,run.stderr)
 assert.equal(run.stdout.trim(),dir)
 assert.equal(statSync(join(dir,'.eae-observations')).mode&0o777,0o700)
} finally {rmSync(dir,{recursive:true,force:true})}
const file=readFileSync(new URL('./Railway.Dockerfile',import.meta.url),'utf8')
assert.doesNotMatch(file,/EXPOSE|COPY \. |sqlite|\.env/)
assert.match(file,/CMD \["node","railway.mjs"\]/)
console.log('PASS: private branch, volume, networking and file permissions')
validate({...env,RAILWAY_PUBLIC_DOMAIN:'eae-test.up.railway.app',EAE_VIEWER:'approval'},mounts)
assert.throws(()=>validate({...env,EAE_VIEWER:'approval',RAILWAY_TCP_PROXY_DOMAIN:'example.invalid'},mounts))
