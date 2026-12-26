import {adminDecision,getSession,hasTrustedOrigin,supabaseRequest as db} from '@/lib/auth/server'
import {allow,limited,readBody,TooLarge} from '@/lib/limits.mjs'
import {decision,isAdministrator} from '../../admin-tools.mjs'
import {adminMarkets} from '../../shared.mjs'
import {moderate} from '../../moderation.mjs'

export const runtime='nodejs'
export const dynamic='force-dynamic'
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}})

async function handle(request:Request){
  try{
    const write=request.method==='POST'
    if(write&&(!hasTrustedOrigin(request)||request.headers.get('content-type')!=='application/json'))return reply({},403)
    const session=await getSession()
    if(!session)return reply({},401)
    if(!allow('admin:'+session.userId,30))return limited()
    if(!await isAdministrator(session,db))return reply({},403)
    const actor=session.userId
    if(write){
      const args=decision(actor,JSON.parse(await readBody(request,2048)))
      if(!args)return reply({error:'Check the target and reason.'},400)
      const result=await adminDecision(args)
      if(result==='forbidden')return reply({},403)
      if(result!=='ok')return reply({error:result==='stale'?'Another admin made a change. Refresh and review again.':'Action unavailable. Check the target and current status.'},409)
      return reply({ok:true})
    }
    const [controls]=await db<{revision:number,paused:boolean}[]>('bm_controls?select=revision,paused')
    const [active,admins,suspended,history,reports,hidden,exchange]=await Promise.all([
      db<number>('rpc/bm_active_count',{method:'POST',body:'{}'}),
      db('bm_admins?select=user_id&order=user_id'),
      db('bm_restrictions?select=user_id,reason,since&order=since.desc'),
      db('bm_admin_log?select=actor,decision,target,reason,recorded&order=revision.desc&limit=30'),
      moderate(['queue'],db),
      db('market_comments?select=id,user_id,message,market&hidden=eq.true&order=id.desc&limit=100'),
      adminMarkets(db,actor)
    ])
    return reply({actor,...controls,active,admins,suspended,history,reports,hidden,...exchange,
      hostPaused:process.env.BM_PAUSE_ORDERS==='1'})
  }catch(e){
    if(e instanceof TooLarge)return reply({},413)
    if(e instanceof SyntaxError)return reply({},400)
    return reply({error:'Could not confirm the latest state. Refresh before retrying.'},503)
  }
}
export {handle as GET,handle as POST}
