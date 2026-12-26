import {getSession,hasTrustedOrigin,supabaseRequest} from '@/lib/auth/server'
import {allow,limited,readBody,TooLarge} from '@/lib/limits.mjs'
import {interaction} from '../../interactions.mjs'
import {readProfiles} from '../../profiles.mjs'

type CommentRow = {id:number,user_id:number,message:string,posted:string}
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}})

export async function GET(request:Request){
  const market=Number(new URL(request.url).searchParams.get('market'))
  if(!Number.isInteger(market)||market<1||market>2147483647)return reply({},400)
  try{
    const session=await getSession()
    if(!session)return reply({},401)
    if(!allow('discussion:'+session.userId,60))return limited()
    const rows=await supabaseRequest<CommentRow[]>('market_comments?select=id,user_id,message,posted&hidden=eq.false&market=eq.'+market+'&order=id.desc&limit=40')
    const profiles=rows.length?await readProfiles(supabaseRequest,session.userId,rows.map(r=>({traderId:r.user_id}))):{}
    return reply({comments:rows.map(({id,user_id,message,posted})=>({
      reportId:user_id===session.userId?null:id,
      message,posted,name:profiles[user_id]?.username?'@'+profiles[user_id].username:'Trader '+user_id,
      avatar:profiles[user_id]?.avatar??user_id%8
    }))})
  }catch{return reply({},503)}
}

export async function POST(request:Request){
  if(!hasTrustedOrigin(request)||request.headers.get('content-type')!=='application/json')return reply({},403)
  try{
    const session=await getSession()
    if(!session)return reply({},401)
    if(!allow('community:'+session.userId,30))return limited()
    const args=interaction(session.userId,JSON.parse(await readBody(request,2048)))
    if(!args)return reply({},400)
    if(args.action==='report'){
      if(!allow('reports:'+session.userId,5))return limited()
      const {uid,contract,target_id}=args
      const result=await supabaseRequest<string>('rpc/bm_report',{method:'POST',body:JSON.stringify({uid,contract,target_id})})
      if(result==='limited')return reply({error:'Report limit reached. Try again in an hour.'},429)
      return result==='ok'||result==='duplicate'?reply({ok:true}):reply({},409)
    }
    if(args.action==='comment'&&!allow('comments:'+session.userId,6))return limited()
    const ok=await supabaseRequest('rpc/bm_interact',{method:'POST',body:JSON.stringify(args)})
    return ok===true?reply({ok:true}):reply({},409)
  }catch(e){
    if(e instanceof Error && 'storageStatus' in e && e.storageStatus===403)return reply({error:'Posting is restricted.'},403)
    if(e instanceof Error && 'storageStatus' in e && e.storageStatus===429)
      return reply({error:'Please wait before posting. Repeated comments are blocked for five minutes.'},429)
    return reply({},e instanceof TooLarge?413:e instanceof SyntaxError?400:503)
  }
}
