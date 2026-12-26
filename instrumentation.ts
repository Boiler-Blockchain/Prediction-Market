export async function register() {
  if (process.env.VERCEL === '1') return
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NEXT_PHASE === 'phase-production-build') return
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) return
  const host = globalThis as typeof globalThis & { bmScheduler?: () => void; bmBackups?: () => void }
  if (host.bmScheduler) return
  const { supabaseRequest } = await import('./src/lib/storage')
  const { startScheduler } = await import('./app/scheduler.mjs')
  const { publishHeartbeat } = await import('./app/health.mjs')
  host.bmScheduler ??= startScheduler(supabaseRequest,publishHeartbeat)
  if (process.env.BM_LOCAL_BACKUPS === '0') return
  const { startBackups } = await import('./app/backup.mjs')
  host.bmBackups ??= startBackups(supabaseRequest)
}
