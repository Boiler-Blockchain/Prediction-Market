const minute=60000
export const coins=['BTC','ETH','SOL']
export function contract(asset,strike,closesAt){
  const date=new Date(closesAt).toISOString().slice(0,16).replace('T',' ')
  return {asset,strike,closesAt,category:asset,
    title:'Will '+asset+' close above $'+strike.toLocaleString('en-US')+' at '+date+' UTC?'}
}

// Only the server constructs settlement commands. Missing candles remain pending.
const retries=new Map()
export function settlementStatus(markets,now=Date.now()){
  const pending=markets.filter(m=>!m.archived&&m.asset&&m.result===undefined&&now>=m.closesAt)
  if(pending.some(m=>now-m.closesAt>45000))return 'Coinbase settlement delayed - retrying'
  if(pending.length)return 'Waiting for Coinbase close'
  return markets.some(m=>m.source)?'Last settlement verified via Coinbase':'Settlement via Coinbase at cutoff'
}
export async function nextSettlement(markets,u,now=Date.now(),request=fetch){
  for(const [key,until] of retries)if(until<=now)retries.delete(key)
  for(const market of markets){
    const {asset,strike,closesAt,m,result}=market
    if(market.archived||!coins.includes(asset)||result!==undefined||now<closesAt+15000)continue
    const key=asset+':'+closesAt
    const start=closesAt-minute
    const params=new URLSearchParams({granularity:'60',start:new Date(start).toISOString(),end:new Date(closesAt).toISOString()})
    const url='https://api.exchange.coinbase.com/products/'+asset+'-USD/candles?'+params
    // Use the first committed close, even across restarts or Coinbase revisions.
    let prior
    for(const other of markets){
      if(other.archived||other.asset!==asset||other.closesAt!==closesAt||other.source!==url||
        !Number.isFinite(other.close)||other.close<=0||other.result!==(other.close>other.strike)||
        !Number.isFinite(other.resolvedAt)||other.resolvedAt<closesAt)continue
      if(!prior||other.resolvedAt<prior.resolvedAt)prior=other
    }
    if(prior){
      retries.delete(key)
      return {op:'resolve',m,u,time:now,yes:prior.close>strike,close:prior.close,source:url}
    }
    if(retries.has(key))continue
    retries.set(key,now+30000)
    try{
      const response=await request(url,{signal:AbortSignal.timeout(2500),cache:'no-store',redirect:'error'})
      if(!response.ok)return
      const data=await response.json()
      const matches=data.filter(row=>Array.isArray(row)&&row[0]===start/1000)
      if(matches.length!==1)return
      const [,low,high,open,close,volume]=matches[0]
      if(![low,high,open,close,volume].every(v=>Number.isFinite(v)&&v>0)
        ||low>Math.min(open,close)||high<Math.max(open,close))return
      retries.delete(key)
      return {op:'resolve',m,u,time:now,yes:close>strike,close,source:url}
    }catch{return}
  }
}
