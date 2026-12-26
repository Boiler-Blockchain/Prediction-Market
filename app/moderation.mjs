import {pathToFileURL} from 'node:url'

export async function moderate(args,storage){
  const [action='queue',id]=args
  if(action==='queue'&&args.length<=1){
    const reports=await storage('bm_reports?select=comment_id,posted,market_comments(market,user_id,message)&reviewed=is.null&order=posted.asc&limit=200')
    const queue=new Map()
    for(const {comment_id,posted,market_comments:c} of reports){
      if(!queue.has(comment_id))queue.set(comment_id,{
        id:comment_id,market:c.market,trader:c.user_id,firstReport:posted,reports:0,
        message:c.message.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,' ')
      })
      queue.get(comment_id).reports++
    }
    return [...queue.values()]
  }
  if(action==='history'&&args.length===1)return storage('bm_moderation?select=comment_id,decision,recorded&order=id.desc&limit=50')
  if(args.length!==2||!['hide','restore','dismiss'].includes(action)||!/^\d+$/.test(id)||!Number.isSafeInteger(+id)||+id<1)
    throw Error('Use queue, history, hide ID, restore ID or dismiss ID.')
  const ok=await storage('rpc/bm_review',{method:'POST',body:JSON.stringify({target_id:+id,choice:action})})
  if(ok!==true)throw Error('No matching comment.')
  return [{commentId:+id,decision:action}]
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const {SUPABASE_URL:url,SUPABASE_SECRET_KEY:key}=process.env
  if(!key||!url||new URL(url).protocol!=='https:')throw Error('Missing database settings.')
  async function storage(path,options={}){
    const headers={apikey:key,'Content-Type':'application/json'}
    if(key.startsWith('eyJ'))headers.Authorization='Bearer '+key
    const response=await fetch(url.replace(/\/+$/,'')+'/rest/v1/'+path,{
      ...options,headers,redirect:'error',signal:AbortSignal.timeout(10000)
    })
    if(!response.ok)throw Error('Review unavailable. Check migration 009 and database connectivity.')
    return response.json()
  }
  try{
    const rows=await moderate(process.argv.slice(2),storage)
    if(!rows.length)console.log('No entries.')
    else for(const row of rows)console.log(JSON.stringify(row))
  }catch(error){console.error(error.message);process.exitCode=1}
}
