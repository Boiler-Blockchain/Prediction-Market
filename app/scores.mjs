import { execFile } from 'node:child_process'
import { resolve } from 'node:path'
import { achievements } from './achievements.mjs'

const minimumMarkets=15

export async function scores(book,time){
  const assets=book.scoringAssets()
  const fills=book.fills.filter(f=>f.u>2&&assets[f.m])
  if(!fills.length)return {}
  const settlements=book.settlements.filter(s=>assets[s.m])
  const input=JSON.stringify({fills,settlements,assets,time})
  const output=await new Promise((done,fail)=>{
    const python=process.env.VERCEL==='1'?resolve(process.cwd(),'runtime-python/bin/python3.12'):
      process.env.BM_PYTHON|| (process.platform==='win32'?'python':'python3')
    const child=execFile(python,
      [resolve(process.cwd(),'reputation/exchange_scores.py')],
      {encoding:'utf8',windowsHide:true,timeout:10000,maxBuffer:32*1024*1024},
      (error,stdout)=>error?fail(error):done(stdout))
    child.stdin.on('error',fail)
    child.stdin.end(input)
  })
  return JSON.parse(output)
}

export function ranking(results,u,book){
  const records=book?achievements(book):{}
  for(const [id,record] of Object.entries(records)){
    if(results[id]?.score>80&&results[id].resolved_markets>=30)record.badges.push('Distinguished Forecaster')
  }
  const entries=Object.entries(results)
  function board(select){
    return entries.map(([id,r])=>[id,select(r)])
      .filter(([,r])=>r?.resolved_markets>=minimumMarkets&&(!book||r.opponents>=2))
      .map(([id,r])=>({
        traderId:Number(id)-2,trader:'Trader '+(Number(id)-2),me:Number(id)===u,score:r.score,
        resolved:r.resolved_markets,winRate:r.win_rate,record:records[id]
      })).sort((a,b)=>b.score-a.score||b.resolved-a.resolved||a.traderId-b.traderId)
  }
  const now=new Date()
  const monday=new Date(now)
  monday.setUTCDate(now.getUTCDate()-(now.getUTCDay()+6)%7)
  const month=now.getUTCMonth()+1
  const periods={
    Week:'Week '+monday.toISOString().slice(0,10),
    Month:'Month '+now.toISOString().slice(0,7),
    Term:(month<=5?'Spring':month<=7?'Summer':'Fall')+' '+now.getUTCFullYear()
  }
  const ranked=board(r=>r)
  const boards={}
  for(const asset of ['BTC','ETH','SOL'])boards[asset]=board(r=>r.by_asset?.[asset]).slice(0,10)
  for(const [name,key] of Object.entries(periods))boards[name]=board(r=>r.competitions?.[key]).slice(0,10)
  const winners=[]
  const past=new Set(entries.flatMap(([,r])=>Object.keys(r.competitions||{})))
  for(const key of [...past].sort().reverse()){
    if(Object.values(periods).includes(key))continue
    const first=board(r=>r.competitions?.[key])[0]
    if(!first)continue
    if(key.startsWith('Month ')&&first.record&&!first.record.badges.includes('Top Boilermaker'))
      first.record.badges.push('Top Boilermaker')
    winners.push({period:key,traderId:first.traderId,score:first.score})
  }
  return {
    reputation:results[u]||null,minimumMarkets,record:records[u],boards,periods,winners:winners.slice(0,24),
    rank:ranked.findIndex(r=>r.me)+1||null,
    leaderboard:ranked.slice(0,10)
  }
}
