import test from 'node:test'
import assert from 'node:assert/strict'
import {decision,isAdministrator} from './admin-tools.mjs'
import {adminMarkets,stopExchange} from './shared.mjs'

test('admin authorization uses the server session and checks current membership on every call',async()=>{
  const admins=new Set([3,7])
  const storage=async path=>{
    const id=Number(path.match(/eq\.(\d+)/)[1])
    return admins.has(id)?[{user_id:id}]:[]
  }
  for(const userId of [3,7])assert.equal(await isAdministrator({userId},storage),true)
  admins.delete(3)
  assert.equal(await isAdministrator({userId:3,isAdmin:true},storage),false)
  assert.equal(await isAdministrator(null,storage),false)
  assert.equal(await isAdministrator({userId:7},async()=>[{user_id:3}]),false)
  await assert.rejects(isAdministrator({userId:7},async()=>{throw Error('Unavailable')}))
})
test('decisions bind actor, validate reason and target, and never grant roles',()=>{
  const body={actor:7,revision:0,choice:'suspend',subject:9,reason:' repeated spam ',admin_id:3}
  assert.deepEqual(decision(7,body),{admin_id:7,expected:0,choice:'suspend',subject:9,note:'repeated spam'})
  for(const change of [{actor:3},{revision:-1},{choice:'grant'},{choice:'pause'},{subject:7},{subject:'9'},{reason:'  '},{reason:'x'.repeat(201)}])
    assert.equal(decision(7,{...body,...change}),null)
  assert.ok(decision(7,{...body,choice:'pause',subject:null}))
  assert.ok(decision(7,{...body,choice:'hide',subject:7}))
})
test('admin metrics count matches once and exclude portfolio and order details',async t=>{
  const socket=globalThis.WebSocket
  globalThis.WebSocket=undefined
  t.mock.method(globalThis,'fetch',async()=>({ok:false}))
  t.after(async()=>{globalThis.WebSocket=socket;await stopExchange()})
  const rows=[{op:'create',u:3,m:1,time:1,asset:'BTC',title:'BTC',strike:3,closesAt:Date.now()+60000},
    {op:'order',m:1,u:3,time:2,buy:true,yes:true,p:60,q:10},
    {op:'order',m:1,u:4,time:3,buy:true,yes:false,p:40,q:7}]
  const result=await adminMarkets(async path=>path.includes('gt.0&')?rows.map((body,i)=>({seq:i+1,body})):[],1)
  assert.equal(result.matches,1)
  assert.equal(result.volume,7)
  assert.equal(result.markets[0].participants,2)
  assert.deepEqual(Object.keys(result).sort(),['markets','matches','review','volume'])
})
