import test from 'node:test'
import assert from 'node:assert/strict'
import { maintainExchange, sharedRequest, stopExchange } from './shared.mjs'
import { startScheduler } from './scheduler.mjs'

test('two accounts share a book, settle offline and recover private portfolios',async t=>{
  const journal=[]
  let actor,conflict=false,missing=true
  const now=Date.UTC(2026,10,10,12,10)
  const cutoff=now+60000
  t.mock.timers.enable({apis:['Date'],now})
  const socket=globalThis.WebSocket
  globalThis.WebSocket=undefined
  t.after(async()=>{globalThis.WebSocket=socket;await stopExchange()})
  t.mock.method(globalThis,'fetch',async url=>{
    if(url.endsWith('/ticker'))return {ok:false}
    assert.match(url,/BTC-USD\/candles/)
    return Response.json(missing?[]:[[now/1000,98,110,99,105,12]])
  })
  async function storage(path,init){
    if(path.startsWith('users?')){
      if(init){
        assert.equal(JSON.parse(init.body).wallet_address,'system:boilermarket:scheduler')
        actor=3
      }
      return actor?[{id:actor}]:[]
    }
    if(!init){
      const offset=Number(path.match(/gt\.(\d+)/)[1])
      return journal.slice(offset,offset+1).map(({cmd},i)=>({seq:offset+i+1,body:cmd}))
    }
    assert.equal(path,'rpc/bm_commit')
    const entry=JSON.parse(init.body)
    assert.equal(entry.cmd.u,entry.actor+2)
    if(conflict||entry.expected!==journal.length)return false
    journal.push(entry)
    return true
  }
  const read=id=>sharedRequest(storage,id)
  const write=(id,version,data)=>sharedRequest(storage,id,{version,request:crypto.randomUUID(),...data})
  await write(1,0,{op:'create',asset:'BTC',strike:100,closesAt:cutoff})
  const order={op:'order',m:1,buy:true,yes:true,p:60,q:10,ioc:false}
  conflict=true
  await assert.rejects(write(1,1,order),/Exchange changed/)
  conflict=false
  assert.equal((await read(1)).cash,100000)
  const a=await write(1,1,order)
  const b=await read(2)
  assert.deepEqual(a.markets,b.markets)
  assert.deepEqual(b.markets[0].bids,[['60',10]])
  assert.equal(b.mine.length,0)
  assert.equal(a.cash,99400)
  await assert.rejects(write(2,1,order),/Market updated/)
  await assert.rejects(write(2,2,{op:'cancel',id:a.mine[0].id,m:1}),/no longer open/)
  await write(2,2,{...order,yes:false,p:40})
  assert.equal(journal[2].executions.length,2)
  assert.deepEqual((await read(1)).positions,{'1-1':10})
  assert.deepEqual((await read(2)).positions,{'1-0':10})
  t.mock.timers.setTime(cutoff+15000)
  await assert.rejects(write(1,3,order),/Trading has ended/)
  assert.equal(await maintainExchange(storage,3),null)
  missing=false
  t.mock.timers.setTime(cutoff+46000)
  assert.equal((await read(1)).version,3)
  const stop=startScheduler(storage)
  try{
    for(let i=0;i<100&&journal.length<4;i++)await new Promise(r=>setTimeout(r,30))
    assert.equal(journal.length,4)
  }finally{stop()}
  assert.equal(journal[3].actor,3)
  assert.equal(journal[3].snapshots.length,2)
  await stopExchange()
  assert.equal(await maintainExchange(storage,3),null)
  const [winner,loser]=await Promise.all([read(1),read(2)])
  assert.equal(winner.cash,100400)
  assert.equal(loser.cash,99600)
  assert.equal(winner.reputation.win_rate,1)
  assert.equal(loser.reputation.win_rate,0)
  assert.equal(winner.payouts.length,1)
  assert.equal(loser.payouts[0].amount,0)
  assert.equal(journal.length,4)
})

test('partial fill reserves only the remainder and cancellation survives replay',async t=>{
  const socket=globalThis.WebSocket
  globalThis.WebSocket=undefined
  t.mock.method(globalThis,'fetch',async()=>({ok:false}))
  t.after(async()=>{globalThis.WebSocket=socket;await stopExchange()})
  const now=Date.now()
  const rows=[{seq:1,body:{op:'create',m:1,u:3,asset:'BTC',strike:10,closesAt:now+60000,time:now,title:'Test'}}]
  async function storage(path,init){
    if(!init)return rows.slice(Number(path.match(/gt\.(\d+)/)[1]))
    const {expected,cmd}=JSON.parse(init.body)
    assert.equal(expected,rows.length)
    rows.push({seq:rows.length+1,body:cmd})
    return true
  }
  const post=(user,body)=>sharedRequest(storage,user,{m:1,version:rows.length,request:crypto.randomUUID(),...body})
  const bid={op:'order',buy:true,yes:true,p:60,q:10,ioc:false}
  const first=await post(1,bid)
  await post(2,{...bid,yes:false,p:40,q:4})
  await stopExchange()
  const partial=await sharedRequest(storage,1)
  assert.equal(partial.mine[0].left,6)
  assert.equal(partial.cash,99400)
  const cancel={op:'cancel',id:first.mine[0].id}
  await assert.rejects(post(2,cancel),/no longer open/)
  await post(1,cancel)
  await assert.rejects(post(1,cancel),/no longer open/)
  await stopExchange()
  const final=await sharedRequest(storage,1)
  assert.equal(final.mine.length,0)
  assert.equal(final.cash,99760)
  assert.deepEqual(final.positions,{'1-1':4})
  assert.equal((await sharedRequest(storage,2)).cash,99840)
  assert.equal(rows.length,4)
})

test('a fresh feed creates empty recurring books without a browser or duplicate orders',async t=>{
  const now=Date.UTC(2027,0,5,15,20)
  t.mock.timers.enable({apis:['Date'],now})
  const socket=globalThis.WebSocket
  globalThis.WebSocket=undefined
  t.after(async()=>{globalThis.WebSocket=socket;await stopExchange()})
  t.mock.method(globalThis,'fetch',async()=>Response.json({price:'200',time:new Date(now).toISOString()}))
  const rows=[]
  async function storage(path,init){
    if(!init)return rows.slice(Number(path.match(/gt\.(\d+)/)[1]))
    const {cmd,executions,expected}=JSON.parse(init.body)
    assert.equal(expected,rows.length)
    assert.equal(cmd.op,'create')
    assert.deepEqual(executions,[])
    rows.push({seq:rows.length+1,body:cmd})
    return true
  }
  await maintainExchange(storage,3)
  await new Promise(r=>setImmediate(r))
  for(let i=0;i<9;i++)assert.equal(await maintainExchange(storage,3),'create')
  assert.equal(await maintainExchange(storage,3),null)
  const {markets}=await sharedRequest(storage,1)
  assert.equal(new Set(markets.map(m=>m.asset+m.series)).size,9)
  assert.ok(markets.every(m=>!m.bids.length&&!m.asks.length&&!m.trades.length))
})
test('50 simultaneous submissions against one version commit once and replay consistently',async t=>{
  const socket=globalThis.WebSocket
  globalThis.WebSocket=undefined
  t.mock.method(globalThis,'fetch',async()=>({ok:false}))
  t.after(async()=>{globalThis.WebSocket=socket;await stopExchange()})
  const now=Date.now()
  const rows=[{seq:1,body:{op:'create',m:1,u:3,asset:'BTC',strike:10,closesAt:now+60000,time:now,title:'Test'}}]
  async function storage(path,init){
    if(!init)return rows.slice(Number(path.match(/gt\.(\d+)/)[1]))
    const {expected,cmd}=JSON.parse(init.body)
    assert.equal(expected,rows.length)
    rows.push({seq:rows.length+1,body:cmd})
    return true
  }
  const batch=Array.from({length:50},(_,i)=>sharedRequest(storage,i+1,{version:1,request:crypto.randomUUID(),op:'order',m:1,buy:true,yes:true,p:60,q:10,ioc:false}))
  const results=await Promise.allSettled(batch)
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
  assert.equal(results.filter(x=>x.reason?.message.includes('Market updated')).length,49)
  assert.equal(rows.length,2)
  await stopExchange()
  const views=await Promise.all(Array.from({length:50},(_,i)=>sharedRequest(storage,i+1)))
  assert.equal(views.reduce((n,v)=>n+v.mine.length,0),1)
  assert.ok(views.every(v=>v.version===2&&v.markets[0].bids[0][1]===10))
  assert.equal(views.reduce((n,v)=>n+v.cash,0),5000000-600)
})
