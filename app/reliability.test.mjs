import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {supervise} from './supervise.mjs'
import {alertChanges,exchangeHealth,problems,probeWeb} from './health.mjs'
import {sharedRequest,stopExchange} from './shared.mjs'
import {startScheduler} from './scheduler.mjs'
import {quotes} from './quotes.mjs'

test('a real crashed child restarts, then intentional shutdown stops the supervisor',async()=>{
  const controller=new AbortController()
  const delays=[]
  let starts=0
  const status=await supervise(controller.signal,{
    port:async()=>'free',report:()=>{},sleep:async delay=>{delays.push(delay)},
    start:()=>{
      starts++
      const child=spawn(process.execPath,['-e',starts===1?'process.exit(1)':'setTimeout(()=>process.exit(0),1200)'],{stdio:'ignore',windowsHide:true})
      if(starts===2)child.once('spawn',()=>controller.abort('SIGTERM'))
      return child
    }
  })
  assert.equal(status,0)
  assert.equal(starts,2)
  assert.deepEqual(delays,[2000])
})

test('crash loops stop after five retries and occupied ports are never reclaimed',async()=>{
  const delays=[]
  const options={port:async()=>'free',clock:()=>0,report:()=>{},sleep:async delay=>{delays.push(delay)},
    start:()=>spawn(process.execPath,['-e','process.exit(1)'],{stdio:'ignore',windowsHide:true})}
  const {signal}=new AbortController()
  assert.equal(await supervise(signal,options),1)
  assert.deepEqual(delays,[2000,4000,8000,16000,32000])
  assert.equal(await supervise(signal,{...options,port:async()=>'occupied',start:assert.fail}),1)
})

test('heartbeat identifies stale feeds, missed payouts and recovery without duplicate alerts',async()=>{
  const now=150000
  const state=exchangeHealth([{m:1,asset:'BTC',closesAt:1},{m:2,asset:'SOL',closesAt:1,result:false},
    {m:3,asset:'ETH',closesAt:now-90000}],{BTC:{time:now},ETH:{time:now-15001}},now)
  const issues=problems(true,state,now)
  assert.deepEqual(issues,['Coinbase ETH price stale','Coinbase SOL price stale','Settlement overdue for market 1'])
  const output=[],report=alertChanges(message=>output.push(message))
  await report(issues)
  await report(issues)
  assert.equal(output.length,3)
  await report(problems(false,{time:now,failure:'storage'},now))
  assert.ok(!output.some(s=>s.startsWith('CLEARED')))
  await report([])
  assert.equal(output.filter(s=>s.startsWith('CLEARED')).length,5)
  assert.match(problems(true,state,now+46000)[0],/heartbeat/)
  assert.equal(await probeWeb(async()=>new Response('unrelated')),false)
  assert.equal(await probeWeb(async()=>new Response('BoilerMarket shared host')),true)
})

test('blocked websocket falls back to ticker snapshots for all three coins',async t=>{
  const socket=globalThis.WebSocket
  t.after(()=>{globalThis.WebSocket=socket})
  globalThis.WebSocket=class {constructor(){throw Error('blocked')}}
  t.mock.method(globalThis,'fetch',async()=>Response.json({price:'100',time:new Date().toISOString()}))
  quotes()
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(Object.keys(quotes()).sort(),['BTC','ETH','SOL'])
})

test('scheduler reports a storage failure then retries and recovers',{timeout:10000},async t=>{
  const states=[]
  t.mock.method(console,'error',()=>{})
  t.mock.method(console,'info',()=>{})
  t.mock.method(globalThis,'fetch',async()=>({ok:false}))
  const socket=globalThis.WebSocket
  globalThis.WebSocket=undefined
  let calls=0
  let complete
  const recovered=new Promise(resolve=>{complete=resolve})
  const stop=startScheduler(async (path,init)=>{
    if(!calls++)throw Error('storage offline')
    if(path==='rpc/bm_commit'){
      assert.equal(JSON.parse(init.body).cmd.op,'create')
      return true
    }
    return path.startsWith('users?')?[{id:1}]:[]
  },async state=>{states.push(state);if(states.length===2)complete()})
  t.after(async()=>{stop();globalThis.WebSocket=socket;await stopExchange()})
  await recovered
  assert.equal(states[0].failure,'storage')
  assert.equal(states[1].failure,undefined)
  assert.ok(Array.isArray(states[1].overdue))
})

test('batches do not cross writes, even when the commit response is lost',async t=>{
  t.mock.method(globalThis,'fetch',async()=>({ok:false}))
  const socket=globalThis.WebSocket
  globalThis.WebSocket=undefined
  t.after(async()=>{globalThis.WebSocket=socket;await stopExchange()})
  const now=Date.now()
  const rows=[{seq:1,body:{op:'create',m:1,u:3,time:now,closesAt:now+60000,asset:'BTC',strike:50}}]
  let writes=0
  async function storage(path,init){
    if(!init)return rows.slice(Number(path.match(/gt\.(\d+)/)[1]))
    writes++
    rows.push({seq:2,body:JSON.parse(init.body).cmd})
    throw Error('lost response')
  }
  const bid={version:1,request:crypto.randomUUID(),op:'order',m:1,p:60,q:10,buy:true,yes:true,ioc:false}
  const before=sharedRequest(storage,1)
  const write=assert.rejects(sharedRequest(storage,1,bid),/lost response/)
  const after=sharedRequest(storage,1)
  const peer=sharedRequest(storage,2)
  await write
  assert.equal((await before).cash,100000)
  assert.equal((await after).cash,99400)
  assert.equal((await peer).mine.length,0)
  assert.equal((await after).mine.length,1)
  await assert.rejects(sharedRequest(storage,1,bid),/Market updated/)
  assert.equal(writes,1)
})

test('an abandoned submission is discarded if the journal refresh stalls before commit',async t=>{
  const socket=globalThis.WebSocket
  globalThis.WebSocket=undefined
  t.mock.method(globalThis,'fetch',async()=>({ok:false}))
  t.after(async()=>{globalThis.WebSocket=socket;await stopExchange()})
  const controller=new AbortController()
  const rows=[{seq:1,body:{op:'create',m:1,u:3,time:Date.now(),closesAt:Date.now()+60000,asset:'BTC',strike:50}}]
  let writes=0
  async function storage(path,init){
    if(init){writes++;return true}
    controller.abort()
    return rows.slice(Number(path.match(/gt\.(\d+)/)[1]))
  }
  const order={version:1,request:crypto.randomUUID(),op:'order',m:1,p:60,q:10,buy:true,yes:true,ioc:false}
  await assert.rejects(sharedRequest(storage,1,order,controller.signal),/expired before commit/)
  assert.equal(writes,0)
  assert.equal((await sharedRequest(storage,1)).cash,100000)
})
