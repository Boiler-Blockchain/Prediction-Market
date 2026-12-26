import test from 'node:test'
import assert from 'node:assert/strict'
import {replay} from './exchange.mjs'
import {ranking,scores} from './scores.mjs'

function journal(count){
  const rows=[]
  for(let m=1;m<=count;m++){
    const time=m*1000
    rows.push({op:'create',asset:'BTC',m,u:0,series:'Hourly',time},
      {op:'order',m,u:3,yes:true,buy:true,p:40,q:10,time:time+1},
      {op:'order',m,u:4,yes:false,buy:true,p:60,q:10,time:time+2},
      {op:'resolve',m,u:0,yes:true,time:time+3})
  }
  return rows
}

test('empty orders, open positions and demo markets do not earn points',async()=>{
  const rows=journal(1)
  for(const count of [0,2,3])assert.deepEqual(await scores(replay(rows.slice(0,count)),1004),{})
  delete rows[0].series
  assert.deepEqual(await scores(replay(rows),1004),{})
})

test('several exits count once when the market resolves',async()=>{
  const rows=journal(1),result=rows.pop()
  for(const q of [2,3]){
    rows.push({op:'order',m:1,u:3,yes:true,buy:false,p:60,q,time:1003},
      {op:'order',m:1,u:5,yes:true,buy:true,p:60,q,time:1004})
  }
  const early=await scores(replay(rows),1010)
  assert.equal(early[3].resolved_markets,0)
  assert.equal(early[3].n_closed_lots,2)
  assert.equal(early[3].avg_edge_ticks,20)
  rows.push({...result,time:1005})
  const final=await scores(replay(rows),1010)
  assert.equal(final[3].resolved_markets,1)
  assert.equal(final[3].recent.length,3)
  assert.equal(final[3].by_asset.BTC.resolved_markets,1)
  assert.equal(final[4].win_rate,0)
})

test('rank appears only after 15 distinct market resolutions',async()=>{
  const before=ranking(await scores(replay(journal(14)),16000),3)
  assert.equal(before.rank,null)
  assert.equal(before.leaderboard.length,0)
  const after=ranking(await scores(replay(journal(15)),16000),3)
  assert.equal(after.rank,1)
  assert.equal(after.leaderboard.length,2)
  assert.equal(after.leaderboard[0].resolved,15)
  assert.equal(after.leaderboard[0].recent,undefined)
})
test('asset qualification, closed competitions and identity privacy',async()=>{
  const results=await scores(replay(journal(15)),16000)
  const r=ranking(results,3)
  assert.equal(r.boards.BTC.length,2)
  assert.equal(r.boards.ETH.length,0)
  assert.equal(r.boards.Month.length,0)
  assert.equal(r.winners.find(x=>x.period==='Month 1970-01').traderId,1)
  assert.equal(r.boards.BTC[0].recent,undefined)
  const partial=await scores(replay(journal(14)),16000)
  assert.deepEqual(ranking(partial,3).winners,[])
})
test('one pair alone cannot qualify for public shared rankings',async()=>{
  const rows=journal(15)
  const book=replay(rows)
  const r=ranking(await scores(book,16000),3,book)
  assert.equal(r.rank,null)
  assert.equal(r.reputation.opponents,1)
  assert.deepEqual(r.winners,[])
  assert.deepEqual(r.boards.BTC,[])
  rows[2].u=5
  const diverse=replay(rows)
  const eligible=ranking(await scores(diverse,16000),3,diverse)
  assert.equal(eligible.rank,1)
  assert.equal(eligible.boards.BTC.length,1)
  assert.equal(eligible.winners.length,3)
})
