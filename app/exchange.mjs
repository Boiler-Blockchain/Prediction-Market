import { coins,contract } from './crypto.mjs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

export const binary = resolve(process.cwd(),'engine/target/debug/market' + (process.platform==='win32'?'.exe':''))
export function check(ok,message) {
  if(!ok) throw Object.assign(new Error(message),{status:400})
}
export function encode(c,i){
  const args={create:[0],order:[1,+c.yes,+c.buy,c.p,c.q,c.ioc?1:0],cancel:[2,c.id],resolve:[3]}
  return [i+1,c.m,c.u,...args[c.op]].join(' ')
}

// Rebuild from the committed journal before publishing a new state.
export function replay(rows){
  if(!rows.length)return ledger()
  const result=spawnSync(binary,[],{input:rows.map(encode).join('\n')+'\n',encoding:'utf8',maxBuffer:32*1024*1024,windowsHide:true})
  if(result.status!==0) throw result.error || Error(result.stderr)
  const events=new Map()
  for(const line of result.stdout.trim().split('\n').filter(Boolean)){
    const [seq,...event]=line.split(' ')
    if(!events.has(+seq)) events.set(+seq,[])
    events.get(+seq).push(event)
  }
  const book=ledger()
  rows.forEach((row,i)=>book.apply(row,events.get(i+1)||[]))
  return book
}

export function ledger(){
  let version=0
  const markets=[],orders={},fills=[],accounts={},settlements=[]
  function account(u){
    return accounts[u]??={cash:u<3?100000000:100000,positions:{},payouts:[]}
  }
  function apply(c,events){
    const id=++version
    if(c.op==='create') markets.push({...c,trades:[],volume:0})
    const market=markets[c.m-1]
    if(c.op==='order') orders[id]={...c,id,left:c.q,filled:0}
    for(const [n,type,a,b,p,q] of events){
      if(type==='reject') check(false,a==='OpenOrderCap'?'Cancel an open order first (8 per market).':a)
      if(type==='cancel'||type==='expire'){
        orders[a].left=0
        orders[a].reason=b||'Expired'
      }
      if(type!=='trade') continue
      const trade={time:c.time,m:c.m,n:+n,p:+p,q:+q,maker:+a,taker:+b}
      market.trades.push(trade)
      market.volume+=+q
      for(const o of [orders[a],orders[b]]){
        const owner=account(o.u)
        const price=o.yes?+p:100-p
        const key=c.m+'-'+Number(o.yes)
        const delta=o.buy?+q:-q
        owner.cash-=delta*price
        owner.positions[key]=(owner.positions[key]||0)+delta
        o.left-=+q
        o.filled+=+q
        fills.push({...trade,u:o.u,yes:o.yes,buy:o.buy,price,order:o.id})
      }
    }
    if(c.op==='resolve'){
      settlements.push(c)
      market.result=c.yes
      market.resolvedAt=c.time
      market.close=c.close
      market.source=c.source
      for(const owner of Object.values(accounts)){
        for(const side of [true,false]){
          const key=c.m+'-'+Number(side)
          const held=owner.positions[key]||0
          if(!held) continue
          const amount=c.yes===side?held*100:0
          owner.cash+=amount
          owner.payouts.push({m:c.m,yes:side,q:held,amount,time:c.time})
          delete owner.positions[key]
        }
      }
    }
  }
  function view(u,now=Date.now()){
  for(const market of markets)market.pending=market.result===undefined&&now>=market.closesAt
  const open=Object.values(orders).filter(o=>o.left&&!markets[o.m-1].pending)
  for(const market of markets){
    const bids={},asks={}
    for(const o of open.filter(o=>o.m===market.m)){
      const side=o.yes===o.buy?bids:asks
      const price=o.yes?o.p:100-o.p
      side[price]=(side[price]||0)+o.left
    }
    market.bids=Object.entries(bids).reverse()
    market.asks=Object.entries(asks)
  }
    const owner=account(u)
    const mine=open.filter(o=>o.u===u)
    const available={...owner.positions}
    let cash=owner.cash
    for(const o of mine){
      if(o.buy) cash-=o.p*o.left
      else available[o.m+'-'+Number(o.yes)]-=o.left
    }
    const participants=new Map()
    for(const {m,u:id} of fills){
      if(!participants.has(m))participants.set(m,new Set())
      participants.get(m).add(id)
    }
    return {markets:markets.map(({u:creator,...market})=>({...market,participants:participants.get(market.m)?.size||0,canResolve:!market.asset&&creator===u})),
      mine,cash,available,positions:owner.positions,payouts:owner.payouts,fills:fills.filter(f=>f.u===u),version}
  }
  function scoringAssets(){
    // The original six demo contracts had creator 0 and no series.
    return Object.fromEntries(markets
      .filter(m=>m.asset&&!m.archived&&(m.u>2||m.series))
      .map(m=>[m.m,m.asset]))
  }
  return {apply,view,orders,fills,settlements,scoringAssets,get version(){return version}}
}

export function command(data,u,state){
  const {op,m,yes,buy,p,q,ioc,id}=data
  const time=Date.now()
  if(op==='create'){
    const {asset,strike,closesAt}=data
    check(coins.includes(asset),'Choose BTC, ETH or SOL.')
    check(Number.isSafeInteger(strike)&&strike>=1&&strike<=10000000,'Enter a whole USD strike from 1 to 10,000,000.')
    check(Number.isSafeInteger(closesAt)&&closesAt%60000===0&&closesAt>time&&closesAt<=time+366*86400000,'Choose a future minute within one year.')
    check(!state.markets.some(x=>x.asset===asset&&x.strike===strike&&x.closesAt===closesAt),'This market already exists.')
    return {op,u,time,m:state.markets.length+1,...contract(asset,strike,closesAt)}
  }
  const market=state.markets.find(x=>x.m===m)
  check(market && !market.archived && market.result===undefined,'Market unavailable.')
  check(!market.asset||time<market.closesAt,'Trading has ended.')
  if(op==='cancel'){
    check(state.mine.some(o=>o.id===id&&o.m===m),'Order no longer open.')
    return {op,u,time,m,id}
  }
  check(typeof yes==='boolean','Select an outcome.')
  if(op==='resolve'){
    check(!market.asset&&market.canResolve,'Only the creator can resolve this market.')
    return {op,u,time,m,yes}
  }
  check(market.asset,'Legacy market. Trading disabled.')
  check(op==='order'&&typeof buy==='boolean'&&typeof ioc==='boolean','Invalid order.')
  check(Number.isInteger(p)&&p>=1&&p<=99&&Number.isInteger(q)&&q>=1&&q<=1000,'Use 1–99¢ and 1–1,000 whole shares.')
  if(buy) check(state.cash>=p*q,'Insufficient available cash.')
  else check((state.available[m+'-'+Number(yes)]||0)>=q,'Insufficient available shares.')
  return {op,m,u,time,yes,buy,p,q,ioc}
}
