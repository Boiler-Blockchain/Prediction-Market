// Single-host beta. Do not trust client-supplied forwarding headers for identity.
const buckets=new Map()
export function allow(key,limit,now=Date.now()){
  let bucket=buckets.get(key)
  if(!bucket||bucket.until<=now){
    if(buckets.size>=4096){
      for(const [id,item] of buckets)if(item.until<=now)buckets.delete(id)
      if(buckets.size>=4096)return false
    }
    bucket={count:0,until:now+60000}
    buckets.set(key,bucket)
  }
  return ++bucket.count<=limit
}
export function limited(){
  return Response.json({error:'Too many requests. Wait a minute and retry.'},
    {status:429,headers:{'Retry-After':'60','Cache-Control':'no-store'}})
}
export class TooLarge extends Error {}
export async function readBody(request,maxBytes){
  if(Number(request.headers.get('content-length'))>maxBytes)throw new TooLarge()
  const reader=request.body?.getReader()
  if(!reader)throw new SyntaxError()
  const decoder=new TextDecoder()
  let text='',size=0
  try{
    for(;;){
      const {value,done}=await reader.read()
      if(done)break
      size+=value.byteLength
      if(size>maxBytes){
        void reader.cancel().catch(()=>{})
        throw new TooLarge()
      }
      text+=decoder.decode(value,{stream:true})
    }
    return text+decoder.decode()
  }finally{reader.releaseLock()}
}
