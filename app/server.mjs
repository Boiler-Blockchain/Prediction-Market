import {portfolioHistory} from './portfolio.mjs'
import { quotes,scheduled } from './quotes.mjs'
import { nextSettlement,settlementStatus } from './crypto.mjs'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { replay,command,check } from './exchange.mjs'
import { scores,ranking } from './scores.mjs'

let base
function openApp(){
  console.log('BoilerMarket  http://'+base)
  process.send?.('http://'+base)
  if(process.argv.includes('--open') && process.platform==='win32'){
    spawn('explorer.exe',['http://'+base],{windowsHide:true}).on('error',console.error)
  }
}

// Claim the listener before loading the journal. A second launch can reuse
// the original server, when it serves the same exchange version.
const server=createServer()
let port=4174
server.on('error',async error=>{
  if(error.code!=='EADDRINUSE'){
    console.error(error.message)
    process.exitCode=1
    return
  }
  try{
    const response=await fetch('http://'+base+'/',{
      signal:AbortSignal.timeout(2500),redirect:'error'
    })
    if(response.ok && response.headers.get('x-boilermarket')==='crypto-v3'){
      console.log('BoilerMarket is already running.')
      return openApp()
    }
  }catch{}
  if(port>=4183){
    console.error('No available port in the range 4173-4183.')
    process.exitCode=1
    return
  }
  console.log('Port '+port+' is busy. Trying '+(++port)+'.')
  listen()
})
function listen(){
  base='127.0.0.1:'+port
  server.listen(port,'127.0.0.1')
}
server.once('listening',start)
listen()

function start(){
const db=new DatabaseSync(process.argv.includes('--memory')?':memory:':fileURLToPath(new URL('./crypto.sqlite',import.meta.url)))
db.exec('CREATE TABLE IF NOT EXISTS users(token TEXT UNIQUE); CREATE TABLE IF NOT EXISTS journal(body TEXT, request TEXT UNIQUE)')
const append=db.prepare('INSERT INTO journal(rowid,body,request) VALUES(?,?,?)')
const rows=db.prepare('SELECT body FROM journal ORDER BY rowid').all().map(r=>JSON.parse(r.body))
let exchange=replay(rows)
function refresh(){
  const extra=db.prepare('SELECT body FROM journal WHERE rowid>? ORDER BY rowid').all(rows.length)
  if(extra.length){
    const more=extra.map(r=>JSON.parse(r.body))
    exchange=replay(rows.concat(more))
    rows.push(...more)
  }
}
let settling=false
async function settle(){
  if(settling)return
  settling=true
  try{
    refresh()
    const feed=quotes()
    const row=await nextSettlement(exchange.view(0).markets,0)
    refresh()
    const batch=scheduled(exchange.view(0).markets,0,feed)
    if(batch.length){
      const next=replay(rows.concat(batch))
      db.exec('BEGIN IMMEDIATE')
      try{
        batch.forEach((c,i)=>append.run(rows.length+i+1,JSON.stringify(c),[c.series,c.asset,c.closesAt].join(':')))
        db.exec('COMMIT')
      }catch(error){db.exec('ROLLBACK');throw error}
      rows.push(...batch)
      exchange=next
    }
    if(!row||exchange.view(0).markets[row.m-1].result!==undefined)return
    const next=replay([...rows,row])
    append.run(rows.length+1,JSON.stringify(row),'coinbase:'+row.m)
    rows.push(row)
    exchange=next
  }catch(error){console.error('Settlement pending',error.message)}
  finally{settling=false}
}
setInterval(settle,5000).unref()
void settle()
let scoredVersion=-1, scoreJob
function reputationFor(book){
  if(scoredVersion!==book.version){
    scoredVersion=book.version
    scoreJob=scores(book,rows.at(-1)?.time??Date.now()).catch(error=>{
      console.error('Scoring failed',error.message)
      if(scoredVersion===book.version)scoredVersion=-1
      return null
    })
  }
  return scoreJob
}
const assets=new Map([['/',['index.html','text/html']],['/style.css',['style.css','text/css']],['/ui.js',['ui.js','text/javascript']]])
server.on('request',async(req,res)=>{
  res.setHeader('X-BoilerMarket','crypto-v3')
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
  res.setHeader('Content-Type','application/json')
  try{
    check(req.headers.host===base,'Use http://'+base)
    if(assets.has(req.url)){
      const [name,type]=assets.get(req.url)
      res.setHeader('Content-Type',type+'; charset=utf-8')
      return res.end(readFileSync(new URL(name,import.meta.url)))
    }
    check(req.url==='/api' && ['GET','POST'].includes(req.method),'Unknown route.')
    const token=req.headers.cookie?.match(/(?:^|; *)bm=([\w-]+)/)?.[1]
    let u=db.prepare('SELECT rowid+2 AS id FROM users WHERE token=?').get(token||'')?.id
    if(!u){
      check(req.method==='GET','Session expired. Reload the page.')
      const secret=randomUUID()
      u=db.prepare('INSERT INTO users VALUES(?)').run(secret).lastInsertRowid+2
      res.setHeader('Set-Cookie','bm='+secret+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000')
    }
    let message=''
    if(req.method==='POST'){
      check(req.headers.origin==='http://'+base && req.headers['content-type']==='application/json','Invalid origin.')
      let body=''
      req.setEncoding('utf8')
      for await(const part of req){body+=part;check(body.length<4096,'Request too large.')}
      const data=JSON.parse(body)
      refresh()
      check(data?.version===rows.length,'Market updated. Review and submit again.')
      check(typeof data.request==='string' && data.request.length===36,'Missing request ID.')
      const key=u+':'+data.request
      check(!db.prepare('SELECT 1 FROM journal WHERE request=?').get(key),'Already submitted.')
      const row=command(data,u,exchange.view(u))
      const next=replay([...rows,row])
      append.run(rows.length+1,JSON.stringify(row),key)
      rows.push(row)
      exchange=next
      const order=next.orders[rows.length]
      message=order ? order.filled+' filled · '+order.left+' open'+(order.reason?' · remainder expired':'')
        :({create:'Market created',resolve:'Market settled',cancel:'Order cancelled'})[row.op]
    }else refresh()
    const view=exchange.view(u)
    const results=await reputationFor(exchange)
    res.end(JSON.stringify({...view,history:portfolioHistory(view),quotes:quotes(),settlementStatus:settlementStatus(view.markets),message,...(results?ranking(results,u):{scoringUnavailable:true})}))
  }catch(e){
    res.statusCode=e.status||500
    if(!e.status) console.error(e)
    res.end(JSON.stringify({error:e.status?e.message:'Service error. Refresh to check your orders.'}))
  }
})
console.log('Press Ctrl+C to stop the server.')
openApp()
}
