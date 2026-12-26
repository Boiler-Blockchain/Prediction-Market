export function interaction(uid,data){
  if(!data||data.trader!==uid||!Number.isInteger(data.market)||data.market<1||data.market>2147483647)return null
  const args={uid,contract:data.market,action:data.action,content:null,threshold:null,direction:null}
  if(data.action==='report'&&Number.isSafeInteger(data.commentId)&&data.commentId>0)
    return {uid,contract:data.market,action:'report',target_id:data.commentId}
  if(data.action==='comment'){
    const text=typeof data.message==='string'?data.message.normalize('NFKC').replace(/[\u200b\u2060\ufeff]/gu,'').trim():''
    if(!text||text.length>400||/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(text.replace(/[\r\n\t]/g,''))||!/[\p{L}\p{N}\p{P}\p{S}]/u.test(text))return null
    return {...args,content:text}
  }
  if(data.action==='clear')return args
  if(data.action==='alert'&&Number.isInteger(data.target)&&data.target>=1&&data.target<=99&&typeof data.above==='boolean')
    return {...args,threshold:data.target,direction:data.above}
  return null
}

export function priceSignals(markets,rows){
  const triggers=[],rules={}
  for(const row of rows){
    const market=markets[row.market-1]
    if(!market||market.archived)continue
    const hit=market.trades.find(t=>t.n>row.after_event&&(row.above?t.p>=row.target:t.p<=row.target))
    if(hit)triggers.push({m:market.m,time:hit.time,text:'Price alert · YES traded at '+hit.p+'¢ ('+(row.above?'≥ ':'≤ ')+row.target+'¢)'})
    if(hit||(!market.pending&&market.result===undefined))rules[market.m]={target:row.target,above:row.above,hit:!!hit}
  }
  return {rules,triggers}
}
