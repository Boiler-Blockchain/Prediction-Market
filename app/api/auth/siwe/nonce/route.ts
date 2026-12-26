import { allow, limited, readBody, TooLarge } from '@/lib/limits.mjs'
import { NextResponse } from 'next/server'
import { createChallenge, hasTrustedOrigin } from '@/lib/auth/server'

export const runtime = 'nodejs'

export async function POST(request: Request) {
  if (!hasTrustedOrigin(request)) return NextResponse.json({ error: 'Request origin is not allowed.' }, { status: 403 })
  if (request.headers.get('content-type') !== 'application/json') return NextResponse.json({error:'Expected JSON.'},{status:415})
  if (!allow('nonce',100)) return limited()
  try {
    const body = (JSON.parse(await readBody(request,2048))) as { address?: unknown; chainId?: unknown }
    if (typeof body.address !== 'string' || typeof body.chainId !== 'number') {
      return NextResponse.json({ error: 'A wallet address and chain ID are required.' }, { status: 400 })
    }
    const challenge = await createChallenge(body.address, body.chainId)
    return NextResponse.json(challenge, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof TooLarge) return NextResponse.json({error:'Request too large.'},{status:413})
    if (error instanceof SyntaxError) return NextResponse.json({error:'Invalid request.'},{status:400})
    return NextResponse.json({error:'Check the wallet address and Sepolia network, then retry.'},{status:400})
  }
}
