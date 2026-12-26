import test from 'node:test'
import assert from 'node:assert/strict'
import {inbox,preferenceArgs} from './activity.mjs'

test('preferences never accept another account or invalid IDs',()=>{
  assert.equal(preferenceArgs(5,{trader:6,seen:1}),null)
  assert.equal(preferenceArgs(5,{trader:5,market:-2,watching:true}),null)
  assert.equal(preferenceArgs(5,{trader:5,uid:6,market:2,watching:false}).uid,5)
})
test('inbox preserves partial fills and zero payouts, skips repeated scores',()=>{
  const view={markets:[{result:true}],fills:[1,2].map(q=>({q,time:q,m:1,buy:true,yes:false,price:40})),payouts:[{time:3,m:1,q:3,yes:false,amount:0}]}
  const scores=[{time:3,score:40},{time:4,score:40},{time:5,score:52}]
  const items=inbox(view,scores)
  assert.equal(items.length,5)
  assert.deepEqual(items,inbox(view,scores))
  assert.match(items[0].text,/40.00.*52.00/)
  assert.match(items[1].text,/YES.*NO.*0.00/)
  assert.equal(items.filter(a=>a.time>3).length,1)
  assert.deepEqual(inbox({fills:[],payouts:[]}),[])
})
test('a trader who exited early still gets one resolution and no fake payout',()=>{
  const list=inbox({markets:[{resolvedAt:10,result:false}],fills:[1,2].map(time=>({time,m:1,q:1,yes:true,buy:time===1,price:60})),payouts:[]})
  assert.equal(list.length,3)
  assert.match(list[0].text,/Resolved NO.*closed before/)
})
