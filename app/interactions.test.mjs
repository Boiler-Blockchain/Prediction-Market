import test from 'node:test'
import assert from 'node:assert/strict'
import {interaction,priceSignals} from './interactions.mjs'
test('report requests bind identity, reject review actions and require a valid comment',()=>{
  const input={trader:4,market:3,commentId:12,action:'report',uid:9,choice:'hide'}
  assert.deepEqual(interaction(4,input),{uid:4,contract:3,action:'report',target_id:12})
  assert.equal(interaction(5,input),null)
  for(const action of ['hide','restore','dismiss'])assert.equal(interaction(4,{...input,action}),null)
  for(const commentId of [0,-1,1.2,'1',null])assert.equal(interaction(4,{...input,commentId}),null)
  for(const message of ['\u200b','\u200d','hello\u202e','\u001b[0m'])
    assert.equal(interaction(4,{...input,action:'comment',message}),null)
})
test('only authenticated identity controls comments and price rules',()=>{
  const request={market:1,action:'comment',message:'  hello  ',trader:4,uid:5}
  assert.equal(interaction(4,request).uid,4)
  assert.equal(interaction(4,request).content,'hello')
  assert.equal(interaction(5,request),null)
  for(const message of [' ','a'.repeat(401)])assert.equal(interaction(4,{...request,message}),null)
  for(const target of [-1,0,100,21.5])assert.equal(interaction(4,{...request,action:'alert',target,above:true}),null)
  assert.equal(interaction(4,{...request,action:'modify'}),null)
})
test('price alerts fire once, include equality and skip trades before registration',()=>{
  const m={m:1,trades:[70,35,40,55,75].map((p,n)=>({p,time:n+100,n}))}
  const rule={market:1,after_event:1,target:55,above:true}
  const {triggers}=priceSignals([m],[rule])
  assert.equal(triggers.length,1)
  assert.equal(triggers[0].time,103)
  assert.equal(priceSignals([m],[{...rule,above:false}]).triggers[0].time,102)
  assert.equal(priceSignals([m],[{...rule,after_event:4}]).triggers.length,0)
  assert.equal(priceSignals([{...m,trades:[]}],[rule]).triggers.length,0)
})
import {command,replay} from './exchange.mjs'

test('a partial fill stays final, modification is rejected and only the owner may cancel the remainder',()=>{
  const time=Date.now()
  const rows=[
    {op:'create',asset:'BTC',m:1,u:3,time,closesAt:time+60000},
    {op:'order',m:1,u:3,yes:true,buy:true,q:10,p:60,ioc:false,time},
    {op:'order',m:1,u:4,yes:false,buy:true,q:4,p:40,ioc:false,time}
  ]
  const book=replay(rows)
  assert.equal(book.view(3).mine[0].left,6)
  const cancel={op:'cancel',m:1,id:2}
  assert.throws(()=>command({...rows[1],id:2,op:'modify',p:55},3,book.view(3)),/Invalid order/)
  assert.throws(()=>command(cancel,4,book.view(4)),/no longer open/)
  const after=replay([...rows,command(cancel,3,book.view(3))]).view(3)
  assert.equal(after.mine.length,0)
  assert.equal(after.cash,99760)
  assert.equal(after.positions['1-1'],4)
  assert.equal(after.fills.length,1)
})
