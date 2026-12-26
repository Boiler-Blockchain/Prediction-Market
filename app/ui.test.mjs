import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {replay} from './exchange.mjs'
import {portfolioHistory} from './portfolio.mjs'
import {inbox} from './activity.mjs'
import {ranking} from './scores.mjs'

test('market surfaces, charts and coin marks use flat colors',()=>{
  for(const name of ['style.css','globals.css','admin/dashboard.css','ui.js','index.html']){
    const source=readFileSync(new URL(name,import.meta.url),'utf8')
    assert.doesNotMatch(source,/gradient|url\(#(?:wash|sol-spectrum)\)/i,name)
  }
})

test('shared UI shows one public trade, a private alert, history and safe profile text',async()=>{
  const book=replay([{op:'create',u:3,asset:'BTC',m:1,title:'BTC',strike:20,closesAt:Date.now()+60000,time:100},
    {op:'order',u:3,m:1,buy:true,yes:true,q:10,p:60,time:101},
    {op:'order',u:4,m:1,buy:true,yes:false,q:10,p:40,time:102}])
  const v=book.view(3)
  assert.equal(v.markets[0].participants,2)
  assert.equal(book.view(5).fills.length,0)
  const data={...v,shared:true,trader:1,prefs:{scores:[],watched:[],seen:0},alerts:inbox(v),history:portfolioHistory(v),
    ...ranking({3:{avg_edge_ticks:2,score:72,win_rate:.8,opponents:2,resolved_markets:15}},3,book),profiles:{1:{avatar:1,username:'Ayaan',bio:'<b>sample</b>'}}}
  const els={}
  const el=id=>els[id]??={value:'',innerHTML:'',classList:{toggle(){}},setAttribute(){},getAttribute(){},replaceChildren(){},showModal(){},insertAdjacentHTML(_,html){this.innerHTML+=html}}
  const ctx=vm.createContext({console,URL,AbortController,fetch:async()=>({ok:true,json:async()=>data}),setTimeout,clearTimeout,setInterval(){},
    document:{getElementById:el,addEventListener(){},querySelectorAll:()=>[]},location:{pathname:'/trade'}})
  vm.runInContext(readFileSync(new URL('./ui.js',import.meta.url),'utf8'),ctx)
  await new Promise(r=>setImmediate(r))
  assert.equal(vm.runInContext('online',ctx),true)
  assert.match(el('rail').innerHTML,/Latest trades/)
  assert.match(el('alertRows').innerHTML,/Bought 10 YES/)
  assert.equal(el('unread').textContent,1)
  const bars=vm.runInContext('barsFor([{time:1,p:40,q:2},{time:2,p:60,q:1},{time:3,p:35,q:3},{time:4,p:50,q:4},{time:120000,p:10,q:1}],60000)',ctx)
  assert.equal(bars.length,2)
  assert.deepEqual({...bars[0]},{time:0,open:40,high:60,low:35,p:50,volume:10})
  assert.equal(bars[1].time,120000)
  vm.runInContext("browsing=false;chartMode='Candles';render()",ctx)
  assert.match(el('detail').innerHTML,/YES trade candles/)
  assert.match(vm.runInContext('graph([])',ctx),/No trades yet/)
  const estimate=vm.runInContext('execution',ctx)
  const levels={bids:[[60,5],[55,10]],asks:[[65,3],[68,4],[75,20]]}
  assert.deepEqual({...estimate(levels,true,true,68,10)},{filled:7,total:467})
  assert.deepEqual({...estimate(levels,true,false,45,7)},{filled:7,total:290})
  assert.deepEqual({...estimate(levels,false,true,59,10)},{filled:5,total:300})
  assert.deepEqual({...estimate(levels,false,false,32,6)},{filled:6,total:201})
  assert.equal(estimate(levels,true,true,64,10).filled,0)
  assert.doesNotMatch(vm.runInContext("evidence({source:'https://example.org/'},'link')",ctx),/href/)
  vm.runInContext("browsing=true;category='Resolutions';Object.assign(state.markets[0],{result:false,close:19,source:'https://api.exchange.coinbase.com/products/BTC-USD/candles'});render()",ctx)
  assert.match(el('list').innerHTML,/19.00/)
  assert.match(el('list').innerHTML,/NO/)
  assert.match(el('list').innerHTML,/api.exchange.coinbase.com/)
  vm.runInContext('tab=true;section=4;render()',ctx)
  assert.match(el('historyRows').innerHTML,/10 YES/)
  vm.runInContext("tab='reputation';render();showTrader(0)",ctx)
  assert.match(el('profileContent').innerHTML,/&lt;b&gt;sample/)
  assert.match(el('account').innerHTML,/Founding Trader/)
  assert.equal(el('profileTitle').textContent,undefined)
  const empty=vm.runInContext("orderDepth({asset:'BTC',asks:[],bids:[]})",ctx)
  assert.match(empty,/No sells.*No buys/)
  assert.doesNotMatch(empty,/data-level|emptyBook|<svg|<p>|<button/)
  assert.match(vm.runInContext("orderDepth({asset:'BTC',result:false,asks:[],bids:[]})",ctx),/Trading closed/)
  assert.match(vm.runInContext("orderDepth({asset:'BTC',asks:[],bids:[[55,2]]})",ctx),/No offers to sell YES/)
  const card=vm.runInContext("resolvedCard({count:1,wins:0,flat:0,losses:1,net:-600,lossAmount:-600,worst:{m:1,pnl:-600}},m=>'contract '+m)",ctx)
  assert.match(card,/0.0% profitable/)
  assert.match(card,/-\$6.00 net/)
  assert.match(card,/contract 1/)
  assert.doesNotMatch(card,/NaN|Infinity/)
})

test('order review keeps ticket terms, blocks stale submission and reports actual execution prices',()=>{
  const elements={},calls=[]
  const el=id=>elements[id]??={value:'',setAttribute(){},showModal(){this.open=true},close(){this.open=false}}
  const ctx=vm.createContext({console,URL,AbortController,setTimeout:()=>0,setInterval(){},
    document:{getElementById:el,addEventListener(){},querySelectorAll:()=>[]},location:{pathname:'/trade'},
    fetch:async(path,init)=>{if(init.method==='POST')calls.push(init);return new Promise(()=>{})}})
  const run=code=>vm.runInContext(code,ctx)
  run(readFileSync(new URL('./ui.js',import.meta.url),'utf8'))
  run("online=true;browsing=false;state={version:4,mine:[],markets:[{asset:'ETH',m:1,title:'ETH',asks:[[55,2]],bids:[],closesAt:Date.now()+60000}]}")
  el('price').value='60'
  el('qty').value='5'
  el('tif').value='gtc'
  el('trade').onsubmit({preventDefault(){}})
  assert.equal(el('orderReview').open,true)
  assert.match(el('reviewDetails').innerHTML,/2 of 5/)
  assert.match(el('reviewDetails').innerHTML,/Would stay open/)
  assert.match(el('reviewDetails').innerHTML,/\$1.10/)
  run('state.version++')
  el('reviewForm').onsubmit({preventDefault(){}})
  assert.equal(el('sendOrder').disabled,true)
  assert.equal(calls.length,0)
  assert.equal(el('price').value,'60')
  const receipt=run('orderReceipt(reviewed.order,{version:5,fills:[{order:3,m:1,q:5,price:40},{order:5,m:1,q:2,price:55}],mine:[{id:5,left:3}]})')
  assert.match(receipt,/2 of 5 filled/)
  assert.match(receipt,/\$1.10 spent/)
  assert.match(receipt,/3 open at 60/)
  assert.match(run('orderReceipt(reviewed.order,{version:5,fills:[],mine:[]})'),/5 expired/)
})

test('discussion safely renders reportable comments and reports without posting a draft',async()=>{
  const elements={},posted=[]
  const el=id=>elements[id]??={value:''}
  const comments=[{reportId:null,name:'Mine',avatar:1,message:'My comment',posted:1},
    {reportId:7,name:'Other',avatar:2,message:'<b>Hello</b>',posted:2}]
  const ctx=vm.createContext({console,URL,AbortController,AbortSignal,setTimeout:()=>0,setInterval(){},
    document:{getElementById:el,addEventListener(){},querySelectorAll:()=>[]},location:{pathname:'/trade'},
    fetch:async(path,init)=>{
      if(path==='/api')return new Promise(()=>{})
      if(init.method==='POST')posted.push(JSON.parse(init.body))
      return Response.json({comments})
    }})
  const run=code=>vm.runInContext(code,ctx)
  run(readFileSync(new URL('./ui.js',import.meta.url),'utf8'))
  await run('state={shared:true,trader:3};browsing=false;discussionMarket=1;loadDiscussion()')
  assert.equal(el('comments').innerHTML.match(/data-report=/g).length,1)
  assert.match(el('comments').innerHTML,/&lt;b&gt;Hello/)
  el('commentText').value='unsent'
  await run("submitCommunity({action:'report',commentId:7},$('report'))")
  assert.deepEqual(posted,[{trader:3,market:1,action:'report',commentId:7}])
  assert.equal(el('report').textContent,'Reported')
  assert.equal(el('commentText').value,'unsent')
})

test('welcome waits for profile data and respects skip per trader',async()=>{
  const saved=new Map()
  const elements={}
  let prompts=0
  const el=id=>elements[id]??={elements:{avatar:{value:'0'}},focus(){},showModal(){prompts++},close(){}}
  const ctx=vm.createContext({console,URL,AbortController,fetch:()=>new Promise(()=>{}),setTimeout:()=>0,setInterval(){},
    document:{getElementById:el,addEventListener(){},querySelectorAll:()=>[]},location:{pathname:'/trade'},
    localStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)}})
  const run=code=>vm.runInContext(code,ctx)
  run(readFileSync(new URL('./ui.js',import.meta.url),'utf8'))
  run('state={shared:true,trader:7};welcomeTrader()')
  assert.equal(prompts,0)
  run('state.profiles={};welcomeTrader()')
  assert.equal(el('discardProfile').textContent,'Skip for now')
  el('discardProfile').onclick()
  run('checkedWelcome=false;welcomeTrader()')
  assert.equal(prompts,1)
  run('checkedWelcome=false;state.trader=8;welcomeTrader()')
  assert.equal(prompts,2)
  run('editProfile()')
  assert.equal(el('discardProfile').textContent,'Cancel')
})



