import { allow, limited, readBody, TooLarge } from '@/lib/limits.mjs'
import { NextResponse } from 'next/server'
import { createSession, hasTrustedOrigin, sessionCookieOptions, verifySiweLogin } from '@/lib/auth/server'

export const runtime = 'nodejs'

export async function POST(request: Request) {
  if (!hasTrustedOrigin(request)) return NextResponse.json({ error: 'Request origin is not allowed.' }, { status: 403 })
  if (request.headers.get('content-type') !== 'application/json') return NextResponse.json({error:'Expected JSON.'},{status:415})
  if (!allow('verify',100)) return limited()
  try {
    const body = (JSON.parse(await readBody(request,12000))) as { message?: unknown; signature?: unknown }
    if (typeof body.message !== 'string' || typeof body.signature !== 'string') {
      return NextResponse.json({ error: 'A sign-in message and signature are required.' }, { status: 400 })
    }
    const address = await verifySiweLogin(body.message, body.signature)
    const session = await createSession(address)
    const response = NextResponse.json({ address, expiresAt: session.expiresAt }, { headers: { 'Cache-Control': 'no-store' } })
    const cookie = sessionCookieOptions()
    response.cookies.set(cookie.name, session.id, cookie)
    return response
  } catch (error) {
    if (error instanceof TooLarge) return NextResponse.json({error:'Request too large.'},{status:413})
    if (error instanceof SyntaxError) return NextResponse.json({error:'Invalid request.'},{status:400})
    return NextResponse.json({error:'Sign-in failed. Request a fresh message and try again.'},{status:401})
  }
}
