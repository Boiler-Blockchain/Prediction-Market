import {replay} from './exchange.mjs'
import {scores} from './scores.mjs'

// Private review signal only. A quiet book can legitimately have one active pair.
export function concentratedTrading(book){
  const resolved=new Set(book.settlements.map(s=>s.m))
  const pairs=new Map(),totals=new Map()
  for(const fill of book.fills){
    if(fill.order!==fill.maker||!resolved.has(fill.m))continue
    const other=book.orders[fill.taker]?.u
    if(!other||other<=2||fill.u<=2||other===fill.u)continue
    const [a,b]=[fill.u-2,other-2].sort((x,y)=>x-y)
    const key=a+'-'+b
    if(!pairs.has(key))pairs.set(key,{a,b,markets:new Set(),volume:0})
    const pair=pairs.get(key)
    pair.markets.add(fill.m)
    pair.volume+=fill.q
    for(const id of [a,b])totals.set(id,(totals.get(id)||0)+fill.q)
  }
  const flags=[]
  for(const {a,b,markets,volume} of pairs.values()){
    const fraction=volume/Math.max(totals.get(a),totals.get(b))
    if(markets.size>=5&&fraction>=0.9)
      flags.push({trader:a,counterparty:b,markets:markets.size,shares:volume,minPercent:Math.floor(fraction*100)})
  }
  return flags
}

export async function inspectJournal(storage,now=Date.now()){
  const rows=[]
  const [last]=await storage('bm_commands?select=seq&order=seq.desc&limit=1')
  const head=last?.seq||0
  while(rows.length<head){
    const page=await storage('bm_commands?select=seq,body&seq=gt.'+rows.length+'&seq=lte.'+head+'&order=seq.asc&limit=500')
    if(!page.length)throw Error('Incomplete journal')
    for(const {seq,body} of page){
      if(seq!==rows.length+1)throw Error('Unexpected journal sequence')
      rows.push(body)
    }
  }
  const book=replay(rows)
  const snapshot=book.view(0,now)
  const markets=snapshot.markets.filter(m=>!m.archived&&m.asset).map(m=>({
    id:m.m,asset:m.asset,strike:m.strike,cutoff:new Date(m.closesAt).toISOString(),
    status:m.result!==undefined?(m.result?'YES':'NO'):m.pending?(now>m.closesAt+90000?'Delayed':'Pending'):'Open',
    volume:m.volume,participants:m.participants
  }))
  const scored=await scores(book,rows.at(-1)?.time||now)
  return {rows,markets,review:concentratedTrading(book),summary:{commands:head,trades:book.fills.length/2,scored:Object.keys(scored).length,
    delayed:markets.filter(m=>m.status==='Delayed').length}}
}

