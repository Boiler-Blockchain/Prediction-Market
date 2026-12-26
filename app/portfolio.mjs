// Group all entries, early exits and payouts by contract, including both sides.
// A sale alone does not make a still-open contract a resolved prediction.
export function resolvedPerformance({markets,fills,payouts}){
  const totals=new Map()
  for(const f of fills){
    if(typeof markets[f.m-1]?.result!=='boolean')continue
    totals.set(f.m,(totals.get(f.m)||0)+(f.buy?-1:1)*f.price*f.q)
  }
  for(const p of payouts)if(totals.has(p.m))totals.set(p.m,totals.get(p.m)+p.amount)
  const result={count:totals.size,wins:0,losses:0,flat:0,net:0,gains:0,lossAmount:0,best:null,worst:null}
  for(const [m,pnl] of totals){
    result.net+=pnl
    if(pnl>0){
      result.wins++
      result.gains+=pnl
      if(!result.best||pnl>result.best.pnl)result.best={m,pnl}
    }else if(pnl<0){
      result.losses++
      result.lossAmount+=pnl
      if(!result.worst||pnl<result.worst.pnl)result.worst={m,pnl}
    }else result.flat++
  }
  return result
}

export function portfolioHistory(state){
  // Reprice existing inventory on each public fill. Account fills change inventory
  // at that same price, so only previously held shares contribute to the move.
  const lots=new Map(),events=[],series=[]
  const assets={}
  let peak=100000,drawdown=0
  let value=100000,realized=0
  const id=(m,y)=>m+'-'+Number(y)
  const touched=new Set(state.fills.map(f=>f.m))
  for(const m of state.markets)if(touched.has(m.m))for(const t of m.trades)events.push({...t,kind:0})
  for(const f of state.fills)events.push({...f,kind:1})
  for(const p of state.payouts)events.push({...p,kind:2})
  events.sort((a,b)=>a.time-b.time||(a.taker??Infinity)-(b.taker??Infinity)||a.n-b.n||a.kind-b.kind)
  let started=false
  for(const e of events){
    if(!e.kind){
      for(const side of [true,false]){
        const l=lots.get(id(e.m,side)),mark=side?e.p:100-e.p
        if(l){value+=l.q*(mark-l.mark);l.mark=mark}
      }
    }else{
      const asset=state.markets[e.m-1].asset
      const stats=assets[asset]??={cost:0,proceeds:0,value:0,volume:0}
      if(e.kind===2)stats.proceeds+=e.amount
      else{
        stats.volume+=e.q
        if(e.buy)stats.cost+=e.price*e.q
        else stats.proceeds+=e.price*e.q
      }
      const key=id(e.m,e.yes)
      const l=lots.get(key)||{q:0,cost:0,mark:e.price,m:e.m,yes:e.yes}
      if(e.kind===2){
        realized+=e.amount-l.cost
        value+=e.amount-l.mark*l.q
        lots.delete(key)
      }else if(e.buy){
        l.cost+=e.q*e.price;l.q+=e.q;lots.set(key,l)
      }else{
        const basis=l.cost*e.q/l.q
        realized+=e.q*e.price-basis
        l.q-=e.q;l.cost-=basis
        if(!l.q)lots.delete(key)
      }
      started=true
    }
    if(started){
      if(series.at(-1)?.time===e.time)series.pop()
      series.push({time:e.time,p:value})
    }
  }
  for(const l of lots.values())assets[state.markets[l.m-1].asset].value+=l.mark*l.q
  for(const stats of Object.values(assets)){
    stats.pnl=stats.value+stats.proceeds-stats.cost
    stats.roi=stats.cost?stats.pnl/stats.cost:0
  }
  for(const {p} of series){
    peak=Math.max(peak,p)
    drawdown=Math.max(drawdown,1-p/peak)
  }
  return {series,realized,lots:[...lots.values()],assets,peak,drawdown,resolved:resolvedPerformance(state)}
}
