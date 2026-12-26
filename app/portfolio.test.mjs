import test from 'node:test'
import assert from 'node:assert/strict'
import {portfolioHistory,resolvedPerformance} from './portfolio.mjs'

test('resolved performance groups both sides and exits, excludes pending positions and keeps ties',()=>{
  const fill=(m,price,q,buy=true,yes=true)=>({m,price,q,buy,yes})
  const result=resolvedPerformance({
    markets:[{result:false},{result:true},{result:false},{pending:true}],
    fills:[fill(1,60,10),fill(2,30,10),fill(2,60,5,false),fill(2,50,2,true,false),
      fill(3,40,2),fill(3,40,2,false),fill(4,99,100)],
    payouts:[{m:1,amount:0},{m:2,amount:500},{m:2,amount:0}]
  })
  assert.deepEqual(result,{count:3,wins:1,losses:1,flat:1,net:-200,gains:400,lossAmount:-600,
    best:{m:2,pnl:400},worst:{m:1,pnl:-600}})
})

test('partial exit, drawdown and open NO inventory reconcile',()=>{
  const trades=[60,80,40].map((p,i)=>({p,m:1,n:i+1,time:i+1}))
  const other={p:60,m:2,n:1,time:4}
  const v={markets:[{m:1,asset:'BTC',trades},{m:2,asset:'ETH',trades:[other]}],payouts:[],
    fills:[{...trades[0],yes:true,q:10,buy:true,price:60},{...trades[1],yes:true,q:5,buy:false,price:80},
      {...other,yes:false,q:2,buy:true,price:40}]}
  const a=portfolioHistory(v)
  assert.equal(a.peak,100200)
  assert.equal(a.realized,100)
  assert.equal(a.assets.BTC.pnl,0)
  assert.equal(a.assets.ETH.value,80)
  assert.ok(Math.abs(a.drawdown-200/100200)<1e-10)
  v.payouts=[{time:5,m:1,yes:true,amount:500},{time:6,m:2,yes:false,amount:0}]
  const b=portfolioHistory(v)
  assert.equal(b.series.at(-1).p,100220)
  assert.equal(b.realized,220)
  assert.equal(b.assets.BTC.roi,.5)
  assert.equal(b.assets.ETH.roi,-1)
  assert.equal(b.lots.length,0)
})
test('no phantom returns on an empty account',()=>{
  const a=portfolioHistory({markets:[],fills:[],payouts:[]})
  assert.equal(a.drawdown,0)
  assert.deepEqual(a.assets,{})
})

