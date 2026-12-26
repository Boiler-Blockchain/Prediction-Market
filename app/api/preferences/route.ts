import { allow, limited, readBody, TooLarge } from '@/lib/limits.mjs'
import { getSession, hasTrustedOrigin, supabaseRequest } from '@/lib/auth/server'
import { preferenceArgs, preferences } from '../../activity.mjs'

export async function POST(request: Request) {
  const fail = (status: number) => Response.json({error:'Could not update preferences.'},{status})
  if (!hasTrustedOrigin(request) || request.headers.get('content-type') !== 'application/json') return fail(403)
  try {
    const session = await getSession()
    if (!session) return fail(401)
    if (!allow('prefs:'+session.userId,60)) return limited()
    const body = await readBody(request,256)
    if (body.length > 256) return fail(413)
    const args = preferenceArgs(session.userId, JSON.parse(body))
    if (!args) return fail(400)
    return Response.json(await preferences(supabaseRequest,args), {headers:{'Cache-Control':'private, no-store'}})
  } catch (err) {
    return fail(err instanceof TooLarge ? 413 : err instanceof SyntaxError ? 400 : 503)
  }
}
