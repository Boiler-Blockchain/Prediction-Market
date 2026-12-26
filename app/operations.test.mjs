import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inspectJournal,concentratedTrading} from './operations.mjs'
import {replay} from './exchange.mjs'
test('review requires repeated resolved markets and counts each match only once',()=>{
  const rows=[]
  for(let m=1;m<=6;m++){
    rows.push({op:'create',u:3,m,asset:'BTC',time:1,closesAt:60000},
      {op:'order',m,u:3,buy:true,yes:true,q:5,p:50,time:2},
      {op:'order',m,u:m===6?5:4,buy:true,yes:false,q:5,p:50,time:3})
    if(m===5)assert.deepEqual(concentratedTrading(replay(rows)),[])
    rows.push({op:'resolve',u:6,m,yes:true,time:60001})
    if(m===5)assert.deepEqual(concentratedTrading(replay(rows)),[
      {trader:1,counterparty:2,markets:5,shares:25,minPercent:100}])
  }
  assert.deepEqual(concentratedTrading(replay(rows)),[])
})
test('host flags delayed settlement and extracts only replay data',async()=>{
  const body={op:'create',m:1,u:3,asset:'SOL',time:1,closesAt:60000,strike:1}
  const result=await inspectJournal(async()=>[{seq:1,body,request_id:'excluded'}],160000)
  assert.equal(result.summary.delayed,1)
  assert.deepEqual(result.rows,[body])
  await assert.rejects(inspectJournal(async()=>[{seq:2,body}]),/sequence/)
})
