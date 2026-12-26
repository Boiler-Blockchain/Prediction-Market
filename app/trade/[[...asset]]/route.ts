import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getSession, supabaseRequest } from '@/lib/auth/server'
import { isAdministrator } from '../../admin-tools.mjs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const path = new URL(request.url).pathname
  const files = new Map([
    ['/trade', ['index.html','text/html']],
    ['/trade/ui.js',['ui.js','text/javascript']],
    ['/trade/style.css',['style.css','text/css']]
  ])
  const file = files.get(path)
  if (!file) return new Response(null,{status:404})
  const session = file[0] === 'index.html' ? await getSession() : null
  if (file[0] === 'index.html' && !session) {
    return Response.redirect(new URL('/',process.env.NEXT_PUBLIC_APP_URL!),303)
  }
  const body = await readFile(join(process.cwd(),'app',file[0]),'utf8')
  const admin = session && await isAdministrator(session,supabaseRequest).catch(()=>false)
  return new Response(file[0] === 'index.html' ? body
    .replace('</nav>',admin?'<a class="adminLink" href="/admin">Admin</a></nav>':'</nav>')
    .replace('"/style.css"','"/trade/style.css"').replace('"/ui.js"','"/trade/ui.js"')
    .replace(/<footer>.*?<\/footer>/,'<footer>Shared play market · $1,000 per wallet · <a href="/?manage=1">Manage account</a></footer>')
    .replace('This browser decides','Your wallet decides') : body, {
      headers: {'Content-Type':file[1]+'; charset=utf-8','Cache-Control':'private, no-store',
        'Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'"}
    })
}
