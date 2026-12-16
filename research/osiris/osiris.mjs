// Run from any directory using Node 24, npm and Git.
import {spawn,execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {existsSync,mkdirSync} from 'node:fs'
process.umask(0o077)
const rev='42912ded2542a2ac06adbfc4818b8505dc2302ba'
const home=join(homedir(),'.eae-observations')
const cwd=join(home,'osiris-'+rev)
const patch=fileURLToPath(new URL('osiris-eae.patch',import.meta.url))
const db=join(home,'study.sqlite')
const run=(bin,args)=>execFileSync(bin,args,{cwd,stdio:'inherit'})
const git=(...args)=>run('git',args)
mkdirSync(home,{recursive:true})
if(!existsSync(cwd)){
 mkdirSync(cwd)
 git('init','-q')
}
if(!existsSync(join(cwd,'package.json'))){
 git('fetch','--depth=1','https://github.com/simplifaisoul/osiris.git',rev)
 git('checkout','--detach',rev)
}
if(execFileSync('git',['rev-parse','HEAD'],{cwd,encoding:'utf8'}).trim()!==rev)throw Error('Unexpected OSIRIS revision')
if(!existsSync(join(cwd,'src/components/EaeAgents.tsx')))git('apply',patch)
git('apply','--reverse','--check',patch)
const next=join(cwd,'node_modules/next/dist/bin/next')
if(!existsSync(next)||process.argv.includes('--install')){
 const args=['ci','--ignore-scripts','--no-audit','--no-fund']
 if(process.platform==='win32')run('cmd.exe',['/d','/c','npm',...args])
 else run('npm',args)
}
const jobs=[]
let stopping=false
function stop(code){
 if(stopping)return
 stopping=true
 process.exitCode=code
 for(const job of jobs)job.kill()
}
for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>stop(0))
function launch(args,env){
 const child=spawn(process.execPath,args,{cwd,stdio:'inherit',env:{...process.env,...env}})
 jobs.push(child)
 child.once('exit',code=>stop(code??1))
}
launch([next,'dev','--webpack','-H','127.0.0.1','-p','3060'],{NEXT_PUBLIC_EAE_LOCAL:'1',EAE_LOCAL_DB:db,NEXT_TELEMETRY_DISABLED:'1'})
launch([fileURLToPath(new URL('monitor.mjs',import.meta.url)),'watch',db],{OSIRIS_ORIGIN:''})
