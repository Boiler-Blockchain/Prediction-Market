import 'server-only'

function supabaseConfig() {
  const url = process.env.SUPABASE_URL
  const secretKey = process.env.SUPABASE_SECRET_KEY
  if (!url || !secretKey) throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY are required for wallet authentication.')
  const endpoint = new URL(url)
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
      endpoint.pathname !== '/' || endpoint.search || endpoint.hash) {
    throw new Error('SUPABASE_URL must be an HTTPS origin.')
  }
  return { url: endpoint.origin, secretKey }
}

export async function supabaseRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { url, secretKey } = supabaseConfig()
  const headers = new Headers(init.headers)
  headers.set('apikey', secretKey)
  // Legacy service-role keys are JWTs and also need Authorization. New sb_secret
  // keys are API keys, not JWTs, and should be sent only in the apikey header.
  if (secretKey.startsWith('eyJ')) headers.set('Authorization', `Bearer ${secretKey}`)
  if (init.body) headers.set('Content-Type', 'application/json')

  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    signal: init.signal ?? AbortSignal.timeout(10000),
    redirect: 'error',
    headers,
    cache: 'no-store',
  })
  if (!response.ok) throw Object.assign(new Error(`Supabase storage returned ${response.status}.`), { storageStatus: response.status })
  const responseBody = await response.text()
  return responseBody ? (JSON.parse(responseBody) as T) : (undefined as T)
}
