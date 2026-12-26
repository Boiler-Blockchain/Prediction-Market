// Only completed contracts contribute to milestones. Combine both sides and
// partial exits before counting one result per market.
export function achievements(book){
  const assets=book.scoringAssets()
  const traders=new Map()
  for(const f of book.fills){
    if(!assets[f.m]||f.u<=2)continue
    if(!traders.has(f.u))traders.set(f.u,{founder:traders.size<100,positions:new Map()})
    const {positions}=traders.get(f.u)
    const p=positions.get(f.m)||{cash:0,yes:0,no:0}
    const delta=f.buy?f.q:-f.q
    p.cash-=delta*f.price
    p[f.yes?'yes':'no']+=delta
    positions.set(f.m,p)
  }
  const resolved=new Map(book.settlements.map(s=>[s.m,s]))
  const output={}
  for(const [id,{positions,founder}] of traders){
    const record=[]
    let streak=0,best=0,wins=0
    const counts={}
    for(const [m,p] of positions){
      const result=resolved.get(m)
      if(!result)continue
      const net=p.cash+100*(result.yes?p.yes:p.no)
      record.push({time:result.time,m,net,asset:assets[m]})
    }
    record.sort((a,b)=>a.time-b.time||a.m-b.m)
    for(const {net,asset} of record){
      counts[asset]=(counts[asset]||0)+1
      if(net>0){wins++;streak++}else streak=0
      best=Math.max(best,streak)
    }
    const badges=[]
    if(founder)badges.push('Founding Trader')
    if(wins)badges.push('First Call')
    if(best>=5)badges.push('On a Roll')
    for(const [coin,n] of Object.entries(counts))if(n>=25)badges.push(coin+' Specialist')
    output[id]={badges,best,wins,markets:positions.size,form:record.slice(-10).map(r=>Math.sign(r.net)),counts}
  }
  return output
}
