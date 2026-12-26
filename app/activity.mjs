export function preferenceArgs(userId,data){
  const args={uid:userId,mark_seen:null,market:null,watching:null}
  if(data===undefined)return args
  if(!data||data.trader!==userId)return null
  if(Number.isSafeInteger(data.seen)&&data.seen>0)return {...args,mark_seen:data.seen}
  if(Number.isSafeInteger(data.market)&&data.market>0&&data.market<=2147483647&&typeof data.watching==='boolean')
    return {...args,market:data.market,watching:data.watching}
  return null
}

export async function preferences(storage,args){
  return storage('rpc/bm_preferences',{method:'POST',body:JSON.stringify(args),signal:AbortSignal.timeout(2000)})
}

// Derive the inbox from the private ledger. Reloads and journal replay are idempotent.
export function inbox(view,scores=[]){
  const events=[]
  const traded=new Set()
  for(const f of view.fills){
    traded.add(f.m)
    events.push({time:f.time,m:f.m,text:(f.buy?'Bought ':'Sold ')+f.q+(f.yes?' YES':' NO')+' at '+f.price+'¢'})
  }
  for(const p of view.payouts){
    traded.delete(p.m)
    const result=view.markets[p.m-1].result?'YES':'NO'
    events.push({time:p.time,m:p.m,text:'Resolved '+result+' · '+p.q+(p.yes?' YES':' NO')+' paid $'+(p.amount/100).toFixed(2)})
  }
  for(const m of traded){
    const market=view.markets[m-1]
    if(market.resolvedAt)events.push({time:market.resolvedAt,m,text:'Resolved '+(market.result?'YES':'NO')+' · Position closed before settlement'})
  }
  scores.forEach(({time,score},i)=>{
    if(i===0&&scores.length===101)return
    if(i&&scores[i-1].score===score)return
    events.push({time,text:'Reputation '+(i?scores[i-1].score.toFixed(2)+' → ':'')+score.toFixed(2)})
  })
  return events.sort((a,b)=>b.time-a.time).slice(0,100)
}
