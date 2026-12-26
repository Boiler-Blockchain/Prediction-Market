import {portfolioHistory} from './portfolio.mjs'
import { quotes,requestQuotes,scheduled } from './quotes.mjs'
import { nextSettlement,settlementStatus } from './crypto.mjs'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { binary,check,command,encode,ledger } from './exchange.mjs'
import { ranking,scores } from './scores.mjs'
import { concentratedTrading } from './operations.mjs'
import { setTimeout as wait } from 'node:timers/promises'
import { exchangeHealth } from './health.mjs'

// A single writer per process. The SQL commit checks the sequence across processes.
let tail=Promise.resolve(), worker, book, results, lastTime
let readers
export function sharedRequest(storage,userId,data,signal){
  if(data){
    const deadline=performance.now()+8000
    const fresh=()=>check(!signal?.aborted&&performance.now()<deadline,'Submission expired before commit. Review the latest book and try again.')
    return enqueue(()=>{
      fresh()
      return execute(storage,userId,data,false,fresh)
    })
  }
  if(!Number.isSafeInteger(userId)||userId<=0||!Number.isSafeInteger(userId+2))
    return Promise.reject(Object.assign(Error('Invalid session.'),{status:400}))
  // Group contiguous reads only. A writer or maintenance tick closes the batch.
  if(!readers||readers.storage!==storage||readers.ids.length>=128){
    const batch={storage,ids:[],ready:wait(5)}
    batch.task=enqueue(async()=>{
      await batch.ready
      if(readers===batch)readers=undefined
      const first=await execute(storage,batch.ids[0])
      return batch.ids.map((id,i)=>i===0?first:privateView(id,first.quotes,first.settlementStatus,''))
    })
    readers=batch
  }
  const index=readers.ids.push(userId)-1
  return readers.task.then(views=>views[index])
}

export function maintainExchange(storage,actor,observe){
  return enqueue(async()=>{
    const result=await execute(storage,actor,undefined,true)
    observe?.(exchangeHealth(book.view(actor+2).markets,quotes()))
    return result
  })
}

export function stopExchange(){
  return enqueue(reset)
}

// Read the same serialized snapshot used by trading, without returning the ledger.
export function adminMarkets(storage,userId){
  return enqueue(async()=>{
    const {markets}=await execute(storage,userId)
    const live=markets.filter(m=>!m.archived&&m.asset)
    return {
      volume:live.reduce((sum,m)=>sum+m.volume,0),
      matches:live.reduce((sum,m)=>sum+m.trades.length,0),
      review:concentratedTrading(book),
      markets:live.filter(m=>m.result===undefined).map(m=>({
        id:m.m,title:m.title,volume:m.volume,participants:m.participants,cutoff:m.closesAt,
        status:!m.pending?'Open':Date.now()>m.closesAt+90000?'Delayed':'Pending'
      })).sort((a,b)=>a.cutoff-b.cutoff)
    }
  })
}

function enqueue(run){
  readers=undefined
  const task=tail.then(()=>run())
  tail=task.catch(()=>{})
  return task
}

function privateView(userId,feed,status,message){
  const u=userId+2
  const view=book.view(u)
  return structuredClone({...view,history:portfolioHistory(view),...ranking(results,u,book),quotes:feed,
    settlementStatus:status,message,shared:true,trader:userId})
}

function reset(){
  worker?.kill()
  worker=undefined
  book=ledger()
  results=null
  lastTime=0
}

async function apply(rows){
  if(!rows.length)return
  if(!worker){
    worker=spawn(binary,[],{windowsHide:true,stdio:['pipe','pipe','inherit']})
    worker.on('error',()=>{})
    worker.stdin.on('error',()=>{})
    worker.lines=createInterface({input:worker.stdout})[Symbol.asyncIterator]()
  }
  const proc=worker
  const offset=book.version
  const events=rows.map(()=>[])
  const timer=setTimeout(()=>proc.kill(),15000)
  try{
    proc.stdin.write(rows.map((row,i)=>encode(row,offset+i)).join('\n')+'\nflush\n')
    while(true){
      const {done,value}=await proc.lines.next()
      if(done)throw Error('Matching engine stopped')
      if(value==='done')break
      const [seq,...event]=value.split(' ')
      events[Number(seq)-offset-1].push(event)
    }
    rows.forEach((row,i)=>{
      book.apply(row,events[i])
      lastTime=Math.max(lastTime,row.time)
    })
    results=null
  }finally{clearTimeout(timer)}
}

async function execute(storage,userId,data,maintenance=false,fresh=()=>{}){
  check(Number.isSafeInteger(userId)&&userId>0&&Number.isSafeInteger(userId+2),'Invalid session.')
  const u=userId+2
  if(!worker||worker.exitCode!==null||worker.signalCode)reset()
  // The append-only journal can only advance while a submission waits.
  if(data&&Number.isSafeInteger(data.version)&&data.version<book.version)
    check(false,'Market updated. Review and submit again.')
  let message=''
  let tentative=false
  try{
    while(true){
      const page=await storage('bm_commands?select=seq,body&seq=gt.'+book.version+'&order=seq.asc&limit=500')
      if(!page.length)break
      if(page.some((r,i)=>r.seq!==book.version+i+1))throw Error('Missing command')
      tentative=true
      await apply(page.map(r=>r.body))
      tentative=false
      // A project may cap pages below our requested 500 rows.
    }
    // Only the server clock can issue automatic commands. Reads never write.
    const feed=await requestQuotes()
    const markets=book.view(u).markets
    const automatic=maintenance && (await nextSettlement(markets,u)??scheduled(markets,u,feed)[0])
    if(maintenance&&!automatic)return null
    if(automatic)data={version:book.version,request:crypto.randomUUID()}
    if(data){
      fresh()
      check(typeof data.request==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(data.request),'Missing request ID.')
      check(data.version===book.version,'Market updated. Review and submit again.')
      const row=automatic||command(data,u,book.view(u))
      row.time=Math.max(row.time,lastTime+1)
      if(row.op==='order')check(row.time<book.view(u).markets[row.m-1].closesAt,'Trading has ended.')
      const start=book.fills.length
      tentative=true
      await apply([row])
      const fills=book.fills.slice(start)
      results=await scores(book,lastTime)
      const changed=new Set(fills.map(f=>f.u))
      if(row.op==='resolve')for(const f of book.fills)if(f.m===row.m)changed.add(f.u)
      const snapshots=[...changed].filter(id=>results[id]).map(id=>{
        const {score,win_rate,avg_edge_ticks,n_closed_lots,performance_score,consistency_score,confidence_score}=results[id]
        return {uid:id-2,score,win_rate,avg_edge_ticks,n_closed_lots,performance_score,consistency_score,confidence_score}
      })
      fresh()
      const ok=await storage('rpc/bm_commit',{method:'POST',body:JSON.stringify({
        expected:data.version,actor:userId,request_id:data.request,cmd:row,executions:fills,snapshots
      })})
      check(ok===true,'Exchange changed. Refresh before resubmitting.')
      tentative=false
      if(maintenance)return row.op
      const order=book.orders[book.version]
      message=order?order.filled+' filled · '+order.left+' open'+(order.reason?' · remainder expired':''):
        ({create:'Market created',resolve:'Market settled',cancel:'Order cancelled'})[row.op]
    }
    results??=await scores(book,lastTime)
    return privateView(userId,feed,settlementStatus(markets),automatic?'':message)
  }catch(error){
    // An uncertain commit or rejected command must never leak tentative state.
    // Validation errors before dispatch leave the committed engine intact.
    if(tentative||error?.status!==400)reset()
    throw error
  }
}
