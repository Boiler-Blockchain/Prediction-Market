import {appendFile,mkdir,readFile,writeFile,rename,stat} from 'node:fs/promises'
import {join} from 'node:path'
import {coins} from './crypto.mjs'

const directory=join(process.cwd(),'out','host-health')
const heartbeat=join(directory,'scheduler.json')

// Record only operational state. No account data, addresses, URLs or raw errors.
export function exchangeHealth(markets,feed,now=Date.now()){
  return {
    time:now,
    stale:coins.filter(asset=>!feed[asset]||now-feed[asset].time>15000||feed[asset].time>now+5000),
    overdue:markets.filter(m=>m.asset&&!m.archived&&m.result===undefined&&now-m.closesAt>90000).map(m=>m.m)
  }
}

export async function publishHeartbeat(state){
  await mkdir(directory,{recursive:true,mode:0o700})
  const temp=heartbeat+'.'+process.pid+'.tmp'
  await writeFile(temp,JSON.stringify(state),{mode:0o600})
  await rename(temp,heartbeat)
}

export async function probeWeb(request=fetch){
  try{
    const response=await request('http://localhost:3000/api/ready',{redirect:'error',signal:AbortSignal.timeout(8000)})
    return response.ok&&await response.text()==='BoilerMarket shared host'
  }catch{return false}
}

export async function readHeartbeat(){
  try{return JSON.parse(await readFile(heartbeat,'utf8'))}catch{return null}
}

export function problems(web,state,now=Date.now()){
  const errors=[]
  if(!web)errors.push('Web server unavailable')
  if(!state||!Number.isFinite(state.time)||now-state.time>45000||state.time>now+5000){
    errors.push('Scheduler heartbeat missing or stale')
    return errors
  }
  if(state.failure){errors.push(state.failure==='storage'?'Supabase unavailable':'Exchange maintenance failed');return errors}
  if(!Array.isArray(state.stale)||!Array.isArray(state.overdue))return [...errors,'Invalid heartbeat']
  for(const coin of coins)if(state.stale.includes(coin))errors.push('Coinbase '+coin+' price stale')
  for(const id of state.overdue)if(Number.isSafeInteger(id))errors.push('Settlement overdue for market '+id)
  return errors
}

export async function logEvent(message){
  const now=new Date()
  console.log(now.toISOString(),message)
  try{
    await mkdir(directory,{recursive:true,mode:0o700})
    const path=join(directory,'events.log')
    if((await stat(path).catch(()=>null))?.size>=1048576)await rename(path,path+'.previous')
    await appendFile(path,now.toISOString()+' '+message+'\n',{mode:0o600})
  }catch{console.error('Could not save local health log.')}
}

export function alertChanges(report=logEvent){
  let previous=new Set()
  return async issues=>{
    const current=new Set(issues)
    // An outage prevents new observations. It does not confirm outstanding payouts.
    if(issues.some(issue=>/Scheduler|Supabase|maintenance|heartbeat/.test(issue))){
      for(const issue of previous)if(/^(Settlement|Coinbase)/.test(issue))current.add(issue)
    }
    for(const issue of current)if(!previous.has(issue))await report('ALERT '+issue)
    for(const issue of previous)if(!current.has(issue))await report('CLEARED '+issue)
    previous=current
  }
}
