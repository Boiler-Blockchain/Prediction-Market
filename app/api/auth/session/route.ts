import { NextResponse } from 'next/server'
import { getSession, supabaseRequest } from '@/lib/auth/server'

export const runtime = 'nodejs'

export async function GET() {
  const session = await getSession()
  const links = session ? await supabaseRequest<unknown[]>(
    'bm_wallet_links?select=primary_id&primary_id=eq.' + session.userId + '&limit=1'
  ).catch(() => null) : null
  return NextResponse.json({ session: session && {...session, linked: links ? links.length > 0 : null} }, { headers: { 'Cache-Control': 'no-store' } })
}
