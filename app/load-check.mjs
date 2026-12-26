// No external services: exercise the shared request queue and actual Rust binary.
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {sharedRequest,stopExchange} from './shared.mjs'

const count=100,latency=15
const start=Date.now()
const rows=['BTC','ETH','SOL'].flatMap((asset,i)=>['Hourly','Daily','Weekly'].map((series,j)=>({
  seq:3*i+j+1,body:{op:'create',m:3*i+j+1,u:3,asset,series,title:asset+' '+series,
    strike:100+j,time:start,closesAt:start+600000}
})))
let reads=0,writes=0
async function storage(path,init){
  await wait(latency)
  if(!init){
    reads++
    return rows.slice(Number(path.match(/gt\.(\d+)/)[1]))
  }
  const {expected,cmd}=JSON.parse(init.body)
  assert.equal(expected,rows.length)
  writes++
  rows.push({seq:rows.length+1,body:cmd})
  return true
}

const original=globalThis.fetch,socket=globalThis.WebSocket
globalThis.WebSocket=undefined
globalThis.fetch=async()=>({ok:false})
try{
  const ids=Array.from({length:count},(_,i)=>i+1)
  const bid={op:'order',version:9,m:1,p:60,q:5,buy:true,yes:true,ioc:false}
  const orders=await Promise.allSettled(ids.map(id=>sharedRequest(storage,id,{...bid,request:crypto.randomUUID()})))
  assert.equal(orders.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(orders.filter(r=>r.reason?.message.includes('Market updated')).length,count-1)
  assert.equal(writes,1)
  await stopExchange()
  reads=0
  const begin=performance.now(),durations=[]
  await Promise.all(ids.map(async id=>{
    const view=await sharedRequest(storage,id)
    durations.push(performance.now()-begin)
    assert.equal(view.trader,id)
    assert.equal(view.markets.length,9)
    assert.equal(view.version,10)
    assert.equal(view.cash,id===1?99700:100000)
    assert.equal(view.mine.length,id===1?1:0)
  }))
  durations.sort((a,b)=>a-b)
  console.log({readers:count,concurrentBids:count,commits:writes,simulatedStorageMs:latency,
    journalReads:reads,p95ReadMs:Math.round(durations[94]),slowestReadMs:Math.round(durations.at(-1))})
}finally{
  await stopExchange()
  globalThis.WebSocket=socket
  globalThis.fetch=original
}
