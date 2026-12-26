import { maintainExchange } from './shared.mjs'

// A non-wallet identity satisfies the journal FK without impersonating a trader.
// It cannot sign in and is used only for create/resolve commands.
const identity='system:boilermarket:scheduler'
async function schedulerId(storage){
  const path='users?wallet_address=eq.'+encodeURIComponent(identity)+'&select=id'
  let [row]=await storage(path)
  if(!row){
    await storage('users?on_conflict=wallet_address',{
      method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=minimal'},
      body:JSON.stringify({wallet_address:identity})
    })
    row=(await storage(path))[0]
  }
  if(!Number.isSafeInteger(row?.id)||row.id<1)throw Error('Scheduler identity unavailable')
  return row.id
}

// A hosted invocation has a fixed lifetime. Stop when caught up or near the deadline.
export async function runMaintenance(storage,step=maintainExchange,clock=Date.now){
  const deadline=clock()+40000
  const actor=await schedulerId(storage)
  let changes=0
  while(changes<18 && clock()<deadline && await step(storage,actor))changes++
  return changes
}

export function startScheduler(storage,publish=async()=>{}){
  let actor,timer,stopped=false,failures=0
  async function checkedStorage(...args){
    try{return await storage(...args)}
    catch{throw Object.assign(Error('Storage unavailable'),{storageFailure:true})}
  }
  async function tick(){
    let delay=5000
    let health
    try{
      actor??=await schedulerId(checkedStorage)
      if(stopped)return
      const action=await maintainExchange(checkedStorage,actor,state=>{health=state})
      // Catch up without overlapping writes or issuing a burst of candle requests.
      if(action)delay=1000
      if(failures)console.info('Exchange scheduler recovered')
      failures=0
    }catch(error){
      health={time:Date.now(),failure:error?.storageFailure?'storage':'exchange'}
      failures++
      delay=Math.min(30000,1000*2**Math.min(failures,5))
      if(failures===1||failures%10===0)
        console.error('Exchange scheduler retrying',error?.status??error?.name)
    }
    if(!stopped){
      timer=setTimeout(tick,delay)
      try{await publish(health)}catch{console.error('Could not save scheduler heartbeat.')}
    }
  }
  void tick()
  return ()=>{stopped=true;clearTimeout(timer)}
}
