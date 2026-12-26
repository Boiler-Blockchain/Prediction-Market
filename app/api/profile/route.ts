import { allow, limited, readBody, TooLarge } from '@/lib/limits.mjs'
import { getSession, hasTrustedOrigin, supabaseRequest } from '@/lib/auth/server'
import { profileInput } from '../../profiles.mjs'

export const runtime = 'nodejs'

export async function POST(request: Request) {
  const fail = (error: string, status: number) => Response.json({ error }, { status })
  if (!hasTrustedOrigin(request) || request.headers.get('content-type') !== 'application/json')
    return fail('Invalid origin or content type.', 403)
  try {
    const session = await getSession()
    if (!session) return fail('Please sign in again.', 401)
    if (!allow('profile:'+session.userId,10)) return limited()
    const body = await readBody(request,2048)
    if (body.length > 2048) return fail('Profile too large.', 413)
    const { profile, error } = profileInput(JSON.parse(body), session.userId)
    if (!profile) return fail(error, 400)
    await supabaseRequest('trader_profiles?on_conflict=user_id', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(profile)
    })
    return Response.json({ ok: true })
  } catch (err) {
    if(err instanceof Error && 'storageStatus' in err && err.storageStatus===403)return fail('Profile changes are restricted.',403)
    if (err instanceof TooLarge) return fail('Request too large.',413)
    if (err instanceof SyntaxError) return fail('Invalid profile.', 400)
    if (err instanceof Error && 'storageStatus' in err && err.storageStatus === 409)
      return fail('That username is taken. Try another.', 409)
    return fail('Could not save your profile. Please retry.', 503)
  }
}
