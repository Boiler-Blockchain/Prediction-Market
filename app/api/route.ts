import {priceSignals} from '../interactions.mjs'
import { allow, limited, readBody, TooLarge } from '@/lib/limits.mjs'
import { getSession, hasTrustedOrigin, supabaseRequest } from '@/lib/auth/server'
import { sharedRequest } from '../shared.mjs'
import { readProfiles } from '../profiles.mjs'
import { preferences, preferenceArgs, inbox } from '../activity.mjs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function handle(request: Request) {
  const reply = (body: unknown, status = 200) => Response.json(body, {
    status, headers: { 'Cache-Control': 'private, no-store' }
  })
  try {
    const write = request.method === 'POST'
    if (write && (!hasTrustedOrigin(request) || request.headers.get('content-type') !== 'application/json')) {
      return reply({ error: 'Invalid origin or content type.' }, 403)
    }
    const session = await getSession()
    if (!session) return reply({ error: 'Please sign in again.' }, 401)
    if (!write && !allow('read:'+session.userId,120)) return limited()
    let data
    if (write) {
      if (!allow('trade:'+session.userId,60)) return limited()
      const body = await readBody(request,4096)
      if (body.length > 4096) return reply({ error: 'Request too large.' }, 413)
      data = JSON.parse(body)
      if (!data || data.trader !== session.userId) return reply({error:'Session changed.'},401)
      if (data.op === 'create' && !allow('create:'+session.userId,3)) return limited()
      if (data.op === 'create' && process.env.BM_PAUSE_CREATION === '1')
        return reply({error:'Custom market creation is paused.'},403)
      if (data.op === 'order' && process.env.BM_PAUSE_ORDERS === '1')
        return reply({error:'New orders are paused. You can still cancel open orders.'},403)
    }
    const view = await sharedRequest(supabaseRequest, session.userId, data, request.signal)
    if (write) return reply(view)
    const [profiles, prefs, rules] = await Promise.all([
      readProfiles(supabaseRequest,session.userId,[...view.leaderboard,...Object.values(view.boards).flat(),...view.winners]).catch(()=>undefined),
      preferences(supabaseRequest,preferenceArgs(session.userId)).catch(()=>undefined),
      supabaseRequest('price_alerts?select=market,above,target,after_event&user_id=eq.'+session.userId,
        {signal:AbortSignal.timeout(1800)}).catch(()=>undefined)
    ])
    const signals=rules?priceSignals(view.markets,rules):undefined
    const alerts=[...inbox(view,prefs?.scores),...(signals?.triggers??[])].sort((a,b)=>b.time-a.time).slice(0,100)
    return reply({...view, profiles, prefs, rules:signals?.rules, alerts})
  } catch (error) {
    if(error instanceof Error && 'storageStatus' in error){
      if(error.storageStatus===423)return reply({error:'New orders are paused. Open orders can still be cancelled.'},403)
      if(error.storageStatus===403)return reply({error:'Trading is restricted. Open orders can still be cancelled.'},403)
    }
    if (error instanceof TooLarge) return reply({error:'Request too large.'},413)
    if (error instanceof SyntaxError) return reply({error:'Invalid request.'},400)
    if (error instanceof Error && 'status' in error && error.status === 400) {
      return reply({error:error.message},400)
    }
    console.error('Exchange unavailable',error instanceof Error ? error.name : 'unknown')
    return reply({error:'Exchange unavailable.'},503)
  }
}
export { handle as GET, handle as POST }
