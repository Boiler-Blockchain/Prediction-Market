import test from 'node:test'
import assert from 'node:assert/strict'
import {nextSettlement} from './crypto.mjs'
import {command,replay} from './exchange.mjs'

const end=Date.UTC(2027,2,1)
const start=end-60000
const candle=[start/1000,90,110,100,105,4]
const create=(m,strike,asset='BTC')=>({op:'create',m,u:3,time:start,asset,strike,closesAt:end})

test('one confirmed candle across different strikes survives a restart and equality settles NO',async()=>{
  const rows=[create(1,100),create(2,105),create(3,106),create(4,101,'ETH')]
  const settle=(now,request)=>nextSettlement(replay(rows).view(3,now).markets,5,now,request)
  let calls=0
  const request=async()=>{calls++;return Response.json([candle])}
  assert.equal(await settle(end+14999,request),undefined)
  assert.equal(calls,0)
  const first=await settle(end+15000,request)
  assert.equal(first.yes,true)
  rows.push(first)
  for(const id of [2,3]){
    const row=await settle(end+id*10000,request)
    assert.equal(row.m,id)
    assert.equal(row.close,105)
    assert.equal(row.source,first.source)
    assert.equal(row.yes,false)
    rows.push(row)
  }
  assert.equal(calls,1)
  const eth=await settle(end+40000,request)
  assert.equal(calls,2)
  assert.match(eth.source,/ETH-USD/)
})

test('wrong minute, duplicate, invalid range and missing data delay settlement until a valid retry',async()=>{
  const markets=[create(1,105,'SOL')]
  let now=end+15000
  let calls=0
  const attempt=body=>nextSettlement(markets,5,now,async()=>{calls++;return Response.json(body)})
  for(const body of [[[end/1000,...candle.slice(1)]],[candle,candle],[[start/1000,90,102,100,105,1]],[]]){
    assert.equal(await attempt(body),undefined)
    const before=calls
    now+=29999
    assert.equal(await attempt([candle]),undefined)
    assert.equal(calls,before)
    now++
  }
  assert.equal((await attempt([candle])).yes,false)
})

test('unfilled immediate orders release cash and outstanding limits expire without a payout',()=>{
  const bid={op:'order',m:1,u:3,time:start+1,yes:true,buy:true,p:55,q:10,ioc:true}
  const rows=[create(1,100),bid]
  const empty=replay(rows).view(3,start+2)
  assert.equal(empty.cash,100000)
  assert.equal(empty.mine.length,0)
  assert.equal(empty.fills.length,0)
  rows.push({...bid,time:start+3,ioc:false})
  const book=replay(rows)
  const open=book.view(3,end-1)
  assert.equal(open.cash,99450)
  assert.equal(open.mine.length,1)
  const expired=book.view(3,end)
  assert.equal(expired.cash,100000)
  assert.equal(expired.mine.length,0)
  assert.equal(expired.markets[0].pending,true)
  rows.push({op:'resolve',m:1,u:5,time:end+15000,yes:true,close:105})
  const final=replay(rows).view(3,end+16000)
  assert.equal(final.cash,100000)
  assert.equal(final.mine.length,0)
  assert.equal(final.payouts.length,0)
})

test('clients cannot modify an order, settle crypto or sell unavailable shares',t=>{
  t.mock.timers.enable({apis:['Date'],now:start+10})
  const state=replay([create(1,100)]).view(3)
  assert.throws(()=>command({op:'modify',yes:true,m:1},3,state),/Invalid order/)
  assert.throws(()=>command({op:'resolve',yes:true,m:1},3,state),/resolve this market/)
  assert.throws(()=>command({op:'order',m:1,yes:true,buy:false,p:10,q:1,ioc:false},3,state),/Insufficient/)
})
