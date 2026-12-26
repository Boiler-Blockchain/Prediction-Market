import test from 'node:test'
import assert from 'node:assert/strict'
import {ranking} from './scores.mjs'
import {achievements} from './achievements.mjs'

test('split fills and hedges count once and badges disclose no private lots',()=>{
  const fills=[],settlements=[],assets={}
  for(let m=1;m<=30;m++){
    assets[m]='BTC'
    for(const yes of [true,true,false])fills.push({u:3,m,yes,buy:true,q:1,price:50})
    settlements.push({m,yes:m!==26,time:m})
  }
  const book={fills,settlements,scoringAssets:()=>assets}
  const r=ranking({3:{opponents:2,resolved_markets:30,score:81,win_rate:.7,recent:['private']}},4,book)
  assert.equal(r.record,undefined)
  const pub=r.leaderboard[0].record
  assert.equal(pub.markets,30)
  assert.equal(pub.best,25)
  assert.equal(pub.wins,29)
  assert.ok(pub.badges.includes('BTC Specialist'))
  assert.ok(pub.badges.includes('Distinguished Forecaster'))
  assert.equal(JSON.stringify(r).includes('private'),false)
  assert.equal(pub.positions,undefined)
})
test('an open fill earns no win and demo fills are excluded',()=>{
  const r=achievements({fills:[{u:3,m:1,q:10,price:45,buy:true,yes:true},{u:4,m:2}],scoringAssets:()=>({1:'SOL'}),settlements:[]})
  assert.deepEqual(r[3].badges,['Founding Trader'])
  assert.equal(r[4],undefined)
})
