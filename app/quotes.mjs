import { coins,contract } from './crypto.mjs'

const products=coins.map(c=>c+'-USD')
const prices={}
let socket,lastMessage=0,reconnectAt=0,nextPoll=0

function update(product,trade){
  if(!products.includes(product))return
  const asset=product.split('-')[0]
  const time=Date.parse(trade.time),price=Number(trade.price)
  if(!Number.isFinite(time)||time>Date.now()+5000||time<(prices[asset]?.time||0))return
  if(Number.isFinite(price)&&price>0)prices[asset]={price,time}
}

async function snapshot(product){
  try{
    const response=await fetch('https://api.exchange.coinbase.com/products/'+product+'/ticker',
      {cache:'no-store',redirect:'error',signal:AbortSignal.timeout(3000)})
    if(response.ok)update(product,await response.json())
  }catch{/* The UI ages out stale prices independently of trading. */}
}

// One feed per server process. On a quiet or disconnected stream use REST.
let inFlight
export async function requestQuotes(){
  if(process.env.VERCEL!=='1')return quotes()
  if(Date.now()>=nextPoll&&!inFlight){
    nextPoll=Date.now()+5000
    inFlight=Promise.all(products.map(snapshot)).finally(()=>{inFlight=undefined})
  }
  await inFlight
  return {...prices}
}

export function quotes(){
  if(process.env.VERCEL==='1')return {...prices}
  const now=Date.now()
  if(socket&&now-lastMessage>20000){
    try{socket.close()}catch{/* REST still works when the socket fails. */}
    socket=undefined
  }
  if(!socket&&now>=reconnectAt&&typeof WebSocket!=='undefined'){
    reconnectAt=now+15000
    lastMessage=now
    try{connectFeed()}catch{socket=undefined}
  }
  if(now>=nextPoll){
    nextPoll=now+5000
    for(const product of products){
      if(now-(prices[product.split('-')[0]]?.time||0)>5000)void snapshot(product)
    }
  }
  return {...prices}
}

function connectFeed(){
    const ws=socket=new WebSocket('wss://ws-feed.exchange.coinbase.com')
    ws.onopen=()=>{
      if(socket!==ws)return
      try{ws.send(JSON.stringify({type:'subscribe',product_ids:products,channels:['ticker']}))}
      catch{socket=undefined;try{ws.close()}catch{/* reconnect on the next tick */}}
    }
    ws.onmessage=event=>{
      try{
        const trade=JSON.parse(event.data)
        if(trade.type==='ticker'&&socket===ws){
          lastMessage=Date.now()
          update(trade.product_id,trade)
        }
      }catch{/* Ignore malformed messages. */}
    }
    ws.onerror=ws.onclose=()=>{if(socket===ws)socket=undefined}
}

// UTC boundaries, with weeks ending at Monday 00:00. Never backfill expired events.
export function scheduled(markets,u,feed,now=Date.now()){
  const hour=3600000,day=24*hour
  const rows=[]
  for(const [series,period,offset] of [['Hourly',hour,0],['Daily',day,0],['Weekly',7*day,4*day]]){
    const closesAt=(Math.floor((now-offset)/period)+1)*period+offset
    if(closesAt-now<60000)continue
    for(const asset of coins){
      const quote=feed[asset]
      if(!quote||now-quote.time>15000||quote.time>now+5000)continue
      if(markets.some(m=>m.asset===asset&&m.series===series&&m.closesAt===closesAt))continue
      // Keep coincident hourly, daily and weekly books distinct.
      let strike=Math.round(quote.price)
      const used=new Set([...markets,...rows].filter(m=>!m.archived&&m.asset===asset&&m.closesAt===closesAt).map(m=>m.strike))
      while(used.has(strike))strike++
      if(!Number.isSafeInteger(strike)||strike<1)continue
      rows.push({op:'create',m:markets.length+rows.length+1,u,time:now,series,
        reference:quote,...contract(asset,strike,closesAt)})
    }
  }
  return rows
}
