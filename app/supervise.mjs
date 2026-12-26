import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {checkPort} from './preflight.mjs'
import {alertChanges,logEvent,probeWeb,problems,readHeartbeat} from './health.mjs'

const require=createRequire(import.meta.url)
function launch(){
  return spawn(process.execPath,[require.resolve('next/dist/bin/next'),'dev','--hostname','localhost','--port','3000'],
    {stdio:'inherit',windowsHide:true})
}

// Only relaunch our own exited child. Never terminate an unknown listener.
export async function supervise(signal,{start=launch,port=checkPort,sleep=wait,report=logEvent,clock=Date.now}={}){
  let failures=0
  while(!signal.aborted){
    if(await port()!=='free'){
      await report('Port 3000 is in use. No other process was stopped.')
      return 1
    }
    if(signal.aborted)break
    const since=clock()
    const child=start()
    const stop=()=>{
      // Windows console Ctrl+C reaches the inherited console process group.
      if(process.platform!=='win32'||signal.reason!=='SIGINT')child.kill('SIGTERM')
    }
    signal.addEventListener('abort',stop,{once:true})
    let code,termination
    try{[code,termination]=await once(child,'exit')}
    catch{code=1}
    finally{signal.removeEventListener('abort',stop)}
    if(signal.aborted||termination==='SIGINT'||code===130||code===3221225786)break
    if(clock()-since>=120000)failures=0
    failures++
    if(failures>5){
      await report('Repeated startup failures. Automatic restart stopped. Check the server output.')
      return 1
    }
    const delay=2**failures
    await report('Server exited ('+(termination??code)+'). Restarting in '+delay+' seconds.')
    try{await sleep(delay*1000,undefined,{signal})}catch(error){if(!signal.aborted)throw error}
  }
  return 0
}

async function watch(signal){
  const alert=alertChanges()
  while(!signal.aborted){
    await wait(30000,undefined,{signal})
    const [web,state]=await Promise.all([probeWeb(),readHeartbeat()])
    if(!signal.aborted)await alert(problems(web,state))
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const controller=new AbortController()
  for(const name of ['SIGINT','SIGTERM'])process.once(name,()=>controller.abort(name))
  const monitoring=watch(controller.signal).catch(err=>{
    if(err.name!=='AbortError')console.error('Health checks stopped. Run the private host monitor.')
  })
  try{process.exitCode=await supervise(controller.signal)}
  finally{controller.abort();await monitoring}
}
