import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createRequire} from 'node:module'
import {setTimeout as wait} from 'node:timers/promises'

// Start a dedicated copy of a production build without the exchange scheduler.
const next=createRequire(import.meta.url).resolve('next/dist/bin/next')
const child=spawn(process.execPath,[next,'start','--hostname','127.0.0.1','--port','0'],{
  env:{...process.env,NODE_ENV:'production',SUPABASE_URL:'',SUPABASE_SECRET_KEY:'',NEXT_TELEMETRY_DISABLED:'1'},
  stdio:['ignore','pipe','inherit']
})
let origin
let output=''
child.stdout.on('data',chunk=>{
  output+=chunk
  origin=output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
})
try{
  for(let i=0;i<150&&!origin&&child.exitCode===null;i++)await wait(100)
  assert.ok(origin,'Production server failed to start')
  async function check(path,status,init={}){
    const response=await fetch(origin+path,{...init,redirect:'manual',signal:AbortSignal.timeout(10000)})
    assert.equal(response.status,status,path)
    return response.text()
  }
  assert.equal(await check('/api/ready',200),'BoilerMarket shared host')
  await check('/',200)
  await check('/trade',303)
  await check('/admin',404)
  await check('/api/maintenance',401,{method:'POST'})
  for(const path of ['/api','/api/admin']){
    await check(path,401)
    await check(path,403,{method:'POST',headers:{origin:'https://untrusted.invalid','content-type':'application/json'},body:'{}'})
  }
  for(const asset of ['style.css','ui.js'])assert.doesNotMatch(await check('/trade/'+asset,200),/gradient/i)
  console.log('Production smoke checks passed')
}finally{
  child.kill()
}
