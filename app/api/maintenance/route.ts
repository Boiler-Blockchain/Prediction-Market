import { timingSafeEqual } from 'node:crypto'
import { supabaseRequest } from '@/lib/storage'
import { runMaintenance } from '../../scheduler.mjs'

export const runtime = 'nodejs'
export const maxDuration = 90

export async function POST(request: Request) {
  const key = process.env.BM_SCHEDULE_SECRET
  const supplied = Buffer.from(request.headers.get('authorization') ?? '')
  const expected = Buffer.from('Bearer ' + key)
  if (!key || key.length < 32 || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return new Response(null, { status: 401 })
  }
  try {
    return Response.json({ changes: await runMaintenance(supabaseRequest) })
  } catch {
    return new Response(null, { status: 503 })
  }
}
